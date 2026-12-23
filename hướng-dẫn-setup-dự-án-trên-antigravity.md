# Hướng dẫn Thiết lập Dự án trên Antigravity (ZH-VN Video & Subtitle Studio)

Tài liệu này chứa toàn bộ cấu trúc thư mục, bộ lệnh khởi tạo, cấu hình Docker, tệp luật dự án (Rules), quy trình lệnh (Workflow) và prompt khởi động theo mô hình **Video-first** để bạn bắt đầu Vibe Code ngay trên **Antigravity**.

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
│   ├── web/                      # Next.js (App Router + Tailwind + Lite Video & CapCut Sub Editor)
│   └── api/                      # Node.js + Express + TypeScript + BullMQ + Groq Whisper + Gemini API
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

# 1. Khởi tạo Frontend (Next.js + TypeScript + Tailwind + Video/Sub Editor + ffmpeg.wasm)
npx create-next-app@latest apps/web --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"
cd apps/web
npm install zustand zundo wavesurfer.js lucide-react @ffmpeg/ffmpeg @ffmpeg/util
cd ../..

# 2. Khởi tạo Backend (Node.js + TypeScript + Gemini SDK mới + Groq SDK cho Whisper ASR + BullMQ)
cd apps/api
npm init -y
npm install express cors dotenv mongoose bullmq ioredis @google/genai groq-sdk iconv-lite jschardet multer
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
# Project Rules: ZH-VN Video & Subtitle Studio (Video-First for Content Creators)

## 1. Product Scope
- Core Workflow (Video-first): Drop MP4 video -> Client-side audio extraction -> Auto-ASR (Groq Whisper / Gemini Audio) -> Context-aware ZH-to-VN translation -> Cover original Chinese hardsub (Blur/Solid Box) & Edit like CapCut -> Export MP4 client-side.
- Target users: Content Creators (Douyin/Bilibili reup, movie review channels, Fansub teams).
- Out of scope: Language learning features (do NOT add Pinyin, flashcards, or dictionary popups) and heavy NLE features (multi-track VFX, color grading).
- Reference specification: Always consult `docs/ke_hoach_webapp_dich_sub_trung.pdf` before designing new features.

## 2. Tech Stack
- Frontend (`apps/web`): Next.js (App Router), TypeScript, Tailwind CSS, Zustand + zundo (Undo/Redo), wavesurfer.js (Regions + Timeline), HTML5 Canvas / Konva.js, `@ffmpeg/ffmpeg` (`ffmpeg.wasm`) & WebCodecs API.
- Backend (`apps/api`): Node.js, Express, TypeScript, MongoDB (Mongoose), Redis + BullMQ, SSE for progress updates.
- AI SDKs: ALWAYS use `@google/genai` (NEVER deprecated `@google/generative-ai`) for translation/Glossary, and `groq-sdk` (Whisper Large v3) for fast free-tier ASR.

## 3. Critical Engineering Constraints (NEVER VIOLATE)
1. **Local Video & Lightweight Audio Upload:** Load user video files strictly client-side via `URL.createObjectURL`. NEVER upload raw `.mp4` video files to the backend. Use `ffmpeg.wasm` in the browser to extract a lightweight compressed audio file (e.g., 16kHz mono MP3/OGG) and upload ONLY that audio to the backend for ASR.
2. **Timestamp Isolation:** NEVER include SRT timestamps (`00:01:02,000 --> ...`) in LLM translation prompts. Send only `[{ id, zh }]`, enforce JSON Schema output `[{ id, vi }]`, and merge translations back with original timestamps on the backend.
3. **Encoding Safety:** For optional `.srt` uploads, detect and decode buffers using `jschardet` + `iconv-lite` (GBK, GB2312, UTF-8 BOM) and strip stray HTML/ASS tags before translation.
4. **Free-Tier Resilience & BYOK:** Default chunk size is 40 lines + 5 preceding translated lines as read-only context. All translation jobs run asynchronously in BullMQ workers with exponential backoff on HTTP 429/503 and support user-provided API keys (BYOK).
5. **Default Blur Box & Preview-Export Parity:** Automatically initialize a draggable/resizable Blur/Solid cover box at the bottom 20% of the video frame to mask original Chinese hardsubs. Share a single normalized data schema for subtitle styling, blur box, aspect ratio (9:16, 16:9, 1:1), trim range, and logo overlay so Canvas preview matches exported MP4.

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
/build-slice Xây dựng Nhịp 1 (Luồng Video-first cốt lõi):
1. Trong apps/api: tạo endpoint nhận file audio nén (multer), gọi Groq Whisper (groq-sdk) trả về mảng phụ đề tiếng Trung kèm timestamp; xây dựng srtParser.ts (hỗ trợ GBK/UTF-8) và geminiTranslator.ts dùng @google/genai với Structured Output JSON (chunk 40 dòng + 5 dòng ngữ cảnh, preset thể loại, retry 429, hỗ trợ BYOK); kèm unit test Vitest.
2. Trong apps/web: tạo trang chủ cho phép kéo thả file video .mp4 cục bộ (URL.createObjectURL), dùng @ffmpeg/ffmpeg tách nhanh track audio 16kHz mono ngay trên trình duyệt, gửi lên API để nhận về bản dịch tiếng Việt và hiển thị xem trước trên khung video.
```