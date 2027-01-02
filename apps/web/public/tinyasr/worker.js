/**
 * BuSub TinyASR WebAssembly Worker (Single-threaded SIMD128 / Relaxed SIMD).
 * Runs 100% client-side with zero SharedArrayBuffer or COOP/COEP headers required.
 * Based on the official Apache-2.0 TinyASR C/WASM API (dkaraush/tinyasr).
 */

let ex = null;
let MEM = null;
let vadBytes = null;
const loadedModels = Object.create(null); // file -> tinyasr_models*
let lidHandle = 0;
let lidLangs = null;

// beam = 0 uses TinyASR's default beam width (4) for highest offline file transcription accuracy.
const FILE_BEAM_WIDTH = 0;
const CHUNK_SAMPLES = 80000; // 5 seconds at 16 kHz

function mem() {
  return new Uint8Array(MEM.buffer);
}

function readCString(ptr) {
  if (!ptr) return null;
  const m = mem();
  let end = ptr;
  while (m[end] !== 0) end++;
  return new TextDecoder().decode(m.slice(ptr, end));
}

function putBytes(bytes) {
  const ptr = ex.tinyasr_alloc(bytes.length);
  mem().set(bytes, ptr);
  return [ptr, bytes.length];
}

function putCString(text) {
  return putBytes(new TextEncoder().encode(String(text || '') + '\0'));
}

function freeBytes(pair) {
  ex.tinyasr_dealloc(pair[0], pair[1]);
}

function withPcm(samples, fn) {
  const byteLen = samples.length * 4;
  const ptr = ex.tinyasr_alloc(byteLen);
  new Float32Array(MEM.buffer, ptr, samples.length).set(samples);
  try {
    return fn(ptr);
  } finally {
    ex.tinyasr_dealloc(ptr, byteLen);
  }
}

function ensureModelLoaded(file, buf) {
  if (loadedModels[file]) return loadedModels[file];
  if (!vadBytes) {
    throw new Error('TinyASR Silero VAD chưa được khởi tạo.');
  }
  const modelPair = putBytes(new Uint8Array(buf));
  const vadPair = putBytes(vadBytes);
  const errPtr = ex.tinyasr_alloc(256);
  mem()[errPtr] = 0;
  let handle = 0;
  let errMsg = null;
  try {
    handle = ex.tinyasr_load(
      modelPair[0],
      modelPair[1],
      vadPair[0],
      vadPair[1],
      errPtr,
      256,
    );
    errMsg = readCString(errPtr);
  } finally {
    freeBytes(modelPair);
    freeBytes(vadPair);
    ex.tinyasr_dealloc(errPtr, 256);
  }
  if (!handle) {
    throw new Error(errMsg || `Không nạp được model TinyASR "${file}".`);
  }
  loadedModels[file] = handle;
  return handle;
}

function ensureLidLoaded(modelBuf) {
  if (lidHandle && lidLangs) return;
  const bytes = new Uint8Array(modelBuf);
  const ptr = ex.tinylid_alloc(bytes.length);
  mem().set(bytes, ptr);
  try {
    lidHandle = ex.tinylid_load(ptr, bytes.length);
  } finally {
    ex.tinylid_dealloc(ptr, bytes.length);
  }
  if (!lidHandle) {
    throw new Error('Không nạp được model nhận diện ngôn ngữ TinyLID.');
  }
  const count = ex.tinylid_num_languages(lidHandle);
  const langs = [];
  for (let i = 0; i < count; i++) {
    langs.push(readCString(ex.tinylid_language(lidHandle, i)) || '');
  }
  lidLangs = langs;
}

self.onmessage = function onMessage(ev) {
  const m = ev.data;
  const reqId = m.id;
  try {
    if (m.type === 'init') {
      vadBytes = new Uint8Array(m.vad);
      const mod = new WebAssembly.Module(m.wasm);
      const inst = new WebAssembly.Instance(mod, {
        env: {
          now: () => performance.now() / 1000,
        },
      });
      ex = inst.exports;
      MEM = ex.memory;
      self.postMessage({ type: 'ok', id: reqId });
      return;
    }

    if (!ex || !MEM) {
      throw new Error('TinyASR WASM chưa khởi tạo.');
    }

    if (m.type === 'has-model') {
      self.postMessage({
        type: 'has-model-result',
        id: reqId,
        loaded: Boolean(loadedModels[m.file]),
      });
      return;
    }

    if (m.type === 'load-model') {
      const t0 = performance.now();
      ensureModelLoaded(m.file, m.buf);
      self.postMessage({
        type: 'ok',
        id: reqId,
        ms: Math.round(performance.now() - t0),
      });
      return;
    }

    if (m.type === 'detect-lang') {
      if (m.modelBuf) {
        ensureLidLoaded(m.modelBuf);
      }
      if (!lidHandle || !lidLangs) {
        throw new Error('TinyLID chưa sẵn sàng.');
      }
      const pcm = m.pcm;
      const numLangs = lidLangs.length;
      const audioPtr = ex.tinylid_alloc(pcm.length * 4);
      const outPtr = ex.tinylid_alloc(numLangs * 4);
      let probs = null;
      try {
        new Float32Array(MEM.buffer, audioPtr, pcm.length).set(pcm);
        const rc = ex.tinylid_predict(lidHandle, audioPtr, pcm.length, 16000, 0, outPtr);
        if (rc === 0) {
          probs = new Float32Array(MEM.buffer, outPtr, numLangs).slice();
        }
      } finally {
        ex.tinylid_dealloc(audioPtr, pcm.length * 4);
        ex.tinylid_dealloc(outPtr, numLangs * 4);
      }
      self.postMessage(
        {
          type: 'lang-result',
          id: reqId,
          langs: lidLangs,
          probs,
        },
        probs ? [probs.buffer] : [],
      );
      return;
    }

    if (m.type === 'transcribe') {
      const modelHandle = loadedModels[m.file];
      if (!modelHandle) {
        throw new Error(`Model TinyASR "${m.file}" chưa được nạp.`);
      }

      const pcm = m.pcm;
      const totalSec = pcm.length / 16000;
      const startedAt = performance.now();

      const langPair = putCString(m.lang);
      const errPtr = ex.tinyasr_alloc(512);
      mem()[errPtr] = 0;
      let fileHandle = 0;
      let createErr = null;
      try {
        fileHandle = ex.tinyasr_file_new(
          modelHandle,
          langPair[0],
          FILE_BEAM_WIDTH,
          errPtr,
          512,
        );
        createErr = readCString(errPtr);
      } finally {
        freeBytes(langPair);
        ex.tinyasr_dealloc(errPtr, 512);
      }

      if (!fileHandle) {
        throw new Error(createErr || 'Không thể khởi tạo phiên tách sub TinyASR.');
      }

      const words = [];
      let lastProgressAt = 0;

      const drain = (forceEmit) => {
        while (true) {
          const jsonPtr = ex.tinyasr_file_next(fileHandle);
          if (!jsonPtr) break;
          const rawJson = readCString(jsonPtr);
          if (rawJson) {
            const parsed = JSON.parse(rawJson);
            if (Array.isArray(parsed)) {
              for (let i = 0; i < parsed.length; i++) {
                words.push(parsed[i]);
              }
            }
          }
          const now = performance.now();
          if (forceEmit || now - lastProgressAt >= 120) {
            lastProgressAt = now;
            const posSec = ex.tinyasr_file_position(fileHandle);
            const done = totalSec > 0 ? Math.min(0.99, Math.max(0, posSec / totalSec)) : 1;
            self.postMessage({
              type: 'progress',
              id: reqId,
              done,
              wordsCount: words.length,
            });
          }
        }
      };

      try {
        for (let off = 0; off < pcm.length; off += CHUNK_SAMPLES) {
          const chunk = pcm.subarray(off, Math.min(off + CHUNK_SAMPLES, pcm.length));
          withPcm(chunk, (ptr) => ex.tinyasr_file_push(fileHandle, ptr, chunk.length));
          drain(false);
          const now = performance.now();
          if (now - lastProgressAt >= 200) {
            lastProgressAt = now;
            const feedRatio = pcm.length > 0 ? Math.min(0.98, off / pcm.length) : 0;
            const posSec = ex.tinyasr_file_position(fileHandle);
            const posRatio = totalSec > 0 ? Math.min(0.99, posSec / totalSec) : feedRatio;
            self.postMessage({
              type: 'progress',
              id: reqId,
              done: Math.max(posRatio, feedRatio * 0.9),
              wordsCount: words.length,
            });
          }
        }
        ex.tinyasr_file_finish(fileHandle);
        drain(true);
        const detectedLang = readCString(ex.tinyasr_file_lang(fileHandle)) || m.lang;
        const elapsedSec = (performance.now() - startedAt) / 1000;
        const rtf = totalSec > 0 ? elapsedSec / totalSec : 0;
        self.postMessage({
          type: 'transcribe-result',
          id: reqId,
          words,
          detectedLang,
          rtf,
          durationSec: totalSec,
        });
      } finally {
        ex.tinyasr_file_free(fileHandle);
      }
      return;
    }

    throw new Error(`Unknown TinyASR worker message: ${String(m.type)}`);
  } catch (err) {
    self.postMessage({
      type: 'error',
      id: reqId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
