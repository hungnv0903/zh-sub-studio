# Tiến độ dự án — ZH-VN Context Subtitle Studio

> Nhật ký theo dõi tiến độ triển khai theo ngày (`YYYY-MM-DD`). Cập nhật mỗi khi hoàn thành một giai đoạn hoặc lát cắt (slice).

## Tổng quan lộ trình

| Giai đoạn | Nội dung chính | Trạng thái | Ngày hoàn thành |
| :--- | :--- | :--- | :--- |
| Giai đoạn 0 | Khởi tạo Monorepo, Rules/Workflow, Agent Skills, Docker, NestJS (`apps/api`) & Next.js + shadcn/ui (`apps/web`) | 🟢 Hoàn thành | `2026-12-24` |
| Giai đoạn 1 | Lõi Backend: `srtParser`, `subtitleLinter`, `geminiTranslator`, `glossaryExtractor` + Vitest | ⚪ Chưa bắt đầu | — |
| Giai đoạn 2 | API, BullMQ Worker, SSE, MongoDB schemas & Web Editor cơ bản (MVP) | ⚪ Chưa bắt đầu | — |
| Giai đoạn 3 | Studio Video kiểu CapCut (Giai đoạn A): Timeline sóng âm, Blur Box, `ffmpeg.wasm`, OCR/ASR, Edge-TTS | ⚪ Chưa bắt đầu | — |
| Giai đoạn 4 | CapCut nâng cao (Giai đoạn B): Undo/Redo, hiệu ứng Karaoke/TTS, WebCodecs, Auth/BYOK/Fallback & Production | ⚪ Chưa bắt đầu | — |

---

## Nhật ký theo ngày

### 2026-12-24
**Mục tiêu:** Đọc hiểu tài liệu kế hoạch, hoàn tất Giai đoạn 0 và cập nhật stack sang **NestJS** + **shadcn/ui**.

#### Hoàn thành
- [x] Đọc và phân tích tài liệu kế hoạch (`docs/ke_hoach_webapp_dich_sub_trung.pdf`) và hướng dẫn setup (`docs/antigravity_setup_guide.md`).
- [x] Khởi tạo Git repository (`git init`) và cấu trúc thư mục monorepo (`apps/api`, `apps/web`, `docs`, `.agent/rules`, `.agent/workflows`, `.agents/skills`).
- [x] Sao chép 2 tài liệu gốc vào `docs/` (giữ nguyên bản gốc ở thư mục root để tránh mất dữ liệu).
- [x] Tạo và cập nhật bộ luật dự án `.agent/rules/project-rules.md` và `AGENTS.md` (NestJS, shadcn/ui, hỗ trợ bảng mã `GBK`, `GB2312`, `Big5`, `UTF-8 with BOM`).
- [x] Tạo workflow `.agent/workflows/build-slice.md` (tích hợp bước cập nhật `PROGRESS.md`).
- [x] Tạo `docker-compose.yml`, `.gitignore`, `apps/api/.env.example`, `apps/web/.env.example`, và `package.json` gốc chứa helper scripts.
- [x] **Backend (`apps/api`) — chuyển sang NestJS 11:**
  - Chuyển từ Express thuần sang **NestJS 11** (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `@nestjs/config`, `@nestjs/mongoose`, `@nestjs/bullmq`, `reflect-metadata`, `rxjs`, `class-validator`, `class-transformer`, `@nestjs/cli`).
  - Giữ nguyên `@google/genai`, `bullmq`, `ioredis`, `mongoose`, `iconv-lite`, `jschardet`, `vitest`.
  - Tạo `nest-cli.json`, `tsconfig.json` (strict + decorators), `tsconfig.build.json` (`rootDir: "./src"`, exclude `vitest.config.ts`), `src/main.ts` (CORS + `ValidationPipe`), `src/app.module.ts`, `src/health/health.controller.ts` (`GET /health`).
  - Xóa entrypoint Express cũ (`src/index.ts`).
- [x] **Frontend (`apps/web`) — tích hợp shadcn/ui:**
  - Scaffold Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS 4, ESLint), cài `zustand`, `zundo`, `wavesurfer.js`, `lucide-react`, thêm script `typecheck`.
  - Khởi tạo **shadcn/ui** (`components.json`, `src/lib/utils.ts`, cập nhật `src/app/globals.css`, preset `base-nova` / Tailwind v4).
  - Cài 9 component nền: `button`, `card`, `badge`, `input`, `select`, `tabs`, `progress`, `tooltip`, `dialog`.
  - Bọc `<TooltipProvider>` và cập nhật `lang="vi"` + metadata trong `src/app/layout.tsx`.
- [x] Kéo image & khởi động Docker containers:
  - `sub_studio_mongo` (`mongo:7`, port `27017`) — Up
  - `sub_studio_redis` (`redis:7-alpine`, port `6379`) — Up
- [x] Cài 6 Agent Skills trọng tâm vào `.agents/skills/`:
  - `gemini-api-dev` (`google-gemini/gemini-skills`)
  - `vercel-react-best-practices`, `web-design-guidelines` (`vercel-labs/agent-skills`)
  - `writing-plans`, `test-driven-development`, `systematic-debugging` (`obra/superpowers`)

#### Kết quả kiểm chứng
- `npm --prefix apps/api run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/api run build` (`nest build`) → **PASS** (0 lỗi, xuất đúng `dist/main.js`)
- Smoke-test `GET http://127.0.0.1:4099/health` trên NestJS build → **200 OK** (`{"status":"ok","service":"zh-sub-studio-api","framework":"nestjs",...}`)
- `npm --prefix apps/web run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/web run lint` → **PASS** (0 lỗi, 0 cảnh báo)
- `docker ps --filter "name=sub_studio"` → Cả `sub_studio_mongo` và `sub_studio_redis` đều **Up**

#### Lưu ý kỹ thuật cần xử lý ở giai đoạn sau
- Đã ghim đồng bộ **NestJS 11** + TypeScript `5.9.x` (do `@nestjs/schematics@12` yêu cầu `typescript >= 6.0.0`). Khi nâng cấp lên NestJS 12 sau này nên nâng đồng bộ toàn bộ ecosystem cùng TypeScript 6+.
- `apps/api`: `npm audit` báo 14 cảnh báo (9 moderate, 5 critical) — chủ yếu từ chuỗi transitive của CLI/devDependencies; sẽ rà soát chi tiết trước khi đưa lên production.
- Skill `gemini-api-dev` có mức cảnh báo **Medium** từ Snyk (1 issue, Gen: Safe, Socket: 0 alerts).
- Chưa tạo commit git đầu tiên (chờ bạn xác nhận hoặc commit sau khi xem lại).

#### Bước tiếp theo đề xuất
- **Giai đoạn 1 — Slice 1A/1B (tương thích NestJS):**
  1. `srtParser.ts` (auto-detect GBK/GB2312/Big5/UTF-8 BOM, parse/build `.srt`, lọc thẻ HTML/ASS)
  2. `subtitleLinter.ts` (dòng > 42 ký tự, CPS > 20, chồng timestamp, sót chữ Hán)
  3. `geminiTranslator.ts` (`@google/genai`, Structured Output JSON, chunk 40 + 5 ngữ cảnh, 4 preset, Glossary, retry 429/503, BYOK) — viết dạng pure service / NestJS `@Injectable()`
  4. Bộ unit test `vitest` đầy đủ.
