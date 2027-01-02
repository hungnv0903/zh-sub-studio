import { extractCompressedAudio } from './audio-extractor';

const TARGET_SAMPLE_RATE = 16000;
const DIRECT_DECODE_MAX_BYTES = 150 * 1024 * 1024; // 150 MB safe RAM threshold

async function decodeBlobTo16kMonoPcm(file: Blob): Promise<Float32Array> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    throw new Error('Trình duyệt không hỗ trợ Web Audio API để giải mã PCM.');
  }

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);

    if (decoded.sampleRate === TARGET_SAMPLE_RATE && decoded.numberOfChannels === 1) {
      return decoded.getChannelData(0).slice();
    }

    const frameCount = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frameCount, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0).slice();
  } finally {
    try {
      await ctx.close();
    } catch {
      // ignore close errors
    }
  }
}

/**
 * Extracts 16 kHz mono Float32 PCM directly on the browser for local TinyASR WASM inference.
 * Uses fast direct Web Audio decoding for normal files (<= 150 MB), with automatic
 * fallback to lightweight `ffmpeg.wasm` MP3 extraction for oversized or exotic-codec videos.
 */
export async function extract16kMonoPcmForTinyAsr(
  videoFile: File,
  onProgress?: (percent: number, stage: string) => void,
): Promise<Float32Array> {
  if (videoFile.size <= DIRECT_DECODE_MAX_BYTES) {
    onProgress?.(10, 'Đang giải mã âm thanh 16kHz trực tiếp trên trình duyệt...');
    try {
      const pcm = await decodeBlobTo16kMonoPcm(videoFile);
      onProgress?.(100, 'Đã giải mã xong âm thanh 16kHz.');
      return pcm;
    } catch {
      // Fall back to ffmpeg.wasm below for codecs not supported by decodeAudioData
    }
  }

  onProgress?.(12, 'Video lớn hoặc codec đặc biệt — đang tách track audio 16kHz...');
  const mp3File = await extractCompressedAudio({
    videoFile,
    onProgress: (pct, stage) => {
      onProgress?.(Math.round(pct * 0.8), stage);
    },
  });
  onProgress?.(88, 'Đang chuyển đổi audio sang PCM 16kHz cho TinyASR...');
  const pcm = await decodeBlobTo16kMonoPcm(mp3File);
  onProgress?.(100, 'Đã sẵn sàng âm thanh 16kHz cho TinyASR.');
  return pcm;
}
