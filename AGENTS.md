# Project Rules: ZH-VN Context Subtitle Studio (For Content Creators)

## 1. Product Scope
- Target users: Content Creators (Douyin/Bilibili reup, movie review channels, Fansub teams).
- Out of scope: Language learning features (do NOT add Pinyin, flashcards, or dictionary popups).
- Reference specification: Always consult `docs/ke_hoach_webapp_dich_sub_trung.pdf` before designing new features.

## 2. Tech Stack
- Frontend (`apps/web`): Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Zustand + zundo (Undo/Redo), wavesurfer.js (Regions + Timeline), HTML5 Canvas / Konva.js, ffmpeg.wasm / WebCodecs API.
- Backend (`apps/api`): Node.js, NestJS (`@nestjs/platform-express`), TypeScript, MongoDB (Mongoose via `@nestjs/mongoose`), Redis + BullMQ (`@nestjs/bullmq`), SSE (`@Sse()` / RxJS) for progress updates.
- AI SDK: ALWAYS use `@google/genai`. NEVER import or use deprecated `@google/generative-ai`.

## 3. Critical Engineering Constraints (NEVER VIOLATE)
1. **Timestamp Isolation:** NEVER include SRT timestamps (`00:01:02,000 --> ...`) in LLM prompts. Send only `[{ id, zh }]`, enforce JSON Schema output `[{ id, vi }]`, and merge translations back with original timestamps on the backend.
2. **Encoding Safety:** Detect and decode all uploaded `.srt` / `.ass` buffers using `jschardet` + `iconv-lite` (supporting GBK, GB2312, Big5, UTF-8 with BOM) before parsing. Strip stray HTML/ASS style tags before sending text to the LLM.
3. **Free-Tier Resilience & BYOK:**
   - Default chunk size: 40 lines per request, plus 5 preceding translated lines as read-only context.
   - All translation jobs must run asynchronously via BullMQ workers with rate-limit pacing and exponential backoff on HTTP 429/503.
   - Support optional user-supplied API keys (BYOK) via request headers/settings; never hardcode or log API keys.
4. **Local Video Processing:** In the CapCut-style editor, load user video files strictly client-side via `URL.createObjectURL`. Never upload raw video files to the backend for preview or basic burn-in.
5. **Preview-Export Visual Parity:** Subtitle styling (font, size, stroke, shadow, background box, blur box position) must share a single normalized data schema so Canvas preview matches exported video (`.ass` + `ffmpeg.wasm` or Canvas + WebCodecs).

## 4. Coding, Testing & Progress Standards
- Strictly typed TypeScript across both `apps/web` and `apps/api`; avoid `any`.
- Every parser, QA linter rule (CPS, line length, overlap, untranslated Hanzi), and chunk-merging utility must have unit tests in `vitest`.
- Keep changes modular; do not modify unrelated files when implementing a task.
- Update `PROGRESS.md` grouped by date (`YYYY-MM-DD`) whenever a milestone or vertical slice is completed.
