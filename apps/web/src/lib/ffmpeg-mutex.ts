/**
 * Lightweight FIFO mutex to prevent concurrent `ffmpeg.wasm` runs (e.g.,
 * extracting audio for a new ASR project while a background MP4 export is
 * running an ffmpeg mux/burn-in stage) from colliding in browser WASM RAM.
 */

let lockTail: Promise<void> = Promise.resolve();
let busyCount = 0;
let activeLabel: string | null = null;

export function isFfmpegBusy(): boolean {
  return busyCount > 0;
}

export function getActiveFfmpegTaskLabel(): string | null {
  return activeLabel;
}

export async function runWithFfmpegLock<T>(
  label: string,
  task: () => Promise<T>,
  options?: {
    onWaiting?: () => void;
    signal?: AbortSignal;
  },
): Promise<T> {
  if (options?.signal?.aborted) {
    throw new DOMException('Thao tác đã bị hủy.', 'AbortError');
  }

  const prevTail = lockTail;
  if (busyCount > 0) {
    options?.onWaiting?.();
  }

  busyCount += 1;
  let release!: () => void;
  lockTail = new Promise<void>((resolve) => {
    release = resolve;
  });

  try {
    await prevTail;
    if (options?.signal?.aborted) {
      throw new DOMException('Thao tác đã bị hủy.', 'AbortError');
    }
    activeLabel = label;
    return await task();
  } finally {
    if (activeLabel === label) {
      activeLabel = null;
    }
    busyCount = Math.max(0, busyCount - 1);
    release();
  }
}
