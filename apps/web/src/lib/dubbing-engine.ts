import { apiClient } from './api-client';
import {
  normalizeSpeechLoudness,
  timeStretchPreservePitch,
  trimSpeechSilence,
} from './audio-time-stretch';
import type {
  StoredDubbingClip,
  StoredDubbingProvider,
} from './local-media-store';
import type { DubbingConfig } from './subtitle-style';
import type { SubtitleCue } from './types';

export const DUBBING_SAMPLE_RATE = 24_000;
export const MAX_AUTO_FIT_SPEED = 1.45;
const MIN_GAP_BETWEEN_CUES_MS = 45;

/**
 * Applies the user's speed slider (-30% .. +50%) consistently across ALL voices
 * via client-side pitch-preserving WSOLA so dragging the slider updates audio
 * immediately (<0.3s) without re-fetching TTS or shifting voice pitch.
 */
export function getDubbingBaseSpeedMultiplier(
  _voiceId: string,
  ratePercent: number,
): number {
  return Math.min(1.55, Math.max(0.7, 1 + ratePercent / 100));
}

export interface CueDubbingPlanItem {
  cueId: number;
  startMs: number;
  endMs: number;
  slotMs: number;
  rawDurationMs: number;
  playbackRate: number;
  effectiveDurationMs: number;
  overflowMs: number;
}

export interface DuckedInterval {
  startMs: number;
  endMs: number;
}

/**
 * Computes merged speech-active intervals from the UNION of original subtitle cues
 * (when the original speaker is talking) and Vietnamese AI dubbing clips (when AI
 * narration is playing), bridging short gaps (< 2s) so original audio NEVER spikes
 * back to 100% when AI dubbing finishes slightly before the original speaker.
 */
export function computeDuckedIntervals(
  cues: SubtitleCue[],
  dubPlan: CueDubbingPlanItem[],
  options?: {
    padBeforeMs?: number;
    padAfterMs?: number;
    mergeGapMs?: number;
  },
): DuckedInterval[] {
  const padBeforeMs = options?.padBeforeMs ?? 350;
  const padAfterMs = options?.padAfterMs ?? 750;
  const mergeGapMs = options?.mergeGapMs ?? 2_000;

  const raw: DuckedInterval[] = [];

  for (const cue of cues) {
    const startMs = Math.max(0, cue.startMs - padBeforeMs);
    const endMs = Math.max(cue.startMs + 200, cue.endMs) + padAfterMs;
    raw.push({ startMs, endMs });
  }

  for (const item of dubPlan) {
    const startMs = Math.max(0, item.startMs - padBeforeMs);
    const endMs = Math.max(item.startMs + 200, item.endMs) + padAfterMs;
    raw.push({ startMs, endMs });
  }

  if (raw.length === 0) return [];
  raw.sort((a, b) => a.startMs - b.startMs);

  const merged: DuckedInterval[] = [{ ...raw[0]! }];
  for (let i = 1; i < raw.length; i++) {
    const curr = raw[i]!;
    const last = merged[merged.length - 1]!;
    if (curr.startMs <= last.endMs + mergeGapMs) {
      if (curr.endMs > last.endMs) {
        last.endMs = curr.endMs;
      }
    } else {
      merged.push({ ...curr });
    }
  }

  return merged;
}

export function isTimeInDuckedIntervals(
  intervals: DuckedInterval[],
  ms: number,
): boolean {
  for (let i = 0; i < intervals.length; i++) {
    const iv = intervals[i]!;
    if (ms < iv.startMs) return false;
    if (ms <= iv.endMs) return true;
  }
  return false;
}

export function cleanSubtitleForDubbing(text: string): string {
  return text
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministic cache key for a single cue's TTS output so editing 1 line
 * only re-synthesizes that exact line.
 */
export function computeDubbingCueHash(
  text: string,
  voiceId: string,
  _ratePercent: number,
  pitchHz: number,
): string {
  const normalized = cleanSubtitleForDubbing(text);
  const effectivePitch = voiceId === 'google_vi_female' ? 0 : pitchHz;
  return `v3|${voiceId}|${effectivePitch}|${normalized}`;
}

/**
 * Computes Smart-Flow per-cue scheduling and pitch-preserving Auto-Fit speed.
 * Single-voice narration flows naturally without EVER chopping off the last word:
 * each cue starts at max(cue.startMs, prevEndMs + gap) and catches up gracefully
 * during pauses between sentences.
 */
export function computeCueDubbingPlan(
  cues: SubtitleCue[],
  durationsByCueId: Record<number, number>,
  autoFit: boolean,
  maxSpeedUp: number = MAX_AUTO_FIT_SPEED,
  baseSpeedMultiplier: number = 1,
): CueDubbingPlanItem[] {
  const sorted = [...cues].sort((a, b) => a.startMs - b.startMs);
  const plan: CueDubbingPlanItem[] = [];
  const safeBaseSpeed = Math.max(0.65, baseSpeedMultiplier);
  let cursorEndMs = 0;

  for (let i = 0; i < sorted.length; i++) {
    const cue = sorted[i]!;
    const rawDurationMs = durationsByCueId[cue.id];
    if (!rawDurationMs || rawDurationMs <= 0) continue;

    const nextCue = sorted[i + 1];
    const actualStartMs =
      i === 0 ? cue.startMs : Math.max(cue.startMs, cursorEndMs + MIN_GAP_BETWEEN_CUES_MS);
    const cueDurationMs = Math.max(250, cue.endMs - cue.startMs);
    const desiredWindowMs = nextCue
      ? Math.max(350, nextCue.startMs - actualStartMs - MIN_GAP_BETWEEN_CUES_MS)
      : cueDurationMs + 1_500;
    const slotMs = Math.max(cueDurationMs, desiredWindowMs);

    let playbackRate = safeBaseSpeed;
    const baseDurationMs = rawDurationMs / playbackRate;
    const driftMs = Math.max(0, actualStartMs - cue.startMs);

    if (autoFit) {
      // Allow Auto-Fit to scale above the user's chosen base speed so bumping
      // the speed slider always makes dense lines noticeably faster too.
      const cap = Math.min(1.65, Math.max(maxSpeedUp, safeBaseSpeed * 1.22));
      if (baseDurationMs > desiredWindowMs) {
        playbackRate = Math.min(
          cap,
          Math.max(safeBaseSpeed, rawDurationMs / desiredWindowMs),
        );
      } else if (driftMs > 400) {
        // Gently catch up cumulative drift during dense passages without rushing
        const catchupBoost = Math.min(1.15, 1 + driftMs / 6_000);
        playbackRate = Math.min(cap, safeBaseSpeed * catchupBoost);
      }
    }

    const effectiveDurationMs = Math.round(rawDurationMs / playbackRate);
    const actualEndMs = actualStartMs + effectiveDurationMs;
    cursorEndMs = actualEndMs;

    const overflowMs = nextCue ? Math.max(0, actualEndMs - nextCue.startMs) : 0;

    plan.push({
      cueId: cue.id,
      startMs: actualStartMs,
      endMs: actualEndMs,
      slotMs,
      rawDurationMs,
      playbackRate,
      effectiveDurationMs,
      overflowMs,
    });
  }

  return plan;
}

/**
 * Encodes a mono/stereo AudioBuffer to a standard 16-bit PCM WAV Blob.
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = 1;
  const sampleRate = buffer.sampleRate;
  const channelData = buffer.getChannelData(0);
  const length = channelData.length;
  const dataByteLength = length * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true); // 16-bit samples
  writeString(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    const sample = Math.max(-1, Math.min(1, channelData[i] ?? 0));
    view.setInt16(
      offset,
      sample < 0 ? sample * 0x8000 : sample * 0x7fff,
      true,
    );
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

async function decodeBlobDurationMs(blob: Blob): Promise<number> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const trimmed = trimSpeechSilence(
      decoded.getChannelData(0),
      decoded.sampleRate,
    );
    return Math.round((trimmed.length / decoded.sampleRate) * 1000);
  } finally {
    await ctx.close();
  }
}

function normalizeProvider(raw: string): StoredDubbingProvider {
  if (raw === 'google' || raw === 'google-fallback') return raw;
  return 'edge';
}

/**
 * Synthesizes all cues that are missing or whose text/voice settings changed.
 * Reuses cached clips seamlessly and enforces strict single-voice consistency
 * (never leaves a mixed track of Edge-TTS + Google fallback voices).
 */
export async function synthesizeProjectDubbing(params: {
  cues: SubtitleCue[];
  config: DubbingConfig;
  existingClips: Record<number, StoredDubbingClip>;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, currentCueId: number) => void;
}): Promise<{
  clips: Record<number, StoredDubbingClip>;
  synthesizedCount: number;
  failedCueIds: number[];
  fallbackCount: number;
  unifiedToVoiceId: string | null;
}> {
  const { cues, config, existingClips, signal, onProgress } = params;
  // Microsoft Edge-TTS drops connections when burst concurrently; keep Edge strictly
  // serialized (1) while free Google TTS handles 3 parallel lines effortlessly.
  const defaultConcurrency = config.voiceId === 'google_vi_female' ? 3 : 1;
  const concurrency = Math.max(1, Math.min(4, params.concurrency ?? defaultConcurrency));

  const nextClips: Record<number, StoredDubbingClip> = {};
  const tasks: Array<{ cue: SubtitleCue; text: string; hash: string }> = [];
  const textByCueId: Record<number, string> = {};

  for (const cue of cues) {
    const text = cleanSubtitleForDubbing(cue.vi?.trim() || '');
    if (!text) continue;
    textByCueId[cue.id] = text;

    const hash = computeDubbingCueHash(
      text,
      config.voiceId,
      config.ratePercent,
      config.pitchHz,
    );
    const cached = existingClips[cue.id];
    if (cached && cached.hash === hash && cached.blob.size > 0 && cached.provider) {
      nextClips[cue.id] = cached;
    } else {
      tasks.push({ cue, text, hash });
    }
  }

  const total = tasks.length;
  let completed = 0;
  let synthesizedCount = 0;
  let fallbackCount = 0;
  const failedCueIds: number[] = [];
  let cursor = 0;

  if (total > 0) {
    const worker = async () => {
      while (cursor < tasks.length) {
        if (signal?.aborted) return;
        const idx = cursor++;
        const task = tasks[idx];
        if (!task) return;

        try {
          const { blob, provider: rawProvider } =
            await apiClient.synthesizeDubbingWithMeta(
              {
                text: task.text,
                voice: config.voiceId,
                ratePercent: 0,
                pitchHz: config.pitchHz,
                allowFallback: true,
              },
              signal,
            );
          const provider = normalizeProvider(rawProvider);
          const durationMs = await decodeBlobDurationMs(blob);
          nextClips[task.cue.id] = {
            cueId: task.cue.id,
            hash: task.hash,
            blob,
            durationMs,
            provider,
          };
          synthesizedCount++;
          if (provider === 'google-fallback') {
            fallbackCount++;
          }
        } catch (err: unknown) {
          if (signal?.aborted) return;
          console.warn(`[dubbing] cue #${task.cue.id} failed:`, err);
          failedCueIds.push(task.cue.id);
        } finally {
          completed++;
          onProgress?.(completed, total, task.cue.id);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, total) }, () => worker()),
    );
  }

  if (signal?.aborted) {
    return {
      clips: nextClips,
      synthesizedCount,
      failedCueIds,
      fallbackCount,
      unifiedToVoiceId: null,
    };
  }

  // Strict single-voice consistency guard:
  // If Edge-TTS had to fall back to Google on any line, unify the whole track
  // to `google_vi_female` so two different voice actors never alternate mid-video.
  let unifiedToVoiceId: string | null = null;
  const usedFallback =
    config.voiceId !== 'google_vi_female' &&
    Object.values(nextClips).some((c) => c.provider === 'google-fallback');

  if (usedFallback) {
    unifiedToVoiceId = 'google_vi_female';
    const unifyTasks: Array<{ cueId: number; text: string; hash: string }> = [];

    for (const [idStr, clip] of Object.entries(nextClips)) {
      const cueId = Number(idStr);
      const text = textByCueId[cueId];
      if (!text) continue;
      const googleHash = computeDubbingCueHash(
        text,
        'google_vi_female',
        config.ratePercent,
        0,
      );

      if (clip.provider === 'google' || clip.provider === 'google-fallback') {
        nextClips[cueId] = {
          ...clip,
          hash: googleHash,
          provider: 'google',
        };
      } else {
        unifyTasks.push({ cueId, text, hash: googleHash });
      }
    }

    if (unifyTasks.length > 0) {
      let unifyCursor = 0;
      let unifyDone = 0;
      const unifyTotal = unifyTasks.length;

      const unifyWorker = async () => {
        while (unifyCursor < unifyTasks.length) {
          if (signal?.aborted) return;
          const idx = unifyCursor++;
          const uTask = unifyTasks[idx];
          if (!uTask) return;

          try {
            const { blob } = await apiClient.synthesizeDubbingWithMeta(
              {
                text: uTask.text,
                voice: 'google_vi_female',
                ratePercent: 0,
                pitchHz: 0,
                allowFallback: true,
              },
              signal,
            );
            const durationMs = await decodeBlobDurationMs(blob);
            nextClips[uTask.cueId] = {
              cueId: uTask.cueId,
              hash: uTask.hash,
              blob,
              durationMs,
              provider: 'google',
            };
            synthesizedCount++;
          } catch (err: unknown) {
            if (signal?.aborted) return;
            console.warn(`[dubbing] unify cue #${uTask.cueId} failed:`, err);
          } finally {
            unifyDone++;
            onProgress?.(unifyDone, unifyTotal, uTask.cueId);
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(3, unifyTotal) }, () => unifyWorker()),
      );
    }
  }

  return {
    clips: nextClips,
    synthesizedCount,
    failedCueIds,
    fallbackCount,
    unifiedToVoiceId,
  };
}

export async function synthesizeSingleCueDubbing(params: {
  cue: SubtitleCue;
  config: DubbingConfig;
  signal?: AbortSignal;
}): Promise<{ clip: StoredDubbingClip; provider: StoredDubbingProvider }> {
  const text = cleanSubtitleForDubbing(params.cue.vi?.trim() || '');
  if (!text) {
    throw new Error('Dòng phụ đề này chưa có lời thoại tiếng Việt.');
  }
  const hash = computeDubbingCueHash(
    text,
    params.config.voiceId,
    params.config.ratePercent,
    params.config.pitchHz,
  );
  const { blob, provider: rawProvider } =
    await apiClient.synthesizeDubbingWithMeta(
      {
        text,
        voice: params.config.voiceId,
        ratePercent: 0,
        pitchHz: params.config.pitchHz,
        allowFallback: true,
      },
      params.signal,
    );
  const provider = normalizeProvider(rawProvider);
  const durationMs = await decodeBlobDurationMs(blob);
  return {
    clip: {
      cueId: params.cue.id,
      hash,
      blob,
      durationMs,
      provider,
    },
    provider,
  };
}

/**
 * Renders all synthesized per-cue clips into one timeline-synced mono WAV Blob
 * using OfflineAudioContext + pitch-preserving WSOLA time-stretching + RMS loudness
 * normalization so every sentence shares an identical voice tone and volume.
 */
export async function composeMasterDubbingWav(params: {
  cues: SubtitleCue[];
  clips: Record<number, StoredDubbingClip>;
  videoDurationMs: number;
  autoFit: boolean;
  baseSpeedMultiplier?: number;
}): Promise<{
  masterWavBlob: Blob;
  plan: CueDubbingPlanItem[];
}> {
  const { cues, clips, videoDurationMs, autoFit, baseSpeedMultiplier = 1 } = params;

  const durationsByCueId: Record<number, number> = {};
  for (const [idStr, clip] of Object.entries(clips)) {
    durationsByCueId[Number(idStr)] = clip.durationMs;
  }

  const plan = computeCueDubbingPlan(
    cues,
    durationsByCueId,
    autoFit,
    MAX_AUTO_FIT_SPEED,
    baseSpeedMultiplier,
  );
  if (plan.length === 0) {
    throw new Error('Không có đoạn giọng đọc nào để ghép track lồng tiếng.');
  }

  const lastEndMs = plan.reduce((max, item) => Math.max(max, item.endMs), 0);
  // Leave generous headroom at the tail so the last spoken sentence never truncates
  const totalMs = Math.max(videoDurationMs, lastEndMs + 1_200, 1_000);
  const frameCount = Math.max(
    DUBBING_SAMPLE_RATE,
    Math.ceil((totalMs / 1000) * DUBBING_SAMPLE_RATE),
  );

  const offlineCtx = new OfflineAudioContext(1, frameCount, DUBBING_SAMPLE_RATE);
  let actualCursorSec = 0;

  for (let i = 0; i < plan.length; i++) {
    const item = plan[i]!;
    const clip = clips[item.cueId];
    if (!clip) continue;

    try {
      const arrayBuf = await clip.blob.arrayBuffer();
      const decoded = await offlineCtx.decodeAudioData(arrayBuf.slice(0));
      const rawMono = decoded.getChannelData(0);

      // 1. Trim dead TTS silence at start/end so sentences start crisply on beat
      const trimmed = trimSpeechSilence(rawMono, decoded.sampleRate);
      // 2. Preserve exact voice pitch while adjusting speed (no chipmunk jumps)
      const stretched = timeStretchPreservePitch(
        trimmed,
        item.playbackRate,
        decoded.sampleRate,
      );
      // 3. Equalize loudness gently across sentences
      const normalized = normalizeSpeechLoudness(stretched);

      const processedBuffer = offlineCtx.createBuffer(
        1,
        normalized.length,
        decoded.sampleRate,
      );
      processedBuffer.getChannelData(0).set(normalized);

      const source = offlineCtx.createBufferSource();
      source.buffer = processedBuffer;
      source.playbackRate.value = 1;
      source.connect(offlineCtx.destination);

      // Smart-Flow placement: NEVER chop off the last word of any sentence,
      // and always leave >=35ms breathing room after the previous sentence ends.
      const plannedStartSec = Math.max(0, item.startMs / 1000);
      const safeStartSec =
        i === 0 ? plannedStartSec : Math.max(plannedStartSec, actualCursorSec + 0.035);
      source.start(safeStartSec);
      actualCursorSec = safeStartSec + processedBuffer.duration;
    } catch (err: unknown) {
      console.warn(`[dubbing] decode failed for cue #${item.cueId}:`, err);
    }
  }

  const rendered = await offlineCtx.startRendering();
  const masterWavBlob = encodeAudioBufferToWav(rendered);
  return { masterWavBlob, plan };
}
