# Project Rules: ZH-VN Video & Subtitle Studio (Video-First for Content Creators)

## 1. Product Scope
- Core Workflow (Video-first): Drop MP4 video -> Client-side audio extraction -> Auto-ASR (Groq Whisper / Gemini Audio) -> Context-aware ZH-to-VN translation -> Cover original Chinese hardsub (Blur/Solid Box) & Edit like CapCut -> Export MP4 client-side.
- Target users: Content Creators (Douyin/Bilibili reup, movie review channels, Fansub teams).
- Out of scope: Language learning features (do NOT add Pinyin, flashcards, or dictionary popups) and heavy NLE features (multi-track VFX, color grading).
- Reference specification: Always consult `docs/ke_hoach_webapp_dich_sub_trung.pdf` before designing new features.

## 2. Tech Stack
- Frontend (`apps/web`): Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Zustand + zundo (Undo/Redo), wavesurfer.js (Regions + Timeline), HTML5 Canvas / Konva.js, `@ffmpeg/ffmpeg` (`ffmpeg.wasm`) & WebCodecs API.
- Backend (`apps/api`): Node.js, NestJS 11 (`@nestjs/platform-express`), TypeScript, MongoDB (Mongoose via `@nestjs/mongoose`), Redis + BullMQ (`@nestjs/bullmq`), SSE (`@Sse()` / RxJS) for progress updates.
- AI SDKs: ALWAYS use `@google/genai` (NEVER deprecated `@google/generative-ai`) for translation/Glossary/Rewrite (and optional `gemini-transcribe-1` ASR fallback), and `groq-sdk` (Whisper) for fast free-tier ASR.

## 3. Critical Engineering Constraints (NEVER VIOLATE)
1. **Local Video & Lightweight Audio Upload:** Load user video files strictly client-side via `URL.createObjectURL`. NEVER upload raw `.mp4` video files to the backend. Use `ffmpeg.wasm` in the browser to extract a lightweight compressed audio file (e.g., 16kHz mono MP3) and upload ONLY that audio to the backend for ASR.
2. **Timestamp Isolation:** NEVER include SRT timestamps (`00:01:02,000 --> ...`) in LLM translation prompts. Send only `[{ id, zh }]`, enforce JSON Schema output `[{ id, vi }]`, and merge translations back with original timestamps on the backend.
3. **Encoding Safety:** For optional `.srt` / `.ass` uploads, detect and decode buffers using `jschardet` + `iconv-lite` (GBK, GB2312, Big5, UTF-8 with BOM) and strip stray HTML/ASS tags before translation.
4. **Free-Tier Resilience & BYOK:** Default chunk size is 40 lines + 5 preceding translated lines as read-only context. All translation jobs run asynchronously in BullMQ workers with exponential backoff on HTTP 429/503 and support user-provided API keys (BYOK) via request headers; never hardcode, log, or persist API keys in MongoDB/Redis.
5. **Default Cover Box & Preview-Export Parity:** Automatically initialize a draggable/resizable Blur/Solid cover box at the bottom 20% of the video frame to mask original Chinese hardsubs. Share a single normalized data schema for subtitle styling, cover box (blur/solid), aspect ratio (`original`, `16:9`, `9:16`, `1:1`), trim range, volume/mute, and title/logo overlay so Canvas preview matches exported MP4.

## 4. Coding, Testing & Progress Standards
- Strictly typed TypeScript across both `apps/web` and `apps/api`; avoid `any`.
- Every parser, QA linter rule (CPS, line length, overlap, untranslated Hanzi), ASR normalizer, and chunk-merging utility must have unit tests in `vitest`.
- Keep changes modular; do not modify unrelated files when implementing a task.
- Update `PROGRESS.md` grouped by date (`YYYY-MM-DD`) whenever a milestone or vertical slice is completed.
