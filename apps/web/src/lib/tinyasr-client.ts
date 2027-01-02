import { fetchCachedTinyAsrAsset, fetchTinyAsrWasm } from './tinyasr-models';
import { extract16kMonoPcmForTinyAsr } from './tinyasr-pcm';
import {
  convertTinyAsrWordsToWhisperWords,
  extractSpeechOnlyPcm,
  pickDetectedLanguageForBuSub,
  resolveTinyAsrModelSpec,
  TINYASR_LID_ASSET,
  TINYASR_VAD_ASSET,
  type TinyAsrRawWord,
  type TranscriptWord,
} from './tinyasr-utils';
import type { SourceLanguage } from './types';

interface PendingWorkerRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  onProgress?: (done: number, wordsCount: number) => void;
}

class TinyAsrWorkerClient {
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private seq = 0;
  private pending = new Map<number, PendingWorkerRequest>();
  private lidLoaded = false;

  private ensureWorker(): Worker {
    if (!this.worker) {
      const worker = new Worker('/tinyasr/worker.js');
      worker.onmessage = (ev: MessageEvent<Record<string, unknown>>) => {
        const msg = ev.data;
        const id = typeof msg.id === 'number' ? msg.id : -1;
        const req = this.pending.get(id);
        if (!req) return;

        if (msg.type === 'progress') {
          req.onProgress?.(
            typeof msg.done === 'number' ? msg.done : 0,
            typeof msg.wordsCount === 'number' ? msg.wordsCount : 0,
          );
          return;
        }

        this.pending.delete(id);
        if (msg.type === 'error') {
          req.reject(
            new Error(
              typeof msg.message === 'string'
                ? msg.message
                : 'TinyASR worker gặp lỗi.',
            ),
          );
          return;
        }
        req.resolve(msg);
      };
      worker.onerror = (err) => {
        const error = new Error(
          err.message || 'TinyASR Web Worker gặp sự cố không mong muốn.',
        );
        for (const req of this.pending.values()) {
          req.reject(error);
        }
        this.pending.clear();
        this.worker = null;
        this.initPromise = null;
        this.lidLoaded = false;
      };
      this.worker = worker;
    }
    return this.worker;
  }

  private call<T>(
    payload: Record<string, unknown>,
    transfer: Transferable[] = [],
    onProgress?: (done: number, wordsCount: number) => void,
  ): Promise<T> {
    const worker = this.ensureWorker();
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ ...payload, id }, transfer);
    });
  }

  async ensureInitialized(
    onStatus?: (stage: string) => void,
  ): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        onStatus?.('Đang khởi tạo nhân TinyASR WebAssembly (~0,9 MB)...');
        const [wasm, vad] = await Promise.all([
          fetchTinyAsrWasm(),
          fetchCachedTinyAsrAsset(
            TINYASR_VAD_ASSET.url,
            TINYASR_VAD_ASSET.sizeMb,
          ),
        ]);
        await this.call(
          { type: 'init', wasm, vad },
          [wasm, vad],
        );
      })().catch((err: unknown) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  async hasModel(file: string): Promise<boolean> {
    const res = await this.call<{ loaded?: boolean }>({
      type: 'has-model',
      file,
    });
    return Boolean(res.loaded);
  }

  async loadModel(file: string, buf: ArrayBuffer): Promise<void> {
    await this.call({ type: 'load-model', file, buf }, [buf]);
  }

  async detectLanguage(
    pcm: Float32Array,
    onProgress?: (stage: string) => void,
  ): Promise<Exclude<SourceLanguage, 'auto'>> {
    let modelBuf: ArrayBuffer | undefined;
    if (!this.lidLoaded) {
      onProgress?.('Đang tải bộ nhận diện ngôn ngữ TinyLID (~4 MB, chỉ lần đầu)...');
      modelBuf = await fetchCachedTinyAsrAsset(
        TINYASR_LID_ASSET.url,
        TINYASR_LID_ASSET.sizeMb,
      );
    }

    const speechOnly = extractSpeechOnlyPcm(pcm, 16000);
    const clip =
      speechOnly.length >= 16000 * 0.5
        ? speechOnly.slice(0, Math.min(speechOnly.length, 16000 * 20))
        : pcm.slice(0, Math.min(pcm.length, 16000 * 20));

    const transfer: Transferable[] = [clip.buffer];
    if (modelBuf) transfer.push(modelBuf);

    const res = await this.call<{
      langs?: string[];
      probs?: Float32Array | null;
    }>(
      {
        type: 'detect-lang',
        pcm: clip,
        ...(modelBuf ? { modelBuf } : {}),
      },
      transfer,
    );

    this.lidLoaded = true;
    if (!res.langs || !res.probs) {
      return 'zh';
    }
    return pickDetectedLanguageForBuSub(res.langs, res.probs).lang;
  }

  async transcribePcm(
    file: string,
    langCode: string,
    pcm: Float32Array,
    onProgress?: (done: number, wordsCount: number) => void,
  ): Promise<{
    rawWords: TinyAsrRawWord[];
    detectedLang: string;
    rtf: number;
    durationSec: number;
  }> {
    // Transfer a copy so caller buffer stays valid if needed
    const pcmCopy = pcm.slice();
    const res = await this.call<{
      words?: TinyAsrRawWord[];
      detectedLang?: string;
      rtf?: number;
      durationSec?: number;
    }>(
      {
        type: 'transcribe',
        file,
        lang: langCode,
        pcm: pcmCopy,
      },
      [pcmCopy.buffer],
      onProgress,
    );

    return {
      rawWords: Array.isArray(res.words) ? res.words : [],
      detectedLang: res.detectedLang || langCode,
      rtf: typeof res.rtf === 'number' ? res.rtf : 0,
      durationSec: typeof res.durationSec === 'number' ? res.durationSec : pcm.length / 16000,
    };
  }
}

let sharedClient: TinyAsrWorkerClient | null = null;

function getSharedTinyAsrClient(): TinyAsrWorkerClient {
  if (!sharedClient) {
    sharedClient = new TinyAsrWorkerClient();
  }
  return sharedClient;
}

export interface RunTinyAsrOptions {
  videoFile: File;
  sourceLanguage: SourceLanguage;
  onProgress?: (percent: number, stage: string) => void;
}

export interface RunTinyAsrResult {
  words: TranscriptWord[];
  detectedLanguage: Exclude<SourceLanguage, 'auto'>;
  rtf: number;
  durationSec: number;
}

/**
 * Full 100% client-side local speech recognition pipeline using Telegram TinyASR (WASM).
 * Zero audio bytes uploaded to backend, zero Groq/Gemini quota spent.
 */
export async function transcribeVideoWithTinyAsr({
  videoFile,
  sourceLanguage,
  onProgress,
}: RunTinyAsrOptions): Promise<RunTinyAsrResult> {
  const client = getSharedTinyAsrClient();

  onProgress?.(5, 'Đang khởi tạo TinyASR trên trình duyệt...');
  await client.ensureInitialized((stage) => onProgress?.(8, stage));

  const pcm = await extract16kMonoPcmForTinyAsr(videoFile, (pct, stage) => {
    onProgress?.(10 + Math.round(pct * 0.2), stage);
  });

  if (pcm.length < 1600) {
    throw new Error('Video không có track âm thanh hợp lệ để nhận diện.');
  }

  let effectiveLang: Exclude<SourceLanguage, 'auto'>;
  if (sourceLanguage === 'auto') {
    onProgress?.(32, 'Đang tự động nhận diện ngôn ngữ nói (TinyLID)...');
    effectiveLang = await client.detectLanguage(pcm, (stage) =>
      onProgress?.(33, stage),
    );
  } else {
    effectiveLang = sourceLanguage;
  }

  const spec = resolveTinyAsrModelSpec(effectiveLang);
  const alreadyLoaded = await client.hasModel(spec.file);
  if (!alreadyLoaded) {
    onProgress?.(
      36,
      `Đang chuẩn bị model TinyASR ${spec.label} (~${spec.sizeMb} MB, cache lần đầu)...`,
    );
    const modelBuf = await fetchCachedTinyAsrAsset(
      spec.url,
      spec.sizeMb,
      ({ loadedBytes, totalBytes, fromCache }) => {
        if (fromCache) {
          onProgress?.(46, `Đã nạp nhanh model TinyASR ${spec.label} từ bộ nhớ đệm...`);
          return;
        }
        const ratio = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : 0;
        const loadedMb = (loadedBytes / (1024 * 1024)).toFixed(1);
        const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
        onProgress?.(
          36 + Math.round(ratio * 12),
          `Đang tải model TinyASR ${spec.label} (${loadedMb}/${totalMb} MB — chỉ tải 1 lần đầu)...`,
        );
      },
    );
    onProgress?.(49, `Đang giải nén & nạp model TinyASR ${spec.label} vào WASM...`);
    await client.loadModel(spec.file, modelBuf);
  }

  onProgress?.(52, `Đang tách sub cục bộ bằng TinyASR (${spec.label})...`);
  const { rawWords, rtf, durationSec } = await client.transcribePcm(
    spec.file,
    spec.defaultLangCode,
    pcm,
    (done, wordsCount) => {
      const pct = 52 + Math.round(Math.min(1, done) * 34);
      onProgress?.(
        pct,
        `Đang tách sub cục bộ bằng TinyASR (${Math.round(done * 100)}% · ${wordsCount} từ)...`,
      );
    },
  );

  const words = convertTinyAsrWordsToWhisperWords(rawWords);
  if (words.length === 0) {
    throw new Error(
      'TinyASR không phát hiện được lời thoại rõ ràng trong video này. Bạn hãy thử chuyển sang "Chính xác cao (Whisper v3)" hoặc "Xuyên nhạc nền (Gemini Audio)".',
    );
  }

  const speedStr = rtf > 0 ? ` (${(1 / rtf).toFixed(0)}× realtime)` : '';
  onProgress?.(
    88,
    `TinyASR đã tách xong ${words.length} từ${speedStr} — đang tạo dự án...`,
  );

  return {
    words,
    detectedLanguage: spec.sourceLang,
    rtf,
    durationSec,
  };
}
