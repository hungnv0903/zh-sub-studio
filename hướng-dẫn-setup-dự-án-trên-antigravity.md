# Hướng dẫn Thiết lập Dự án trên Antigravity (ZH-VN Subtitle Studio)

Tài liệu này chứa toàn bộ cấu trúc thư mục, bộ lệnh khởi tạo, cấu hình Docker, tệp luật dự án (Rules), quy trình lệnh (Workflow) và prompt khởi động để bạn bắt đầu Vibe Code ngay trên **Antigravity**.

---

## 1. Cấu trúc thư mục Monorepo chuẩn

```text
zh-sub-studio/
├── .agent/
│   ├── rules/
│   │   └── project-rules.md      # Luật bất di bất dịch (Bật chế độ Always On)
│   ├── workflows/
│   │   └── build-slice.md        # Lệnh /build-slice để vibe code theo từng lát cắt
│   └── skills/                   # Thư mục chứa các Skill cài từ GitHub
├── AGENTS.md                     # Bản dự phòng chuẩn chung cho các công cụ CLI/Agent khác
├── docs/
│   ├── ke_hoach_webapp_dich_sub_trung.pdf
│   └── antigravity_setup_guide.md
├── apps/
│   ├── web/                      # Next.js (App Router + Tailwind + Editor kiểu CapCut)
│   └── api/                      # Node.js + Express + TypeScript + BullMQ + Gemini API
└── docker-compose.yml            # Chạy nhanh MongoDB + Redis cục bộ
```

---

## 2. Bộ lệnh khởi tạo khung dự án & cài đặt Skill

Mở Terminal trong Antigravity và chạy lần lượt các khối lệnh sau:

### Bước 1: Tạo khung thư mục, Frontend & Backend

```bash
mkdir zh-sub-studio && cd zh-sub-studio
git init
mkdir -p .agent/rules .agent/workflows docs apps/api/src

# 1. Khởi tạo Frontend (Next.js + TypeScript + Tailwind + Thư viện Editor)
npx create-next-app@latest apps/web --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"
cd apps/web
npm install zustand zundo wavesurfer.js lucide-react
cd ../..

# 2. Khởi tạo Backend (Node.js + TypeScript + Gemini SDK mới + BullMQ)
cd apps/api
npm init -y
npm install express cors dotenv mongoose bullmq ioredis @google/genai iconv-lite jschardet multer
npm install -D typescript tsx vitest @types/node @types/express @types/cors @types/multer
npx tsc --init
cd ../..
```

### Bước 2: Cài đặt 3 bộ Skill trọng tâm

Chạy ngay tại thư mục gốc `zh-sub-studio/` (khi CLI hỏi chọn agent/thư mục đích, hãy tick chọn **Antigravity**):

```bash
npx skills add google-gemini/gemini-skills --skill gemini-api-dev
npx skills add vercel-labs/agent-skills
npx skills add obra/superpowers
```

---

## 3. Cấu hình hạ tầng cục bộ (`docker-compose.yml`)

Tạo file `docker-compose.yml` ở thư mục gốc `zh-sub-studio/` rồi chạy lệnh `docker compose up -d`:

```yaml
services:
  mongo:
    image: mongo:7
    container_name: sub_studio_mongo
    ports:
      - "27017:27017"
    volumes:
      - mongo_data:/data/db

  redis:
    image: redis:7-alpine
    container_name: sub_studio_redis
    ports:
      - "6379:6379"

volumes:
  mongo_data:
```

---

## 4. Tệp luật dự án (`.agent/rules/project-rules.md`)

Tạo file `.agent/rules/project-rules.md` (và copy sang `AGENTS.md` ở thư mục gốc). Trong cài đặt Rules của Antigravity, đặt chế độ áp dụng là **Always On**.

```markdown
# Project Rules: ZH-VN Context Subtitle Studio (For Content Creators)

## 1. Product Scope
- Target users: Content Creators (Douyin/Bilibili reup, movie review channels, Fansub teams).
- Out of scope: Language learning features (do NOT add Pinyin, flashcards, or dictionary popups).
- Reference specification: Always consult `docs/ke_hoach_webapp_dich_sub_trung.pdf` before designing new features.

## 2. Tech Stack
- Frontend (`apps/web`): Next.js (App Router), TypeScript, Tailwind CSS, Zustand + zundo (Undo/Redo), wavesurfer.js (Regions + Timeline), HTML5 Canvas / Konva.js, ffmpeg.wasm / WebCodecs API.
- Backend (`apps/api`): Node.js, Express, TypeScript, MongoDB (Mongoose), Redis + BullMQ, SSE for progress updates.
- AI SDK: ALWAYS use `@google/genai`. NEVER import or use deprecated `@google/generative-ai`.

## 3. Critical Engineering Constraints (NEVER VIOLATE)
1. **Timestamp Isolation:** NEVER include SRT timestamps (`00:01:02,000 --> ...`) in LLM prompts. Send only `[{ id, zh }]`, enforce JSON Schema output `[{ id, vi }]`, and merge translations back with original timestamps on the backend.
2. **Encoding Safety:** Detect and decode all uploaded `.srt` buffers using `jschardet` + `iconv-lite` (supporting GBK, GB2312, UTF-8 with BOM) before parsing. Strip stray HTML/ASS style tags before sending text to the LLM.
3. **Free-Tier Resilience & BYOK:**
   - Default chunk size: 40 lines per request, plus 5 preceding translated lines as read-only context.
   - All translation jobs must run asynchronously via BullMQ workers with rate-limit pacing and exponential backoff on HTTP 429/503.
   - Support optional user-supplied API keys (BYOK) via request headers/settings; never hardcode or log API keys.
4. **Local Video Processing:** In the CapCut-style editor, load user video files strictly client-side via `URL.createObjectURL`. Never upload raw video files to the backend for preview or basic burn-in.
5. **Preview-Export Visual Parity:** Subtitle styling (font, size, stroke, shadow, background box, blur box position) must share a single normalized data schema so Canvas preview matches exported video (`.ass` + `ffmpeg.wasm` or Canvas + WebCodecs).

## 4. Coding & Testing Standards
- Strictly typed TypeScript across both `apps/web` and `apps/api`; avoid `any`.
- Every parser, QA linter rule (CPS, line length, overlap, untranslated Hanzi), and chunk-merging utility must have unit tests in `vitest`.
- Keep changes modular; do not modify unrelated files when implementing a task.
```

---

## 5. Tệp Workflow triển khai (`.agent/workflows/build-slice.md`)

Tạo file `.agent/workflows/build-slice.md` để dùng lệnh `/build-slice [tên tính năng]` trong khung chat Antigravity:

```markdown
---
description: Implement one vertical slice cleanly with plan, code, and tests
---

1. Read `.agent/rules/project-rules.md` and inspect existing files in the target app (`apps/api` or `apps/web`).
2. Output a concise Implementation Plan listing:
   - Files to create or modify.
   - Data structures / API contracts.
   - Edge cases to test.
3. Wait for my confirmation before writing code.
4. Implement the feature step by step without breaking existing functionality.
5. Write and run unit tests (`vitest`) or type-check (`tsc --noEmit`) to verify zero errors.
6. Summarize what changed and suggest the exact `git commit` message.
```

---

## 6. Prompt khởi động Nhịp 1 (Copy dán vào Antigravity)

Sau khi hoàn tất các bước trên và đặt file PDF kế hoạch vào thư mục `docs/`, dán nguyên lệnh sau vào khung chat của Antigravity:

```text
/build-slice Xây dựng lõi Backend trong apps/api gồm: (1) srtParser.ts hỗ trợ auto-detect GBK/UTF-8, parse/build .srt và lọc thẻ rác; (2) subtitleLinter.ts kiểm tra lỗi dòng >42 ký tự, CPS >20, chồng timestamp và sót chữ Hán; (3) geminiTranslator.ts dùng @google/genai với Structured Output JSON, chunk 40 dòng + 5 dòng ngữ cảnh, preset thể loại, Glossary, retry 429 và hỗ trợ BYOK; (4) bộ unit test Vitest cho srtParser và subtitleLinter.
```