import { create } from 'zustand';
import {
  composeMasterDubbingWav,
  getDubbingBaseSpeedMultiplier,
  synthesizeProjectDubbing,
} from './dubbing-engine';
import {
  saveDubbingCacheForProject,
  type StoredDubbingClip,
} from './local-media-store';
import {
  DUBBING_VOICE_PRESETS,
  type DubbingConfig,
} from './subtitle-style';
import type { SubtitleCue } from './types';

export type DubbingJobStatus = 'running' | 'completed' | 'error' | 'cancelled';

export interface DubbingJobState {
  projectId: string;
  projectTitle: string;
  status: DubbingJobStatus;
  done: number;
  total: number;
  voiceLabel: string;
  error?: string;
  failedCueIds?: number[];
  updatedAt: number;
}

export interface DubbingNotification {
  id: number;
  projectId: string;
  projectTitle: string;
  message: string;
  dismissed: boolean;
}

export interface StartDubbingJobInput {
  projectId: string;
  projectTitle: string;
  cues: SubtitleCue[];
  config: DubbingConfig;
  existingClips: Record<number, StoredDubbingClip>;
  videoDurationMs: number;
  translatedCuesCount: number;
  expectedTotal: number;
}

interface DubbingManagerState {
  jobsByProject: Record<string, DubbingJobState>;
  completedSeqByProject: Record<string, number>;
  lastNotification: DubbingNotification | null;
  startDubbingJob: (input: StartDubbingJobInput) => void;
  cancelDubbingJob: (projectId: string) => void;
  clearProjectJob: (projectId: string) => void;
  clearJobError: (projectId: string) => void;
  dismissNotification: () => void;
}

// Keep AbortControllers outside reactive Zustand state
const activeControllers = new Map<string, AbortController>();
let notificationSeq = 0;

export const useDubbingManagerStore = create<DubbingManagerState>(
  (set, get) => {
    const updateJob = (
      projectId: string,
      updater: (prev: DubbingJobState | undefined) => DubbingJobState,
    ) => {
      set((state) => ({
        jobsByProject: {
          ...state.jobsByProject,
          [projectId]: updater(state.jobsByProject[projectId]),
        },
      }));
    };

    const pushNotification = (
      projectId: string,
      projectTitle: string,
      message: string,
    ) => {
      notificationSeq += 1;
      set({
        lastNotification: {
          id: notificationSeq,
          projectId,
          projectTitle,
          message,
          dismissed: false,
        },
      });
    };

    return {
      jobsByProject: {},
      completedSeqByProject: {},
      lastNotification: null,

      startDubbingJob: (input) => {
        const {
          projectId,
          projectTitle,
          cues,
          config,
          existingClips,
          videoDurationMs,
          translatedCuesCount,
          expectedTotal,
        } = input;

        // Guard: never spawn duplicate concurrent dubbing runs for the same project
        if (get().jobsByProject[projectId]?.status === 'running') {
          return;
        }

        const selectedVoiceLabel =
          DUBBING_VOICE_PRESETS.find((v) => v.id === config.voiceId)?.label ??
          config.voiceId;

        // Snapshot mutable inputs so navigating away or editing another project never mutates this run
        const frozenCues = cues.map((c) => ({ ...c }));
        const frozenConfig: DubbingConfig = { ...config };
        const frozenExistingClips: Record<number, StoredDubbingClip> = {
          ...existingClips,
        };

        const controller = new AbortController();
        activeControllers.set(projectId, controller);

        updateJob(projectId, () => ({
          projectId,
          projectTitle,
          status: 'running',
          done: 0,
          total: expectedTotal,
          voiceLabel: selectedVoiceLabel,
          error: undefined,
          failedCueIds: undefined,
          updatedAt: Date.now(),
        }));

        void (async () => {
          try {
            const { clips, synthesizedCount, failedCueIds } =
              await synthesizeProjectDubbing({
                cues: frozenCues,
                config: frozenConfig,
                existingClips: frozenExistingClips,
                signal: controller.signal,
                onProgress: (done, total) => {
                  updateJob(projectId, (prev) => ({
                    projectId,
                    projectTitle,
                    status: 'running',
                    done,
                    total,
                    voiceLabel: prev?.voiceLabel ?? selectedVoiceLabel,
                    updatedAt: Date.now(),
                  }));
                },
              });

            if (controller.signal.aborted) {
              updateJob(projectId, (prev) => ({
                projectId,
                projectTitle,
                status: 'cancelled',
                done: prev?.done ?? 0,
                total: prev?.total ?? expectedTotal,
                voiceLabel: selectedVoiceLabel,
                updatedAt: Date.now(),
              }));
              pushNotification(
                projectId,
                projectTitle,
                `Đã hủy tạo giọng đọc AI cho "${projectTitle}".`,
              );
              return;
            }

            if (Object.keys(clips).length === 0) {
              const errMsg = `Máy chủ Edge-TTS của Microsoft đang quá tải nên chưa tạo được dòng nào cho giọng "${selectedVoiceLabel}". Hãy thử lại sau ít giây hoặc tự chọn giọng "Chị Google" để tạo tức thì.`;
              updateJob(projectId, (prev) => ({
                projectId,
                projectTitle,
                status: 'error',
                done: prev?.done ?? 0,
                total: prev?.total ?? expectedTotal,
                voiceLabel: selectedVoiceLabel,
                error: errMsg,
                updatedAt: Date.now(),
              }));
              pushNotification(
                projectId,
                projectTitle,
                `Chưa tạo được giọng đọc AI cho "${projectTitle}".`,
              );
              return;
            }

            const effectiveBaseSpeed = getDubbingBaseSpeedMultiplier(
              frozenConfig.voiceId,
              frozenConfig.ratePercent,
            );

            const { masterWavBlob, plan } = await composeMasterDubbingWav({
              cues: frozenCues,
              clips,
              videoDurationMs,
              autoFit: frozenConfig.autoFit,
              baseSpeedMultiplier: effectiveBaseSpeed,
            });

            if (controller.signal.aborted) {
              return;
            }

            await saveDubbingCacheForProject(projectId, clips, masterWavBlob);

            const overflowCount = plan.filter((p) => p.overflowMs > 0).length;
            const partialError =
              failedCueIds.length > 0
                ? `Đã giữ nguyên 100% giọng "${selectedVoiceLabel}" (${plan.length}/${translatedCuesCount} dòng). Còn ${failedCueIds.length} dòng bị Microsoft ngắt kết nối (#${failedCueIds.slice(0, 5).join(', ')}) — bấm lại nút trên để tạo bù đúng giọng này.`
                : undefined;

            const noticeMsg =
              synthesizedCount === 0
                ? `Đã ghép lại lồng tiếng "${projectTitle}" (${plan.length} dòng từ cache, giọng "${selectedVoiceLabel}").`
                : `Đã tạo giọng AI "${projectTitle}": ${plan.length}/${translatedCuesCount} dòng (${selectedVoiceLabel}${overflowCount > 0 ? ` · ${overflowCount} dòng hơi dài` : ''}).`;

            set((state) => ({
              jobsByProject: {
                ...state.jobsByProject,
                [projectId]: {
                  projectId,
                  projectTitle,
                  status: 'completed',
                  done: plan.length,
                  total: translatedCuesCount,
                  voiceLabel: selectedVoiceLabel,
                  error: partialError,
                  failedCueIds: failedCueIds.length > 0 ? failedCueIds : undefined,
                  updatedAt: Date.now(),
                },
              },
              completedSeqByProject: {
                ...state.completedSeqByProject,
                [projectId]: (state.completedSeqByProject[projectId] ?? 0) + 1,
              },
            }));

            pushNotification(projectId, projectTitle, noticeMsg);
          } catch (err: unknown) {
            if (controller.signal.aborted) {
              updateJob(projectId, (prev) => ({
                projectId,
                projectTitle,
                status: 'cancelled',
                done: prev?.done ?? 0,
                total: prev?.total ?? expectedTotal,
                voiceLabel: selectedVoiceLabel,
                updatedAt: Date.now(),
              }));
              return;
            }
            const errMsg =
              err instanceof Error
                ? err.message
                : 'Tạo giọng đọc lồng tiếng thất bại.';
            updateJob(projectId, (prev) => ({
              projectId,
              projectTitle,
              status: 'error',
              done: prev?.done ?? 0,
              total: prev?.total ?? expectedTotal,
              voiceLabel: selectedVoiceLabel,
              error: errMsg,
              updatedAt: Date.now(),
            }));
            pushNotification(
              projectId,
              projectTitle,
              `Lỗi tạo giọng đọc "${projectTitle}": ${errMsg}`,
            );
          } finally {
            if (activeControllers.get(projectId) === controller) {
              activeControllers.delete(projectId);
            }
          }
        })();
      },

      cancelDubbingJob: (projectId) => {
        const ctrl = activeControllers.get(projectId);
        if (ctrl) {
          ctrl.abort();
          activeControllers.delete(projectId);
        }
        const existing = get().jobsByProject[projectId];
        if (existing && existing.status === 'running') {
          updateJob(projectId, (prev) => ({
            projectId,
            projectTitle: prev?.projectTitle ?? '',
            status: 'cancelled',
            done: prev?.done ?? 0,
            total: prev?.total ?? 0,
            voiceLabel: prev?.voiceLabel ?? '',
            updatedAt: Date.now(),
          }));
        }
      },

      clearProjectJob: (projectId) => {
        const ctrl = activeControllers.get(projectId);
        if (ctrl) {
          ctrl.abort();
          activeControllers.delete(projectId);
        }
        set((state) => {
          if (!state.jobsByProject[projectId]) return state;
          const next = { ...state.jobsByProject };
          delete next[projectId];
          return { jobsByProject: next };
        });
      },

      clearJobError: (projectId) => {
        const existing = get().jobsByProject[projectId];
        if (!existing?.error) return;
        updateJob(projectId, (prev) =>
          prev ? { ...prev, error: undefined } : existing,
        );
      },

      dismissNotification: () => {
        set((state) => ({
          lastNotification: state.lastNotification
            ? { ...state.lastNotification, dismissed: true }
            : null,
        }));
      },
    };
  },
);
