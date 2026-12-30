import { create } from 'zustand';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { runWithFfmpegLock } from './ffmpeg-mutex';
import {
  saveExportCacheForProject,
  type StoredExportCache,
} from './local-media-store';
import {
  buildFfmpegAudioMuxArgs,
  buildFfmpegBurnInArgs,
  generateStyledAss,
  resolveOutputDimensions,
  type BlurBoxConfig,
  type DubbingConfig,
  type FfmpegDuckedInterval,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from './subtitle-style';
import {
  exportVideoFastHybrid,
  isAbortError,
  terminateWarmExportWorker,
} from './webcodecs-exporter';
import type {
  ExportFpsMode,
  ExportResolutionPreset,
} from './export-render-helpers';
import type { SubtitleCue } from './types';

const CORE_BASE_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd';
const DEFAULT_BUNDLED_FONT_URL = '/fonts/BeVietnamPro-Bold.ttf';
const DEFAULT_BUNDLED_FONT_FAMILY = 'Be Vietnam Pro';

/**
 * Reads the internal TTF/OTF Font Family Name (nameId = 1) so libass inside
 * ffmpeg.wasm matches the font loaded into /fonts without falling back silently.
 */
function readTtfFamilyName(bytes: Uint8Array): string | null {
  try {
    if (bytes.byteLength < 12) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const numTables = view.getUint16(4, false);
    for (let i = 0; i < numTables; i++) {
      const off = 12 + i * 16;
      if (off + 16 > bytes.byteLength) return null;
      const tag = String.fromCharCode(
        bytes[off]!,
        bytes[off + 1]!,
        bytes[off + 2]!,
        bytes[off + 3]!,
      );
      if (tag !== 'name') continue;

      const tblOff = view.getUint32(off + 8, false);
      if (tblOff + 6 > bytes.byteLength) return null;
      const count = view.getUint16(tblOff + 2, false);
      const strOff = tblOff + view.getUint16(tblOff + 4, false);

      for (let j = 0; j < count; j++) {
        const rOff = tblOff + 6 + j * 12;
        if (rOff + 12 > bytes.byteLength) break;
        const platform = view.getUint16(rOff, false);
        const nameId = view.getUint16(rOff + 6, false);
        if (nameId !== 1) continue;
        const len = view.getUint16(rOff + 8, false);
        const sOff = strOff + view.getUint16(rOff + 10, false);
        if (sOff + len > bytes.byteLength) continue;
        if (platform === 3) {
          let text = '';
          for (let k = 0; k + 1 < len; k += 2) {
            text += String.fromCharCode(view.getUint16(sOff + k, false));
          }
          if (text.trim()) return text.trim();
        } else if (platform === 1) {
          const text = new TextDecoder('latin1').decode(
            bytes.subarray(sOff, sOff + len),
          );
          if (text.trim()) return text.trim();
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

export interface ExportJobInput {
  projectId?: string;
  cacheProjectKey: string;
  projectTitle: string;
  filename: string;
  startSignature: string;
  engine: 'hybrid' | 'ffmpeg';
  quality: 'high' | 'balanced';
  resolution?: ExportResolutionPreset;
  fpsMode?: ExportFpsMode;
  isSample: boolean;
  videoFile: File;
  logoFile: File | null;
  fontFile: File | null;
  dubbingBlob: Blob | null;
  dubbingConfig?: DubbingConfig;
  duckedIntervals?: FfmpegDuckedInterval[];
  videoWidth: number;
  videoHeight: number;
  videoDurationMs?: number;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
}

export interface ActiveExportJob {
  jobId: number;
  projectId?: string;
  cacheProjectKey: string;
  projectTitle: string;
  engine: 'hybrid' | 'ffmpeg';
  quality: 'high' | 'balanced';
  resolution: ExportResolutionPreset;
  fpsMode: ExportFpsMode;
  isSample: boolean;
  startSignature: string;
  progress: number;
  stage: string;
  fps?: number;
  etaSeconds?: number;
  startedAt: number;
}

export interface CompletedExportNotice {
  jobId: number;
  projectId?: string;
  cacheProjectKey: string;
  projectTitle: string;
  record: StoredExportCache;
  downloadUrl: string;
  dismissed: boolean;
}

export interface ExportErrorNotice {
  jobId: number;
  projectId?: string;
  cacheProjectKey: string;
  projectTitle: string;
  message: string;
  dismissed: boolean;
}

interface ExportManagerState {
  activeJob: ActiveExportJob | null;
  lastCompleted: CompletedExportNotice | null;
  lastError: ExportErrorNotice | null;
  completedSeqByProject: Record<string, number>;
  openModalRequest: { projectId: string; seq: number } | null;

  startExport: (input: ExportJobInput) => { started: boolean; reason?: string };
  cancelExport: () => void;
  dismissCompleted: () => void;
  dismissError: () => void;
  requestOpenModal: (projectId: string) => void;
  clearOpenModalRequest: () => void;
}

// Module-level singleton handles (survive any React unmount / route or project switch)
let jobSeq = 0;
let modalReqSeq = 0;
let activeAbortController: AbortController | null = null;
let sharedExportFfmpeg: FFmpeg | null = null;
let ffmpegInUse = false;

async function ensureExportFfmpeg(
  onRatio?: (ratio: number) => void,
): Promise<{ ffmpeg: FFmpeg; detach: () => void }> {
  if (!sharedExportFfmpeg) {
    const instance = new FFmpeg();
    instance.on('log', ({ message }) => {
      if (
        message.includes('libass') ||
        message.includes('fontselect') ||
        message.includes('subtitles')
      ) {
        console.info('[ffmpeg-export]', message);
      }
    });
    await instance.load({
      coreURL: await toBlobURL(`${CORE_BASE_URL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(
        `${CORE_BASE_URL}/ffmpeg-core.wasm`,
        'application/wasm',
      ),
    });
    sharedExportFfmpeg = instance;
  }

  const ffmpeg = sharedExportFfmpeg;
  const handler = onRatio
    ? ({ progress }: { progress: number }) => onRatio(progress)
    : null;
  if (handler) {
    ffmpeg.on('progress', handler);
  }
  return {
    ffmpeg,
    detach: () => {
      if (handler) {
        try {
          ffmpeg.off('progress', handler);
        } catch {
          // Ignore if terminated
        }
      }
    },
  };
}

async function safeDeleteFiles(ffmpeg: FFmpeg, names: string[]): Promise<void> {
  for (const name of names) {
    try {
      await ffmpeg.deleteFile(name);
    } catch {
      // Ignore cleanup errors
    }
  }
}

function cloneData<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export const useExportManagerStore = create<ExportManagerState>((set, get) => ({
  activeJob: null,
  lastCompleted: null,
  lastError: null,
  completedSeqByProject: {},
  openModalRequest: null,

  requestOpenModal: (projectId) => {
    modalReqSeq += 1;
    set({ openModalRequest: { projectId, seq: modalReqSeq } });
  },

  clearOpenModalRequest: () => {
    set({ openModalRequest: null });
  },

  dismissCompleted: () => {
    const prev = get().lastCompleted;
    if (prev?.downloadUrl) {
      URL.revokeObjectURL(prev.downloadUrl);
    }
    set({ lastCompleted: null });
  },

  dismissError: () => {
    set({ lastError: null });
  },

  cancelExport: () => {
    const current = get().activeJob;
    if (!current) return;

    activeAbortController?.abort();
    activeAbortController = null;
    terminateWarmExportWorker();

    // Immediately terminate ffmpeg.wasm worker if it is mid-exec so RAM & CPU are freed
    if (ffmpegInUse && sharedExportFfmpeg) {
      try {
        sharedExportFfmpeg.terminate();
      } catch {
        // Ignore termination error
      }
      sharedExportFfmpeg = null;
      ffmpegInUse = false;
    }

    set({ activeJob: null });
  },

  startExport: (rawInput) => {
    const existing = get().activeJob;
    if (existing) {
      return {
        started: false,
        reason: `Đang xuất ngầm "${existing.projectTitle}" (${existing.progress}%). Vui lòng chờ hoàn tất hoặc hủy ở thanh góc dưới phải.`,
      };
    }

    // Freeze an immutable snapshot so editing or saving the project mid-export NEVER affects output
    const snapshot: ExportJobInput = {
      ...rawInput,
      cues: cloneData(rawInput.cues),
      style: cloneData(rawInput.style),
      blurBox: cloneData(rawInput.blurBox),
      videoEdit: cloneData(rawInput.videoEdit),
      overlay: cloneData(rawInput.overlay),
      dubbingConfig: rawInput.dubbingConfig
        ? cloneData(rawInput.dubbingConfig)
        : undefined,
      duckedIntervals: rawInput.duckedIntervals
        ? cloneData(rawInput.duckedIntervals)
        : undefined,
    };

    jobSeq += 1;
    const jobId = jobSeq;
    const controller = new AbortController();
    activeAbortController = controller;

    const resolvedResolution: ExportResolutionPreset =
      snapshot.resolution ?? 'original';
    const resolvedFpsMode: ExportFpsMode = snapshot.fpsMode ?? 'auto30';

    // Clear previous error for this project when starting a fresh run
    const prevError = get().lastError;
    set({
      activeJob: {
        jobId,
        projectId: snapshot.projectId,
        cacheProjectKey: snapshot.cacheProjectKey,
        projectTitle: snapshot.projectTitle,
        engine: snapshot.engine,
        quality: snapshot.quality,
        resolution: resolvedResolution,
        fpsMode: resolvedFpsMode,
        isSample: snapshot.isSample,
        startSignature: snapshot.startSignature,
        progress: 3,
        stage:
          snapshot.engine === 'hybrid'
            ? 'Đang khởi động GPU Worker (WebCodecs)...'
            : 'Đang khởi tạo ffmpeg.wasm trên trình duyệt...',
        startedAt: Date.now(),
      },
      lastError:
        prevError?.cacheProjectKey === snapshot.cacheProjectKey ? null : prevError,
    });

    const isStillCurrent = () =>
      get().activeJob?.jobId === jobId && !controller.signal.aborted;

    const updateProgress = (
      progress: number,
      stage: string,
      telemetry?: { fps?: number; etaSeconds?: number },
    ) => {
      if (!isStillCurrent()) return;
      set((state) =>
        state.activeJob?.jobId === jobId
          ? {
              activeJob: {
                ...state.activeJob,
                progress,
                stage,
                fps: telemetry?.fps ?? state.activeJob.fps,
                etaSeconds:
                  telemetry?.etaSeconds !== undefined
                    ? telemetry.etaSeconds
                    : state.activeJob.etaSeconds,
              },
            }
          : state,
      );
    };

    const finishWithBlob = async (blob: Blob) => {
      if (!isStillCurrent()) return;
      const record = await saveExportCacheForProject(snapshot.cacheProjectKey, {
        blob,
        // Always tag with the pre-export startSignature — NEVER a newer post-edit signature!
        signature: snapshot.startSignature,
        isSample: snapshot.isSample,
        engine: snapshot.engine,
        quality: snapshot.quality,
        resolution: resolvedResolution,
        fpsMode: resolvedFpsMode,
        filename: snapshot.filename,
      });

      if (!isStillCurrent()) return;

      const prevCompleted = get().lastCompleted;
      if (prevCompleted?.downloadUrl) {
        URL.revokeObjectURL(prevCompleted.downloadUrl);
      }
      const downloadUrl = URL.createObjectURL(blob);

      set((state) => ({
        activeJob: state.activeJob?.jobId === jobId ? null : state.activeJob,
        lastCompleted: {
          jobId,
          projectId: snapshot.projectId,
          cacheProjectKey: snapshot.cacheProjectKey,
          projectTitle: snapshot.projectTitle,
          record,
          downloadUrl,
          dismissed: false,
        },
        completedSeqByProject: {
          ...state.completedSeqByProject,
          [snapshot.cacheProjectKey]:
            (state.completedSeqByProject[snapshot.cacheProjectKey] ?? 0) + 1,
        },
      }));
    };

    const failWithError = (message: string) => {
      if (controller.signal.aborted) {
        set((state) =>
          state.activeJob?.jobId === jobId ? { activeJob: null } : state,
        );
        return;
      }
      set((state) => ({
        activeJob: state.activeJob?.jobId === jobId ? null : state.activeJob,
        lastError: {
          jobId,
          projectId: snapshot.projectId,
          cacheProjectKey: snapshot.cacheProjectKey,
          projectTitle: snapshot.projectTitle,
          message,
          dismissed: false,
        },
      }));
    };

    // Launch background async pipeline (detached from React lifecycle)
    void (async () => {
      const effectiveVideoEdit: VideoEditConfig = snapshot.isSample
        ? {
            ...snapshot.videoEdit,
            trimEndMs:
              snapshot.videoEdit.trimEndMs !== null
                ? Math.min(
                    snapshot.videoEdit.trimEndMs,
                    snapshot.videoEdit.trimStartMs + 10_000,
                  )
                : snapshot.videoEdit.trimStartMs + 10_000,
          }
        : snapshot.videoEdit;

      const includeDubbing = Boolean(
        snapshot.dubbingBlob && snapshot.dubbingConfig?.enabled,
      );

      if (snapshot.engine === 'hybrid') {
        try {
          const fastResult = await exportVideoFastHybrid({
            videoFile: snapshot.videoFile,
            logoFile: snapshot.logoFile,
            dubbingBlob: includeDubbing ? snapshot.dubbingBlob : null,
            dubbingConfig: includeDubbing ? snapshot.dubbingConfig : undefined,
            duckedIntervals: includeDubbing
              ? snapshot.duckedIntervals
              : undefined,
            cues: snapshot.cues,
            style: snapshot.style,
            blurBox: snapshot.blurBox,
            videoEdit: effectiveVideoEdit,
            overlay: snapshot.overlay,
            quality: snapshot.quality,
            resolution: resolvedResolution,
            fpsMode: resolvedFpsMode,
            signal: controller.signal,
            onProgress: (p) => {
              updateProgress(Math.max(3, p.percent), p.stage, {
                fps: p.fps,
                etaSeconds: p.etaSeconds,
              });
            },
          });

          if (!isStillCurrent()) return;

          // Single-pass Worker export already muxed audio (or video is muted) — skip ffmpeg.wasm completely!
          if (
            fastResult.audioIncluded ||
            (effectiveVideoEdit.muted && !includeDubbing)
          ) {
            await finishWithBlob(fastResult.blob);
            return;
          }

          const videoOnlyBlob = fastResult.blob;
          const finalBlob = await runWithFfmpegLock(
            'video-export-mux',
            async () => {
              updateProgress(
                90,
                includeDubbing
                  ? 'Đang trộn giọng lồng tiếng AI (-c:v copy)...'
                  : 'Đang ghép âm thanh gốc siêu tốc (-c:v copy)...',
              );

              ffmpegInUse = true;
              const { ffmpeg, detach } = await ensureExportFfmpeg();
              const inputExt =
                snapshot.videoFile.name.split('.').pop()?.toLowerCase() || 'mp4';
              const videoOnlyName = 'hybrid_video.mp4';
              const origInputName = `hybrid_orig.${inputExt}`;
              const dubInputName = 'hybrid_dub.wav';
              const outputName = 'hybrid_out.mp4';
              const needsOrigVideo = !(
                includeDubbing &&
                (effectiveVideoEdit.muted ||
                  snapshot.dubbingConfig?.audioMode === 'replace')
              );
              const tempFiles = [videoOnlyName, outputName];

              try {
                await ffmpeg.writeFile(
                  videoOnlyName,
                  await fetchFile(videoOnlyBlob),
                );
                if (needsOrigVideo) {
                  tempFiles.push(origInputName);
                  await ffmpeg.writeFile(
                    origInputName,
                    await fetchFile(snapshot.videoFile),
                  );
                }
                if (includeDubbing && snapshot.dubbingBlob) {
                  tempFiles.push(dubInputName);
                  await ffmpeg.writeFile(
                    dubInputName,
                    await fetchFile(snapshot.dubbingBlob),
                  );
                }

                const muxArgs = buildFfmpegAudioMuxArgs({
                  videoOnlyName,
                  originalInputName: origInputName,
                  outputName,
                  videoEdit: effectiveVideoEdit,
                  dubbingName: includeDubbing ? dubInputName : undefined,
                  dubbingConfig: includeDubbing
                    ? snapshot.dubbingConfig
                    : undefined,
                  duckedIntervals: includeDubbing
                    ? snapshot.duckedIntervals
                    : undefined,
                });

                let exitCode = await ffmpeg.exec(muxArgs);

                if (
                  exitCode !== 0 &&
                  includeDubbing &&
                  snapshot.dubbingConfig &&
                  !controller.signal.aborted
                ) {
                  const fallbackArgs = buildFfmpegAudioMuxArgs({
                    videoOnlyName,
                    originalInputName: origInputName,
                    outputName,
                    videoEdit: effectiveVideoEdit,
                    dubbingName: dubInputName,
                    dubbingConfig: {
                      ...snapshot.dubbingConfig,
                      audioMode:
                        snapshot.dubbingConfig.audioMode === 'ducking'
                          ? 'mix'
                          : 'replace',
                    },
                  });
                  exitCode = await ffmpeg.exec(fallbackArgs);
                  if (exitCode !== 0 && !controller.signal.aborted) {
                    const replaceOnlyArgs = buildFfmpegAudioMuxArgs({
                      videoOnlyName,
                      originalInputName: origInputName,
                      outputName,
                      videoEdit: effectiveVideoEdit,
                      dubbingName: dubInputName,
                      dubbingConfig: {
                        ...snapshot.dubbingConfig,
                        audioMode: 'replace',
                      },
                    });
                    exitCode = await ffmpeg.exec(replaceOnlyArgs);
                  }
                }

                if (controller.signal.aborted) {
                  throw new DOMException('Đã hủy xuất video.', 'AbortError');
                }
                if (exitCode !== 0) {
                  throw new Error(`ffmpeg audio mux exited with code ${exitCode}`);
                }

                const data = await ffmpeg.readFile(outputName);
                const bytes =
                  data instanceof Uint8Array
                    ? new Uint8Array(data)
                    : new TextEncoder().encode(data);
                return new Blob([bytes.buffer], { type: 'video/mp4' });
              } finally {
                detach();
                if (sharedExportFfmpeg === ffmpeg) {
                  await safeDeleteFiles(ffmpeg, tempFiles);
                }
                ffmpegInUse = false;
              }
            },
            {
              signal: controller.signal,
              onWaiting: () => {
                updateProgress(
                  84,
                  'Đang chờ tác vụ tách audio hoàn tất để ghép âm thanh...',
                );
              },
            },
          );

          await finishWithBlob(finalBlob);
        } catch (err: unknown) {
          if (isAbortError(err) || controller.signal.aborted) {
            set((state) =>
              state.activeJob?.jobId === jobId ? { activeJob: null } : state,
            );
            return;
          }
          failWithError(
            err instanceof Error
              ? `Xuất Hybrid thất bại: ${err.message} — bạn có thể chuyển sang chế độ ffmpeg.wasm.`
              : 'Xuất Hybrid thất bại.',
          );
        } finally {
          if (activeAbortController === controller) {
            activeAbortController = null;
          }
        }
        return;
      }

      // Full ffmpeg.wasm burn-in path
      try {
        const finalBlob = await runWithFfmpegLock(
          'video-export-burnin',
          async () => {
            ffmpegInUse = true;
            const { ffmpeg, detach } = await ensureExportFfmpeg((ratio) => {
              const pct = Math.min(99, Math.max(10, Math.round(ratio * 100)));
              updateProgress(pct, `Đang mã hóa video cục bộ (${pct}%)...`);
            });

            const inputExt =
              snapshot.videoFile.name.split('.').pop()?.toLowerCase() || 'mp4';
            const inputName = `input.${inputExt}`;
            const assName = 'subtitles.ass';
            const outputName = 'output.mp4';
            const dubInputName = 'dubbing.wav';
            const tempFiles = [inputName, assName, outputName];

            try {
              updateProgress(10, 'Đang nạp video, logo & phụ đề vào bộ nhớ ảo...');
              await ffmpeg.writeFile(
                inputName,
                await fetchFile(snapshot.videoFile),
              );

              let logoName: string | undefined;
              if (snapshot.logoFile) {
                const logoExt =
                  snapshot.logoFile.name.split('.').pop()?.toLowerCase() || 'png';
                logoName = `logo.${logoExt}`;
                tempFiles.push(logoName);
                await ffmpeg.writeFile(logoName, await fetchFile(snapshot.logoFile));
              }

              if (includeDubbing && snapshot.dubbingBlob) {
                tempFiles.push(dubInputName);
                await ffmpeg.writeFile(
                  dubInputName,
                  await fetchFile(snapshot.dubbingBlob),
                );
              }

              let fontsDir: string | undefined;
              let fontFamilyOverride: string | undefined;
              try {
                await ffmpeg.createDir('/fonts');
              } catch {
                // Directory may already exist
              }

              if (snapshot.fontFile) {
                const fontBytes = await fetchFile(snapshot.fontFile);
                await ffmpeg.writeFile('/fonts/custom.ttf', fontBytes);
                fontsDir = '/fonts';
                fontFamilyOverride = readTtfFamilyName(fontBytes) ?? undefined;
              } else {
                const fontRes = await fetch(DEFAULT_BUNDLED_FONT_URL);
                if (fontRes.ok) {
                  const fontBytes = new Uint8Array(await fontRes.arrayBuffer());
                  await ffmpeg.writeFile('/fonts/default.ttf', fontBytes);
                  fontsDir = '/fonts';
                  fontFamilyOverride =
                    readTtfFamilyName(fontBytes) ?? DEFAULT_BUNDLED_FONT_FAMILY;
                }
              }

              const outDims = resolveOutputDimensions(
                snapshot.videoWidth,
                snapshot.videoHeight,
                effectiveVideoEdit.aspectRatio,
              );
              const assContent = generateStyledAss(
                snapshot.cues,
                snapshot.style,
                outDims.width,
                outDims.height,
                snapshot.projectTitle,
                {
                  trimStartMs: effectiveVideoEdit.trimStartMs,
                  trimEndMs: effectiveVideoEdit.trimEndMs,
                  overlay: snapshot.overlay,
                  fontFamilyOverride,
                },
              );
              await ffmpeg.writeFile(assName, new TextEncoder().encode(assContent));

              const args = buildFfmpegBurnInArgs({
                inputName,
                outputName,
                assName,
                blurBox: snapshot.blurBox,
                videoEdit: effectiveVideoEdit,
                overlay: snapshot.overlay,
                logoName,
                dubbingName: includeDubbing ? dubInputName : undefined,
                dubbingConfig: includeDubbing
                  ? snapshot.dubbingConfig
                  : undefined,
                duckedIntervals: includeDubbing
                  ? snapshot.duckedIntervals
                  : undefined,
                videoWidth: snapshot.videoWidth,
                videoHeight: snapshot.videoHeight,
                videoDurationMs: snapshot.videoDurationMs,
                fontsDir,
              });

              updateProgress(
                14,
                'Đang xử lý khung hình, che sub & đóng cứng phụ đề...',
              );
              let exitCode = await ffmpeg.exec(args);
              if (
                exitCode !== 0 &&
                includeDubbing &&
                snapshot.dubbingConfig &&
                !controller.signal.aborted
              ) {
                const fallbackArgs = buildFfmpegBurnInArgs({
                  inputName,
                  outputName,
                  assName,
                  blurBox: snapshot.blurBox,
                  videoEdit: effectiveVideoEdit,
                  overlay: snapshot.overlay,
                  logoName,
                  dubbingName: dubInputName,
                  dubbingConfig: {
                    ...snapshot.dubbingConfig,
                    audioMode: 'replace',
                  },
                  videoWidth: snapshot.videoWidth,
                  videoHeight: snapshot.videoHeight,
                  videoDurationMs: snapshot.videoDurationMs,
                  fontsDir,
                });
                exitCode = await ffmpeg.exec(fallbackArgs);
              }

              if (controller.signal.aborted) {
                throw new DOMException('Đã hủy xuất video.', 'AbortError');
              }
              if (exitCode !== 0) {
                throw new Error(`ffmpeg exited with code ${exitCode}`);
              }

              const data = await ffmpeg.readFile(outputName);
              const bytes =
                data instanceof Uint8Array
                  ? new Uint8Array(data)
                  : new TextEncoder().encode(data);
              return new Blob([bytes.buffer], { type: 'video/mp4' });
            } finally {
              detach();
              if (sharedExportFfmpeg === ffmpeg) {
                await safeDeleteFiles(ffmpeg, tempFiles);
              }
              ffmpegInUse = false;
            }
          },
          {
            signal: controller.signal,
            onWaiting: () => {
              updateProgress(
                6,
                'Đang chờ tác vụ tách audio hoàn tất để bắt đầu mã hóa...',
              );
            },
          },
        );

        await finishWithBlob(finalBlob);
      } catch (err: unknown) {
        if (isAbortError(err) || controller.signal.aborted) {
          set((state) =>
            state.activeJob?.jobId === jobId ? { activeJob: null } : state,
          );
          return;
        }
        failWithError(
          err instanceof Error
            ? `Xuất video thất bại: ${err.message}`
            : 'Xuất video thất bại trên trình duyệt.',
        );
      } finally {
        if (activeAbortController === controller) {
          activeAbortController = null;
        }
      }
    })();

    return { started: true };
  },
}));
