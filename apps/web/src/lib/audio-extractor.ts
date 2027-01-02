import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { runWithFfmpegLock } from './ffmpeg-mutex';

const CORE_BASE_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd';

let sharedFfmpegPromise: Promise<FFmpeg> | null = null;

async function getSharedFfmpeg(onStatus?: (message: string) => void): Promise<FFmpeg> {
  if (!sharedFfmpegPromise) {
    sharedFfmpegPromise = (async () => {
      onStatus?.('Đang tải nhân xử lý ffmpeg.wasm (lần đầu)...');
      const instance = new FFmpeg();
      await instance.load({
        coreURL: await toBlobURL(`${CORE_BASE_URL}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${CORE_BASE_URL}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      return instance;
    })().catch((error: unknown) => {
      sharedFfmpegPromise = null;
      throw error;
    });
  }

  return sharedFfmpegPromise;
}

export interface ExtractAudioOptions {
  videoFile: File;
  onProgress?: (percent: number, stage: string) => void;
}

export interface ExtractAudioRangeOptions {
  videoFile: File;
  startSec: number;
  endSec: number;
  vocalBoost?: boolean;
  onProgress?: (percent: number, stage: string) => void;
}

export interface BuildAudioExtractArgsParams {
  inputName: string;
  outputName: string;
  startSec?: number;
  durationSec?: number;
  vocalBoost?: boolean;
  useFilter?: boolean;
}

export const VOCAL_BOOST_FILTER =
  'highpass=f=120,lowpass=f=5500,dynaudnorm=f=150:g=15:m=2.5';

export function buildAudioExtractArgs({
  inputName,
  outputName,
  startSec,
  durationSec,
  vocalBoost = false,
  useFilter = true,
}: BuildAudioExtractArgsParams): string[] {
  const args: string[] = [];
  if (typeof startSec === 'number' && Number.isFinite(startSec) && startSec > 0) {
    args.push('-ss', startSec.toFixed(3));
  }
  args.push('-i', inputName);
  if (
    typeof durationSec === 'number' &&
    Number.isFinite(durationSec) &&
    durationSec > 0
  ) {
    args.push('-t', durationSec.toFixed(3));
  }
  args.push('-vn', '-ac', '1', '-ar', '16000');
  // Keep full-video default extraction clean (raw SNR) so Whisper never mistakes boosted silence/wind for speech.
  // Only apply gentle capped-gain vocal filtering when vocalBoost is explicitly enabled (e.g. intro/BGM rescue).
  if (useFilter && vocalBoost) {
    args.push('-af', VOCAL_BOOST_FILTER);
  }
  args.push('-b:a', '32k', outputName);
  return args;
}

async function execExtractWithFallback(
  ffmpeg: FFmpeg,
  params: Omit<BuildAudioExtractArgsParams, 'useFilter'>,
): Promise<void> {
  try {
    const code = await ffmpeg.exec(
      buildAudioExtractArgs({ ...params, useFilter: true }),
    );
    if (code === 0) return;
  } catch {
    // Fallback below if filter graph is unsupported on an unusual audio stream
  }
  await ffmpeg.exec(buildAudioExtractArgs({ ...params, useFilter: false }));
}

export async function extractCompressedAudio({
  videoFile,
  onProgress,
}: ExtractAudioOptions): Promise<File> {
  return runWithFfmpegLock(
    'audio-extract',
    async () => {
      onProgress?.(5, 'Đang khởi tạo ffmpeg.wasm...');
      const ffmpeg = await getSharedFfmpeg((msg) => onProgress?.(8, msg));

      const progressHandler = ({ progress }: { progress: number }) => {
        const pct = Math.min(96, Math.max(15, Math.round(progress * 100)));
        onProgress?.(pct, `Đang tách track audio nén nhẹ (${pct}%)...`);
      };

      ffmpeg.on('progress', progressHandler);

      const ext = videoFile.name.split('.').pop()?.toLowerCase() || 'mp4';
      const inputName = `extract_input.${ext}`;
      const outputName = 'extract_output.mp3';

      try {
        onProgress?.(12, 'Đang đọc video cục bộ...');
        await ffmpeg.writeFile(inputName, await fetchFile(videoFile));

        // 16kHz mono 32kbps MP3 (~2.4 MB per 10 min) + gentle vocal clarity filter for Whisper ASR
        await execExtractWithFallback(ffmpeg, {
          inputName,
          outputName,
          vocalBoost: false,
        });

        const raw = await ffmpeg.readFile(outputName);
        const bytes =
          raw instanceof Uint8Array
            ? new Uint8Array(raw)
            : new TextEncoder().encode(raw);

        const baseName = videoFile.name.replace(/\.[^.]+$/, '') || 'audio';
        const audioFile = new File([bytes.buffer], `${baseName}.mp3`, {
          type: 'audio/mpeg',
        });

        onProgress?.(
          100,
          `Đã tách audio (${(audioFile.size / 1024 / 1024).toFixed(2)} MB).`,
        );
        return audioFile;
      } finally {
        ffmpeg.off('progress', progressHandler);
        try {
          await ffmpeg.deleteFile(inputName);
        } catch {
          // ignore cleanup error
        }
        try {
          await ffmpeg.deleteFile(outputName);
        } catch {
          // ignore cleanup error
        }
      }
    },
    {
      onWaiting: () => {
        onProgress?.(
          4,
          'Đang chờ tác vụ xuất video hoàn tất bước ffmpeg.wasm...',
        );
      },
    },
  );
}

/**
 * Slices a short compressed audio clip [startSec, endSec] strictly client-side
 * with optional aggressive vocal-boost filtering for intro / BGM-heavy ASR gap rescue.
 */
export async function extractCompressedAudioRange({
  videoFile,
  startSec,
  endSec,
  vocalBoost = true,
  onProgress,
}: ExtractAudioRangeOptions): Promise<File> {
  const safeStart = Math.max(0, startSec);
  const safeDuration = Math.max(0.5, endSec - safeStart);

  return runWithFfmpegLock(
    'audio-range-extract',
    async () => {
      onProgress?.(10, 'Đang khởi tạo ffmpeg.wasm...');
      const ffmpeg = await getSharedFfmpeg((msg) => onProgress?.(15, msg));

      const ext = videoFile.name.split('.').pop()?.toLowerCase() || 'mp4';
      const inputName = `range_input.${ext}`;
      const outputName = 'range_output.mp3';

      try {
        onProgress?.(30, 'Đang cắt đoạn âm thanh & tách rõ giọng nói...');
        await ffmpeg.writeFile(inputName, await fetchFile(videoFile));

        await execExtractWithFallback(ffmpeg, {
          inputName,
          outputName,
          startSec: safeStart,
          durationSec: safeDuration,
          vocalBoost,
        });

        const raw = await ffmpeg.readFile(outputName);
        const bytes =
          raw instanceof Uint8Array
            ? new Uint8Array(raw)
            : new TextEncoder().encode(raw);

        const audioFile = new File(
          [bytes.buffer],
          `range_${Math.round(safeStart)}s_${Math.round(safeStart + safeDuration)}s.mp3`,
          { type: 'audio/mpeg' },
        );

        onProgress?.(
          100,
          `Đã cắt đoạn audio (${Math.max(1, Math.round(audioFile.size / 1024))} KB).`,
        );
        return audioFile;
      } finally {
        try {
          await ffmpeg.deleteFile(inputName);
        } catch {
          // ignore cleanup error
        }
        try {
          await ffmpeg.deleteFile(outputName);
        } catch {
          // ignore cleanup error
        }
      }
    },
    {
      onWaiting: () => {
        onProgress?.(5, 'Đang chờ ffmpeg.wasm sẵn sàng...');
      },
    },
  );
}

export interface AudioSliceRequest {
  startSec: number;
  endSec: number;
}

export interface ExtractAudioSlicesFromAudioOptions {
  audioFile: File;
  slices: AudioSliceRequest[];
  vocalBoost?: boolean;
  onProgress?: (completed: number, total: number) => void;
}

/**
 * Slices multiple short clips [startSec, endSec] directly from an already-extracted
 * compressed MP3 file in a SINGLE ffmpeg.wasm lock/session (~50x faster than re-reading the raw MP4).
 */
export async function extractAudioSlicesFromAudio({
  audioFile,
  slices,
  vocalBoost = false,
  onProgress,
}: ExtractAudioSlicesFromAudioOptions): Promise<File[]> {
  if (slices.length === 0) return [];

  return runWithFfmpegLock('audio-batch-slice', async () => {
    const ffmpeg = await getSharedFfmpeg();
    const ext = audioFile.name.split('.').pop()?.toLowerCase() || 'mp3';
    const inputName = `batch_src.${ext}`;
    const results: File[] = [];

    try {
      await ffmpeg.writeFile(inputName, await fetchFile(audioFile));

      for (let i = 0; i < slices.length; i++) {
        const slice = slices[i]!;
        const safeStart = Math.max(0, slice.startSec);
        const safeDuration = Math.max(0.5, slice.endSec - safeStart);
        const outputName = `batch_slice_${i}.mp3`;

        try {
          await execExtractWithFallback(ffmpeg, {
            inputName,
            outputName,
            startSec: safeStart,
            durationSec: safeDuration,
            vocalBoost,
          });
          const raw = await ffmpeg.readFile(outputName);
          const bytes =
            raw instanceof Uint8Array
              ? new Uint8Array(raw)
              : new TextEncoder().encode(raw);
          results.push(
            new File(
              [bytes.buffer],
              `gap_${Math.round(safeStart)}s_${Math.round(safeStart + safeDuration)}s.mp3`,
              { type: 'audio/mpeg' },
            ),
          );
        } finally {
          try {
            await ffmpeg.deleteFile(outputName);
          } catch {
            // ignore cleanup error
          }
        }
        onProgress?.(i + 1, slices.length);
      }

      return results;
    } finally {
      try {
        await ffmpeg.deleteFile(inputName);
      } catch {
        // ignore cleanup error
      }
    }
  });
}
