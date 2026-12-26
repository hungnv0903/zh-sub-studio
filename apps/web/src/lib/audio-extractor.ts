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

        // 16kHz mono 32kbps MP3 (~2.4 MB per 10 min) — optimal for Whisper ASR
        await ffmpeg.exec([
          '-i',
          inputName,
          '-vn',
          '-ac',
          '1',
          '-ar',
          '16000',
          '-b:a',
          '32k',
          outputName,
        ]);

        const raw = await ffmpeg.readFile(outputName);
        const bytes =
          raw instanceof Uint8Array
            ? new Uint8Array(raw)
            : new TextEncoder().encode(raw);

        const baseName = videoFile.name.replace(/\.[^.]+$/, '') || 'audio';
        const audioFile = new File([bytes.buffer], `${baseName}.mp3`, {
          type: 'audio/mpeg',
        });

        onProgress?.(100, `Đã tách audio (${(audioFile.size / 1024 / 1024).toFixed(2)} MB).`);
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
