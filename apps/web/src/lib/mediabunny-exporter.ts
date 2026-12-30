import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  UnsupportedInputFormatError,
  VideoSampleSink,
  canEncodeAudio,
  canEncodeVideo,
  type InputAudioTrack,
} from 'mediabunny';
import {
  createCanvasFrameCompositor,
  type AnyCanvas,
} from './canvas-frame-compositor';
import {
  chooseAudioPipelineMode,
  createFpsDecimator,
  resolveExportDimensions,
  resolveTargetBitrate,
  type ExportFpsMode,
  type ExportResolutionPreset,
} from './export-render-helpers';
import {
  resolveOutputDimensions,
  type BlurBoxConfig,
  type DubbingConfig,
  type FfmpegDuckedInterval,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from './subtitle-style';
import type { SubtitleCue } from './types';

export class MediabunnyUnsupportedCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MediabunnyUnsupportedCodecError';
  }
}

export interface FastExportProgress {
  percent: number;
  stage: string;
  fps?: number;
  etaSeconds?: number;
}

export interface FastExportResult {
  buffer: ArrayBuffer;
  audioIncluded: boolean;
  encodedFrames: number;
  avgFps: number;
}

export interface DecodedPcmAudio {
  sampleRate: number;
  channels: Float32Array[];
  length: number;
}

export interface MediabunnyExportParams {
  videoFile: File;
  logoImage: ImageBitmap | HTMLImageElement | null;
  dubbingBlob?: Blob | null;
  dubbingConfig?: DubbingConfig;
  duckedIntervals?: FfmpegDuckedInterval[];
  cues: SubtitleCue[];
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  quality?: 'high' | 'balanced';
  resolution?: ExportResolutionPreset;
  fpsMode?: ExportFpsMode;
  signal?: AbortSignal;
  createCanvas: (width: number, height: number) => AnyCanvas;
  onProgress?: (progress: FastExportProgress) => void;
}

function createAbortError(): DOMException {
  return new DOMException('Đã hủy xuất video.', 'AbortError');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Computes the original-audio ducking gain at relative export time `relSec`,
 * matching the exact union speech envelope & 280ms smooth linear ramp used by
 * live Studio preview and `buildFfmpegDuckingVolumeFilter`.
 */
export function computeDuckedGainAtSec(
  relSec: number,
  intervals: FfmpegDuckedInterval[] | undefined,
  trimStartMs: number,
  duckedVolume: number,
  normalVolume: number,
  rampSec: number = 0.28,
): number {
  const duck = clamp(duckedVolume, 0, 1);
  const norm = clamp(normalVolume, 0, 2);
  if (!intervals || intervals.length === 0 || Math.abs(norm - duck) < 0.005) {
    return intervals && intervals.length > 0 ? duck : norm;
  }

  const r = Math.max(0.01, rampSec);
  let mask = 0;

  for (let i = 0; i < intervals.length; i++) {
    const iv = intervals[i]!;
    const s = Math.max(0, (iv.startMs - trimStartMs) / 1000);
    const e = (iv.endMs - trimStartMs) / 1000;
    if (e <= 0.05) continue;

    const sStart = s - r;
    const eEnd = e + r;
    if (relSec <= sStart || relSec >= eEnd) continue;

    const fadeIn = clamp((relSec - sStart) / r, 0, 1);
    const fadeOut = clamp((eEnd - relSec) / r, 0, 1);
    mask = Math.min(1, mask + fadeIn * fadeOut);
    if (mask >= 0.999) {
      mask = 1;
      break;
    }
  }

  const gain = norm - (norm - duck) * mask;
  return clamp(gain, Math.min(duck, norm), Math.max(duck, norm));
}

/**
 * Pure RIFF/WAV PCM decoder (supports 16-bit/24-bit/32-bit PCM & 32-bit IEEE float)
 * so Web Workers can mix AI dubbing WAV tracks without needing AudioContext.
 */
export function decodeWavToMonoOrStereoPcm(
  wavBuffer: ArrayBuffer,
): DecodedPcmAudio {
  const view = new DataView(wavBuffer);
  if (wavBuffer.byteLength < 44) {
    throw new Error('File WAV lồng tiếng không hợp lệ (quá ngắn).');
  }

  const readTag = (offset: number) =>
    String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );

  if (readTag(0) !== 'RIFF' || readTag(8) !== 'WAVE') {
    throw new Error('Định dạng WAV lồng tiếng không hợp lệ.');
  }

  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataLength = 0;

  let offset = 12;
  while (offset + 8 <= wavBuffer.byteLength) {
    const chunkId = readTag(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;

    if (chunkId === 'fmt ' && payloadStart + 16 <= wavBuffer.byteLength) {
      audioFormat = view.getUint16(payloadStart, true);
      numChannels = Math.max(1, view.getUint16(payloadStart + 2, true));
      sampleRate = Math.max(8000, view.getUint32(payloadStart + 4, true));
      bitsPerSample = view.getUint16(payloadStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataLength = Math.min(chunkSize, wavBuffer.byteLength - payloadStart);
      break;
    }

    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataLength <= 0) {
    throw new Error('Không tìm thấy dữ liệu âm thanh trong file WAV.');
  }

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const frameStride = bytesPerSample * numChannels;
  const totalFrames = Math.floor(dataLength / frameStride);
  const outChannels = Math.min(2, numChannels);
  const channels: Float32Array[] = Array.from(
    { length: outChannels },
    () => new Float32Array(totalFrames),
  );

  for (let frame = 0; frame < totalFrames; frame++) {
    const framePos = dataOffset + frame * frameStride;
    for (let ch = 0; ch < outChannels; ch++) {
      const samplePos = framePos + ch * bytesPerSample;
      let val = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        val = view.getFloat32(samplePos, true);
      } else if (bitsPerSample === 16) {
        val = view.getInt16(samplePos, true) / 32768;
      } else if (bitsPerSample === 24) {
        const b0 = view.getUint8(samplePos);
        const b1 = view.getUint8(samplePos + 1);
        const b2 = view.getInt8(samplePos + 2);
        val = ((b2 << 16) | (b1 << 8) | b0) / 8388608;
      } else if (bitsPerSample === 32) {
        val = view.getInt32(samplePos, true) / 2147483648;
      } else if (bitsPerSample === 8) {
        val = (view.getUint8(samplePos) - 128) / 128;
      }
      channels[ch]![frame] = clamp(val, -1, 1);
    }
  }

  return { sampleRate, channels, length: totalFrames };
}

/**
 * Computes real-time encoding speed (fps) and estimated remaining seconds.
 */
export function estimateExportTelemetry(params: {
  processedFrames: number;
  elapsedMs: number;
  currentRelSec: number;
  durationSec: number;
}): { fps: number; etaSeconds: number } {
  const { processedFrames, elapsedMs, currentRelSec, durationSec } = params;
  if (processedFrames <= 0 || elapsedMs <= 0) {
    return { fps: 0, etaSeconds: 0 };
  }

  const fps = Math.max(1, Math.round((processedFrames * 1000) / elapsedMs));
  const safeDuration = Math.max(0.1, durationSec);
  const ratio = clamp(currentRelSec / safeDuration, 0, 1);
  if (ratio <= 0.001 || ratio >= 0.999) {
    return { fps, etaSeconds: 0 };
  }

  const totalEstMs = elapsedMs / ratio;
  const remainSec = Math.max(0, Math.round((totalEstMs - elapsedMs) / 1000));
  return { fps, etaSeconds: remainSec };
}

/**
 * Iterates an async stream of disposable samples, guaranteeing `.close()` is
 * called on every yielded sample even if aborted or if `handleSample` throws.
 */
export async function iterateSamplesSafely<T extends { close(): void }>(
  stream: AsyncIterable<T>,
  handleSample: (sample: T) => Promise<void> | void,
  signal?: AbortSignal,
): Promise<void> {
  const iterator = stream[Symbol.asyncIterator]();
  try {
    while (true) {
      throwIfAborted(signal);
      const next = await iterator.next();
      if (next.done) break;
      const sample = next.value;
      try {
        throwIfAborted(signal);
        await handleSample(sample);
      } finally {
        sample.close();
      }
    }
  } finally {
    if (typeof iterator.return === 'function') {
      try {
        await iterator.return();
      } catch {
        // Ignore iterator cleanup errors during abort
      }
    }
  }
}

function sampleDubbingPcmAtSec(
  dubPcm: DecodedPcmAudio,
  channelIndex: number,
  absSec: number,
): number {
  const pos = absSec * dubPcm.sampleRate;
  if (pos < 0 || pos >= dubPcm.length) return 0;
  const ch = dubPcm.channels[Math.min(channelIndex, dubPcm.channels.length - 1)]!;
  const i0 = Math.floor(pos);
  const i1 = Math.min(dubPcm.length - 1, i0 + 1);
  const frac = pos - i0;
  return ch[i0]! * (1 - frac) + ch[i1]! * frac;
}

async function pumpAudioPassthrough(params: {
  audioTrack: InputAudioTrack;
  audioSource: EncodedAudioPacketSource;
  startSec: number;
  endSec: number;
  signal: AbortSignal;
}): Promise<void> {
  const { audioTrack, audioSource, startSec, endSec, signal } = params;
  const decoderConfig = await audioTrack.getDecoderConfig();
  const sink = new EncodedPacketSink(audioTrack);
  const firstPacket =
    startSec > 0.001
      ? await sink.getPacket(startSec)
      : await sink.getFirstPacket();
  if (!firstPacket) return;

  let sentFirst = false;
  let lastRelTs = 0;

  for await (const packet of sink.packets(firstPacket)) {
    throwIfAborted(signal);
    if (packet.timestamp >= endSec + 0.02) break;

    const rawRelTs = packet.timestamp - startSec;
    if (rawRelTs + packet.duration <= 0) continue;

    const safeRelTs = Math.max(lastRelTs, Math.max(0, rawRelTs));
    const remaining = endSec - startSec - safeRelTs;
    if (remaining <= 0) break;

    const safeDur = Math.max(0.001, Math.min(packet.duration || 0.02133, remaining));
    const shifted = packet.clone({
      timestamp: safeRelTs,
      duration: safeDur,
    });
    lastRelTs = safeRelTs;

    if (!sentFirst && decoderConfig) {
      await audioSource.add(shifted, { decoderConfig });
      sentFirst = true;
    } else {
      await audioSource.add(shifted);
      sentFirst = true;
    }
  }
}

async function pumpAudioEncoded(params: {
  audioTrack: InputAudioTrack | null;
  audioSource: AudioSampleSource;
  dubPcm: DecodedPcmAudio | null;
  dubbingConfig?: DubbingConfig;
  duckedIntervals?: FfmpegDuckedInterval[];
  videoEdit: VideoEditConfig;
  startSec: number;
  endSec: number;
  signal: AbortSignal;
}): Promise<void> {
  const {
    audioTrack,
    audioSource,
    dubPcm,
    dubbingConfig,
    duckedIntervals,
    videoEdit,
    startSec,
    endSec,
    signal,
  } = params;

  const durationSec = Math.max(0.1, endSec - startSec);
  const includeDubbing = Boolean(dubPcm && dubbingConfig?.enabled);
  const dubVol = includeDubbing ? clamp(dubbingConfig!.dubVolume, 0, 2) : 0;
  const replaceOnly =
    includeDubbing &&
    (videoEdit.muted || dubbingConfig?.audioMode === 'replace' || !audioTrack);

  // Fast path: AI dubbing only (replace original audio or muted original)
  // Always output standard 48kHz stereo so every hardware/OS WebCodecs AAC encoder accepts it
  if (replaceOnly && dubPcm) {
    const sampleRate = 48000;
    const numChannels = 2;
    const chunkFrames = sampleRate; // 1-second chunks keep memory flat
    const totalOutFrames = Math.max(1, Math.ceil(durationSec * sampleRate));

    for (let frameOffset = 0; frameOffset < totalOutFrames; frameOffset += chunkFrames) {
      throwIfAborted(signal);
      const count = Math.min(chunkFrames, totalOutFrames - frameOffset);
      const planar = new Float32Array(count * numChannels);
      const chunkStartSec = startSec + frameOffset / sampleRate;

      for (let i = 0; i < count; i++) {
        const absSec = chunkStartSec + i / sampleRate;
        const left = clamp(sampleDubbingPcmAtSec(dubPcm, 0, absSec) * dubVol, -1, 1);
        const right =
          dubPcm.channels.length > 1
            ? clamp(sampleDubbingPcmAtSec(dubPcm, 1, absSec) * dubVol, -1, 1)
            : left;
        planar[i] = left;
        planar[count + i] = right;
      }

      const outSample = new AudioSample({
        data: planar,
        format: 'f32-planar',
        numberOfChannels: numChannels,
        sampleRate,
        timestamp: frameOffset / sampleRate,
      });
      try {
        await audioSource.add(outSample);
      } finally {
        outSample.close();
      }
    }
    return;
  }

  if (!audioTrack) return;

  // Mix / duck / volume-scale original audio stream with optional AI dubbing PCM
  const audioSink = new AudioSampleSink(audioTrack);
  const trimStartMs = Math.round(startSec * 1000);
  const isDucking = includeDubbing && dubbingConfig?.audioMode === 'ducking';
  const isMix = includeDubbing && dubbingConfig?.audioMode === 'mix';
  const fixedOrigVol = isMix
    ? clamp(dubbingConfig!.originalVolume, 0, 1)
    : clamp(videoEdit.volume, 0, 2);

  await iterateSamplesSafely(
    audioSink.samples(startSec, endSec),
    async (origSample) => {
      const sampleEnd = origSample.timestamp + origSample.duration;
      if (sampleEnd <= startSec || origSample.timestamp >= endSec) return;

      const sr = origSample.sampleRate;
      const numChannels = Math.max(1, origSample.numberOfChannels);
      const totalFrames = origSample.numberOfFrames;

      const trimLeading = Math.max(
        0,
        Math.floor((startSec - origSample.timestamp) * sr),
      );
      const trimTrailing = Math.max(
        0,
        Math.floor((sampleEnd - endSec) * sr),
      );
      const outFrames = totalFrames - trimLeading - trimTrailing;
      if (outFrames <= 0) return;

      const planar = new Float32Array(outFrames * numChannels);
      const tempPlane = new Float32Array(totalFrames);

      const sampleAbsStartSec = origSample.timestamp + trimLeading / sr;
      const sampleRelStartSec = Math.max(0, sampleAbsStartSec - startSec);

      for (let ch = 0; ch < numChannels; ch++) {
        origSample.copyTo(tempPlane, {
          planeIndex: ch,
          format: 'f32-planar',
        });
        const planeBase = ch * outFrames;

        for (let i = 0; i < outFrames; i++) {
          const absSec = sampleAbsStartSec + i / sr;
          const relSec = sampleRelStartSec + i / sr;

          const origGain = isDucking
            ? computeDuckedGainAtSec(
                relSec,
                duckedIntervals,
                trimStartMs,
                dubbingConfig!.originalVolume,
                videoEdit.volume,
                0.28,
              )
            : fixedOrigVol;

          let mixed = tempPlane[trimLeading + i]! * origGain;
          if (includeDubbing && dubPcm) {
            mixed += sampleDubbingPcmAtSec(dubPcm, ch, absSec) * dubVol;
          }
          planar[planeBase + i] = clamp(mixed, -1, 1);
        }
      }

      const mixedSample = new AudioSample({
        data: planar,
        format: 'f32-planar',
        numberOfChannels: numChannels,
        sampleRate: sr,
        timestamp: sampleRelStartSec,
      });
      try {
        await audioSource.add(mixedSample);
      } finally {
        mixedSample.close();
      }
    },
    signal,
  );
}

/**
 * High-speed sequential WebCodecs exporter powered by Mediabunny.
 * Eliminates `<video>.currentTime` seeking completely, runs cleanly inside a Web Worker,
 * preserves native frame rates (or caps 60fps -> 30fps without A/V drift), and muxes
 * audio in the same pass whenever supported.
 */
export async function exportVideoWithMediabunny(
  params: MediabunnyExportParams,
): Promise<FastExportResult> {
  throwIfAborted(params.signal);

  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(params.videoFile),
  });

  let output: Output<Mp4OutputFormat, BufferTarget> | null = null;
  const linkedAbort = new AbortController();
  const onParentAbort = () => linkedAbort.abort();
  params.signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    params.onProgress?.({
      percent: 2,
      stage: 'Đang đọc luồng video & âm thanh...',
    });

    let videoTrack;
    try {
      videoTrack = await input.getPrimaryVideoTrack();
    } catch (err: unknown) {
      if (err instanceof UnsupportedInputFormatError) {
        throw new MediabunnyUnsupportedCodecError(err.message);
      }
      throw err;
    }

    if (!videoTrack) {
      throw new MediabunnyUnsupportedCodecError(
        'Không tìm thấy track video trong file nguồn.',
      );
    }

    const canDecodeVideo = await videoTrack.canDecode();
    if (!canDecodeVideo) {
      throw new MediabunnyUnsupportedCodecError(
        'Trình duyệt không hỗ trợ giải mã WebCodecs cho codec video này.',
      );
    }

    const [srcWidth, srcHeight, trackDuration, audioTrack] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.computeDuration(),
      input.getPrimaryAudioTrack(),
    ]);

    throwIfAborted(linkedAbort.signal);

    const baseDims = resolveOutputDimensions(
      srcWidth || 1280,
      srcHeight || 720,
      params.videoEdit.aspectRatio,
    );
    const outDims = resolveExportDimensions(
      baseDims,
      params.resolution ?? 'original',
    );
    const width = outDims.width % 2 === 0 ? outDims.width : outDims.width + 1;
    const height =
      outDims.height % 2 === 0 ? outDims.height : outDims.height + 1;

    const startSec = Math.max(0, params.videoEdit.trimStartMs / 1000);
    const endSec = Math.min(
      trackDuration || 0,
      params.videoEdit.trimEndMs !== null &&
        params.videoEdit.trimEndMs > params.videoEdit.trimStartMs
        ? params.videoEdit.trimEndMs / 1000
        : trackDuration || 0,
    );
    const durationSec = Math.max(0.2, endSec - startSec);

    // Probe audio strategy (passthrough vs single-pass AAC encode vs ffmpeg fallback)
    const includeDubbing = Boolean(
      params.dubbingBlob && params.dubbingConfig?.enabled,
    );
    const sourceAudioCodec = audioTrack ? await audioTrack.getCodec() : null;
    const targetAudioSampleRate =
      audioTrack && !(includeDubbing && (params.videoEdit.muted || params.dubbingConfig?.audioMode === 'replace'))
        ? await audioTrack.getSampleRate().catch(() => 48000)
        : 48000;
    const targetAudioChannels =
      audioTrack && !(includeDubbing && (params.videoEdit.muted || params.dubbingConfig?.audioMode === 'replace'))
        ? Math.max(1, await audioTrack.getNumberOfChannels().catch(() => 2))
        : 2;
    const canEncodeAac = await canEncodeAudio('aac', {
      sampleRate: targetAudioSampleRate,
      numberOfChannels: targetAudioChannels,
    }).catch(() => false);
    const audioCanDecode = audioTrack
      ? await audioTrack.canDecode().catch(() => false)
      : false;

    let audioDecision = chooseAudioPipelineMode({
      muted: params.videoEdit.muted,
      volume: params.videoEdit.volume,
      includeDubbing,
      dubbingAudioMode: params.dubbingConfig?.audioMode,
      sourceHasAudio: Boolean(audioTrack),
      sourceAudioCodec,
      canEncodeAac,
    });

    // If single-pass encode needs original audio decoded, verify browser can decode it
    const needsOrigAudioDecoded =
      audioDecision.mode === 'mediabunny-encode' &&
      !(
        includeDubbing &&
        (params.videoEdit.muted || params.dubbingConfig?.audioMode === 'replace')
      );
    if (needsOrigAudioDecoded && !audioCanDecode) {
      audioDecision = {
        mode: 'ffmpeg-fallback',
        needsOriginalVideoInFfmpeg: true,
      };
    }

    // Decode dubbing WAV once up-front if using single-pass AAC encode
    let dubPcm: DecodedPcmAudio | null = null;
    if (audioDecision.mode === 'mediabunny-encode' && includeDubbing && params.dubbingBlob) {
      try {
        dubPcm = decodeWavToMonoOrStereoPcm(await params.dubbingBlob.arrayBuffer());
      } catch {
        // Fallback to ffmpeg if dubbing blob is not PCM WAV
        audioDecision = {
          mode: 'ffmpeg-fallback',
          needsOriginalVideoInFfmpeg: !(
            params.videoEdit.muted || params.dubbingConfig?.audioMode === 'replace'
          ),
        };
      }
    }

    const compositor = createCanvasFrameCompositor({
      width,
      height,
      srcWidth: srcWidth || width,
      srcHeight: srcHeight || height,
      cues: params.cues,
      style: params.style,
      blurBox: params.blurBox,
      videoEdit: params.videoEdit,
      overlay: params.overlay,
      logoImage: params.logoImage,
      startSec,
      endSec,
      createCanvas: params.createCanvas,
    });

    const targetFpsForBitrate = params.fpsMode === 'source' ? 60 : 30;
    const targetBitrate = resolveTargetBitrate(
      width,
      height,
      targetFpsForBitrate,
      params.quality ?? 'high',
    );

    const videoQuality = new Quality({ bitrate: targetBitrate });
    const preferHwEncode = await canEncodeVideo('avc', {
      width,
      height,
      quality: videoQuality,
      hardwareAcceleration: 'prefer-hardware',
    }).catch(() => false);

    const target = new BufferTarget();
    output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });

    const videoSource = new CanvasSource(compositor.canvas, {
      codec: 'avc',
      quality: videoQuality,
      keyFrameInterval: 2,
      hardwareAcceleration: preferHwEncode ? 'prefer-hardware' : 'no-preference',
    });
    output.addVideoTrack(videoSource);

    let audioPacketSource: EncodedAudioPacketSource | null = null;
    let audioSampleSource: AudioSampleSource | null = null;
    let audioIncluded = audioDecision.mode === 'none';

    if (audioDecision.mode === 'mediabunny-passthrough' && audioTrack) {
      const audioDecoderConfig = await audioTrack.getDecoderConfig();
      audioPacketSource = new EncodedAudioPacketSource('aac');
      output.addAudioTrack(audioPacketSource, {
        decoderConfig: audioDecoderConfig ?? undefined,
      });
      audioIncluded = true;
    } else if (audioDecision.mode === 'mediabunny-encode') {
      audioSampleSource = new AudioSampleSource({
        codec: 'aac',
        quality: new Quality({ bitrate: 192_000 }),
      });
      output.addAudioTrack(audioSampleSource);
      audioIncluded = true;
    }

    await output.start();

    const maxFps = (params.fpsMode ?? 'auto30') === 'auto30' ? 30 : null;
    const decimator = createFpsDecimator(maxFps);
    const videoSink = new VideoSampleSink(videoTrack, {
      hardwareAcceleration: 'prefer-hardware',
    });

    const startWallMs = performance.now();
    let lastProgressReportMs = 0;
    let encodedFrames = 0;

    const videoTask = (async () => {
      try {
        await iterateSamplesSafely(
          videoSink.samples(startSec, endSec),
          async (sample) => {
            const relTs = sample.timestamp - startSec;
            if (relTs < -0.005) return;
            const safeRelTs = Math.max(0, relTs);
            if (safeRelTs >= durationSec + 0.01) return;

            const decision = decimator.evaluate(safeRelTs, sample.duration);
            if (!decision.keep) return;

            compositor.renderFrame(
              (ctx, cx, cy, cw, ch, dx, dy, dw, dh) => {
                sample.draw(ctx, cx, cy, cw, ch, dx, dy, dw, dh);
              },
              sample.timestamp,
            );

            await videoSource.add(decision.timestampSec, decision.durationSec);
            encodedFrames++;

            const now = performance.now();
            if (now - lastProgressReportMs >= 140 || encodedFrames === 1) {
              lastProgressReportMs = now;
              const elapsedMs = Math.max(1, now - startWallMs);
              const telemetry = estimateExportTelemetry({
                processedFrames: encodedFrames,
                elapsedMs,
                currentRelSec: safeRelTs,
                durationSec,
              });
              const pct = Math.min(
                96,
                Math.max(4, Math.round((safeRelTs / durationSec) * 92) + 4),
              );
              params.onProgress?.({
                percent: pct,
                stage: audioIncluded
                  ? `GPU đang xuất hình & âm thanh (${encodedFrames} frame)...`
                  : `GPU đang mã hóa hình ảnh (${encodedFrames} frame)...`,
                fps: telemetry.fps,
                etaSeconds: telemetry.etaSeconds,
              });
            }
          },
          linkedAbort.signal,
        );
      } catch (err: unknown) {
        linkedAbort.abort();
        throw err;
      } finally {
        videoSource.close();
      }
    })();

    const audioTask = (async () => {
      try {
        if (audioPacketSource && audioTrack) {
          await pumpAudioPassthrough({
            audioTrack,
            audioSource: audioPacketSource,
            startSec,
            endSec,
            signal: linkedAbort.signal,
          });
        } else if (audioSampleSource) {
          await pumpAudioEncoded({
            audioTrack,
            audioSource: audioSampleSource,
            dubPcm,
            dubbingConfig: params.dubbingConfig,
            duckedIntervals: params.duckedIntervals,
            videoEdit: params.videoEdit,
            startSec,
            endSec,
            signal: linkedAbort.signal,
          });
        }
      } catch (err: unknown) {
        linkedAbort.abort();
        throw err;
      } finally {
        audioPacketSource?.close();
        audioSampleSource?.close();
      }
    })();

    await Promise.all([videoTask, audioTask]);
    throwIfAborted(linkedAbort.signal);

    if (encodedFrames === 0) {
      throw new MediabunnyUnsupportedCodecError(
        'Không giải mã được khung hình nào từ video nguồn.',
      );
    }

    params.onProgress?.({
      percent: 98,
      stage: 'Đang đóng gói file MP4...',
    });

    await output.finalize();
    throwIfAborted(linkedAbort.signal);

    if (!target.buffer) {
      throw new Error('Không tạo được dữ liệu MP4 đầu ra.');
    }

    const totalElapsedSec = Math.max(0.05, (performance.now() - startWallMs) / 1000);
    const avgFps = Math.max(1, Math.round(encodedFrames / totalElapsedSec));

    params.onProgress?.({
      percent: 100,
      stage: `Hoàn tất xuất video GPU (${avgFps} fps)!`,
      fps: avgFps,
      etaSeconds: 0,
    });

    return {
      buffer: target.buffer,
      audioIncluded,
      encodedFrames,
      avgFps,
    };
  } catch (err: unknown) {
    if (output && output.state === 'started') {
      try {
        await output.cancel();
      } catch {
        // Ignore cleanup error during cancel
      }
    }
    throw err;
  } finally {
    params.signal?.removeEventListener('abort', onParentAbort);
    input.dispose();
  }
}
