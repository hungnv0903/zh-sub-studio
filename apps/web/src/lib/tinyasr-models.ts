const TINYASR_CACHE_NAME = 'busub-tinyasr-models-v10';

let cachedWasmPromise: Promise<ArrayBuffer> | null = null;

async function gunzipIfNeeded(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const header = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (header[0] !== 0x1f || header[1] !== 0x8b) {
    return buf;
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'Trình duyệt không hỗ trợ DecompressionStream(gzip) cho TinyASR. Hãy nâng cấp Chrome/Edge/Safari hoặc chọn Whisper v3.',
    );
  }
  const stream = new Blob([buf])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/**
 * Fetches the official single-threaded TinyASR WASM binary served from `/tinyasr/`.
 * Prefers `tinyasr-relaxed.wasm` when browser supports Relaxed SIMD, falling back
 * automatically to `tinyasr.wasm` (plain SIMD128) — zero COOP/COEP headers required.
 */
export async function fetchTinyAsrWasm(): Promise<ArrayBuffer> {
  if (!cachedWasmPromise) {
    cachedWasmPromise = (async () => {
      try {
        const relaxedRes = await fetch('/tinyasr/tinyasr-relaxed.wasm');
        if (relaxedRes.ok) {
          const relaxedBuf = await relaxedRes.arrayBuffer();
          if (WebAssembly.validate(relaxedBuf)) {
            return relaxedBuf;
          }
        }
      } catch {
        // Fall through to standard SIMD128 build
      }

      const stdRes = await fetch('/tinyasr/tinyasr.wasm');
      if (!stdRes.ok) {
        throw new Error(`Không tải được nhân TinyASR WASM (HTTP ${stdRes.status}).`);
      }
      const stdBuf = await stdRes.arrayBuffer();
      if (!WebAssembly.validate(stdBuf)) {
        throw new Error(
          'Trình duyệt này chưa hỗ trợ WebAssembly SIMD128 để chạy TinyASR cục bộ.',
        );
      }
      return stdBuf;
    })().catch((err: unknown) => {
      cachedWasmPromise = null;
      throw err;
    });
  }

  // Return a cloned copy so postMessage transfer never empties the cached buffer
  const master = await cachedWasmPromise;
  return master.slice(0);
}

export interface FetchModelProgress {
  loadedBytes: number;
  totalBytes: number;
  fromCache: boolean;
}

/**
 * Downloads a gzipped TinyASR model (or reads it instantly from Cache Storage)
 * and returns the unpacked ArrayBuffer ready for `tinyasr_load` / `tinylid_load`.
 */
export async function fetchCachedTinyAsrAsset(
  url: string,
  expectedSizeMb: number,
  onProgress?: (info: FetchModelProgress) => void,
): Promise<ArrayBuffer> {
  const hasCacheStorage =
    typeof window !== 'undefined' && 'caches' in window && window.caches;

  if (hasCacheStorage) {
    try {
      const cache = await window.caches.open(TINYASR_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        const rawBuf = await cached.arrayBuffer();
        if (rawBuf.byteLength > 0) {
          onProgress?.({
            loadedBytes: rawBuf.byteLength,
            totalBytes: rawBuf.byteLength,
            fromCache: true,
          });
          return gunzipIfNeeded(rawBuf);
        }
      }
    } catch {
      // Cache Storage blocked (e.g. private browsing) — continue with direct fetch
    }
  }

  const response = await fetch(url, { mode: 'cors' });
  if (!response.ok) {
    throw new Error(
      `Không tải được model TinyASR từ Hugging Face (HTTP ${response.status}).`,
    );
  }

  const headerTotal = Number(response.headers.get('content-length') || '0');
  const totalBytes =
    headerTotal > 0 ? headerTotal : Math.round(expectedSizeMb * 1024 * 1024);

  let compressedBytes: ArrayBuffer;

  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loadedBytes = 0;
    let lastEmitAt = 0;
    onProgress?.({ loadedBytes: 0, totalBytes, fromCache: false });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loadedBytes += value.byteLength;
        const now = performance.now();
        if (now - lastEmitAt >= 120) {
          lastEmitAt = now;
          onProgress?.({ loadedBytes, totalBytes, fromCache: false });
        }
      }
    }

    onProgress?.({
      loadedBytes,
      totalBytes: Math.max(totalBytes, loadedBytes),
      fromCache: false,
    });

    const merged = new Uint8Array(loadedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    compressedBytes = merged.buffer;
  } else {
    compressedBytes = await response.arrayBuffer();
    onProgress?.({
      loadedBytes: compressedBytes.byteLength,
      totalBytes: compressedBytes.byteLength,
      fromCache: false,
    });
  }

  if (hasCacheStorage) {
    try {
      const cache = await window.caches.open(TINYASR_CACHE_NAME);
      await cache.put(
        url,
        new Response(compressedBytes.slice(0), {
          headers: { 'Content-Type': 'application/gzip' },
        }),
      );
    } catch {
      // Ignore quota exceeded on Cache Storage; still use downloaded buffer in RAM
    }
  }

  return gunzipIfNeeded(compressedBytes);
}
