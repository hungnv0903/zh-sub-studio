# Tiến độ dự án — BuSub (ZH-VN Context Subtitle Studio)

> Nhật ký theo dõi tiến độ triển khai theo ngày (`YYYY-MM-DD`). Cập nhật mỗi khi hoàn thành một giai đoạn hoặc lát cắt (slice).

## Tổng quan lộ trình

| Giai đoạn | Nội dung chính | Trạng thái | Ngày hoàn thành |
| :--- | :--- | :--- | :--- |
| Giai đoạn 0 | Khởi tạo Monorepo, Rules/Workflow, Agent Skills, Docker, NestJS (`apps/api`) & Next.js + shadcn/ui (`apps/web`) | 🟢 Hoàn thành | `2026-12-24` |
| Giai đoạn 1 | Lõi Backend: `srtParser`, `subtitleLinter`, `chunkPlanner`, `geminiTranslator`, `glossaryExtractor` + Vitest | 🟢 Hoàn thành | `2026-12-24` |
| Giai đoạn 2 | API (`.ass`, Rewrite, Mongoose, BullMQ Worker, SSE) & Web Editor MVP (shadcn/ui) | 🟢 Hoàn thành | `2026-12-24` |
| Giai đoạn 3 | Studio Video kiểu CapCut (Giai đoạn A): Video cục bộ, Timeline sóng âm, Blur Box, Style Parity, 8 Preset, `ffmpeg.wasm` | 🟢 Hoàn thành | `2026-12-24` |
| Giai đoạn 4 (Slice 4A–4C) | Chuyển đổi **Video-first**: Groq Whisper ASR, tách audio trình duyệt, Cover Box mặc định 20% đáy (Blur/Solid), 4 công cụ dựng cơ bản | 🟢 Hoàn thành | `2026-12-24` |
| Giai đoạn 5 (Slice 5A–5D) | Fallback OpenRouter `:free`, hiệu ứng `Fade`/`Pop-in`/`Karaoke` + `*từ khóa*` + phím tắt, Hardsub OCR Vision, Docker production | 🟢 Hoàn thành | `2026-12-24` |
| Giai đoạn 6 (Slice 6A–6D) | Fallback ASR `gemini-transcribe-1` (`v1beta`), AI Dubbing (`msedge-tts`), WebCodecs (`mp4-muxer`), Auth & Quota | 🟢 Hoàn thành | `2026-12-24` |
| Đợt hoàn thiện **BuSub** | Đổi tên + logo **BuSub**, giao diện tối theo `design/`, bắt buộc Auth, NLE 1 màn hình, Hybrid GPU Export, Theater Preview & đồng bộ `studioConfig` | 🟢 Hoàn thành | `2026-12-25` |
| Đợt hoàn thiện **Lồng tiếng AI & Xuất bản YouTube** | Lồng tiếng AI miễn phí (Edge-TTS + Chị Google + WSOLA giữ tông + Smart-Flow + Auto-Ducking 60fps), Timeline 2 tầng kiểu CapCut, Cache MP4 đã xuất & YouTube SEO Generator | 🟢 Hoàn thành | `2026-12-25` |
| Đợt hoàn thiện **Creator Workflow (Slice 1–4)** | Tìm & Thay thế hàng loạt (`Ctrl+H`), Mẫu kênh (Brand Kit + Logo), Tạo Ảnh bìa Thumbnail 1 chạm (tab 3 modal Xuất) & Thư viện Dự án nâng cao | 🟢 Hoàn thành | `2026-12-26` |
| Đợt hoàn thiện **Production & Studio NLE Pro** | Deploy Vercel + Render, Swagger API, Ghi nhớ mật khẩu AES-GCM, Xuất video chạy ngầm, Lồng tiếng đồng nhất 1 giọng, Undo/Redo toàn Studio, Bật/tắt dòng sub, Nghe thử 1 đoạn, Đường gióng CapCut & Tab **Hiệu ứng** video | 🟢 Hoàn thành | `2026-12-27` |
| Đợt hoàn thiện **Social Downloader & Azure AI Dubbing** | Tải TikTok/Douyin không logo (Turbo 4 luồng vượt bóp CDN, chọn `Gốc`/`1080p`/`720p`, tiền tố `BuSub_`, Danh sách tải song song 1 nguồn duy nhất, chống trùng Studio), Lồng tiếng AI chạy ngầm toàn cục & **Microsoft Azure Speech Free F0** | 🟢 Hoàn thành | `2026-12-28` |
| Đợt tối ưu **Fast Hybrid GPU Export** | Chuyển xuất video Hybrid sang **Web Worker + Mediabunny** (giải mã & mã hóa WebCodecs tuần tự không seek `<video>`, ghép/trộn audio 1 lượt bỏ qua `ffmpeg.wasm`, cache lớp phụ đề + tiêu đề + blur vùng cắt `1/4`, tùy chọn `720p Nhanh` & `Tối đa 30 fps`, hiển thị tốc độ `fps` & `ETA`) cho mọi video ngắn và dài | 🟢 Hoàn thành | `2026-12-31` |
| Đợt nâng cấp **Ngắt câu AI 3 tầng & Đa ngôn ngữ (`en-US` + Auto-Caption)** | Ngắt câu & thêm dấu câu thông minh 3 tầng sau ASR (Whisper prompt đa ngôn ngữ, Smart Lookback Split theo khoảng nghỉ & trợ từ, AI Semantic Re-Segmentation + khớp ngược mốc thời gian + nút `Ngắt câu AI`), Tạo phụ đề cùng ngôn ngữ không dịch (`ZH`/`VI`/`EN`/`Auto`), Dịch + Glossary + Rewrite + SEO + 5 giọng Lồng tiếng **Anh-Mỹ (`en-US`)** | 🟢 Hoàn thành | `2027-01-01` |
| Đợt hoàn thiện **Giao diện Mobile toàn ứng dụng (CapCut-style)** | Responsive toàn diện (`< 1024px`, giữ nguyên 100% Desktop `lg:`): Auth 1 cột tối ưu mobile, Header gọn 1 dòng + Bottom Sheet Menu + Drawer Dự án trượt ngang, Studio NLE kiểu CapCut (ghim Video trên cùng, kéo thả cảm ứng `touch-none`, bật/tắt Waveform Timeline, thanh 7 tab công cụ cố định dưới đáy + `safe-area-inset-bottom`), tối ưu Dropzone, Timeline & toàn bộ Modals | 🟢 Hoàn thành | `2027-01-01` |
| Đợt tối ưu **Tốc độ tách sub 70% & Lịch sử tải bền bỉ qua F5** | Chuyển Ngắt câu AI sang `gemini-3.1-flash-lite` (`thinking_level: 'minimal'`), tắt retry ngầm 34s + Circuit Breaker (`429`/`401`/`403`/`404`) + song song 3 luồng (`1.200` chữ Hán/block, ngân sách `18s`), thanh tiến trình mượt `70% → 88%`; lưu lịch sử 25 video tải vào `localStorage` kèm `sourceUrl` tự làm mới link CDN hết hạn sau F5 | 🟢 Hoàn thành | `2027-01-01` |
| Đợt nâng cấp **Dự phòng Dịch AI & Quét bù giọng 4 lớp (Intro Gap Rescue)** | Chuỗi dự phòng `gemini-helium → gemini-3.5-flash-lite → gemini-3.1-flash-lite` cho Dịch/Glossary/Rewrite/SEO, lưu tiến độ dịch từng cụm xuống DB, hiển thị lỗi + nút Thử dịch lại; nâng giọng tách audio (`highpass/lowpass/dynaudnorm`), thu hồi `segments` bị hụt, tự động quét bù đoạn mở đầu trống (`Whisper Large v3` + `Gemini Audio`) và nút `Bù giọng` theo khoảng thời gian trong Studio | 🟢 Hoàn thành | `2027-01-01` |
| Đợt hoàn thiện **Độ chuẩn mốc ASR, Chống sót thoại (Phương án A), TinyASR cục bộ & Lọc giọng theo ngôn ngữ** | Khôi phục tách audio thô sạch cho ASR toàn video, cắt đuôi/đầu word bị giãn (`sanitizeWhisperWords`) & tường chắn im lặng `650ms`; nâng mặc định ASR lên **`whisper-large-v3` (32 tầng)** + **Smart Multi-Gap Rescue** bằng `gemini-transcribe-1`; tích hợp **TinyASR (Telegram WASM)** làm tùy chọn thứ 4 chạy 100% cục bộ trên trình duyệt (`0 quota`, cache model ~35 MB, `POST /projects/from-transcript`); gom batch Resegment chống 429; lọc dropdown giọng đọc AI theo ngôn ngữ (`vi-VN` / `en-US`) và sửa lỗi React 19 `setState` trong updater | 🟢 Hoàn thành | `2027-01-02` |
| Giai đoạn mở rộng (**S1–S2 & D4**) | Đăng trực tiếp **YouTube (Shorts/Video)** & **Facebook Fanpage Reels**, Lồng tiếng AI đa nhân vật / cao cấp (chi tiết tại `docs/ke_hoach_mo_rong.md`) | ⏳ Kế hoạch | — |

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

#### Giai đoạn 1 — Hoàn thành (Slice 1A & 1B, theo TDD)
- [x] Nâng cấp `@google/genai` từ `1.52.0` lên `^3.12.0` theo skill `gemini-api-dev` và đổi `GEMINI_MODEL` mặc định trong `apps/api/.env.example` sang `gemini-helium` (không dùng model deprecated `gemini-2.5-*`/`2.0-*`/`1.5-*`).
- [x] Đối chiếu tài liệu Structured Output chính thức (`aistudio.google.com/docs/structured-output.md`) cho API `interactions.create` + `response_format` JSON Schema + `store: false`.
- [x] **Slice 1A (`apps/api/src/subtitles/`):**
  - `subtitle.types.ts` — định nghĩa đầy đủ type strict (không `any`).
  - `srt-parser.ts` + `srt-parser.test.ts` (11 tests): detect & decode `UTF-8 BOM`, `UTF-16`, `GBK`/`GB2312`/`GB18030`, `Big5`; lọc thẻ rác HTML & ASS (`{\an8}`, `{\pos(...)}`, `<font>`, `<i>`, `\N`); parse CRLF/LF/multiline; build `.srt` giữ nguyên 100% timestamp.
  - `subtitle-linter.ts` + `subtitle-linter.test.ts` (8 tests): kiểm tra dòng > 42 ký tự, CPS > 20, chồng lấn timestamp và sót chữ Hán.
- [x] **Slice 1B (`apps/api/src/subtitles/`):**
  - `translation-presets.ts` — 4 preset thể loại (`xianxia_costume`, `modern_romance`, `douyin_entertainment`, `documentary_tech`).
  - `chunk-planner.ts` + `chunk-planner.test.ts` (4 tests): cách ly timestamp (chỉ gửi `[{id, zh}]`), chia cụm mặc định 40 dòng + 5 dòng ngữ cảnh liền trước (read-only), ghép bản dịch và phát hiện ID thiếu/trùng/rỗng.
  - `retry.ts` — exponential backoff cho lỗi HTTP `429` / `503`.
  - `gemini-translator.service.ts` + `gemini-translator.service.test.ts` (4 tests): NestJS `@Injectable()`, dùng `@google/genai` v3 `interactions.create`, JSON Schema output, inject Glossary & Ma trận xưng hô, retry riêng các ID bị sót, hỗ trợ BYOK (`apiKey`), không log API key.
  - `glossary-extractor.service.ts` + `glossary-extractor.service.test.ts` (2 tests): trích xuất tối đa 30 tên riêng/địa danh/danh xưng/thuật ngữ kèm gợi ý Hán Việt, khử trùng lặp, cách ly timestamp, hỗ trợ BYOK.
  - `subtitles.module.ts` — đăng ký vào `AppModule`.
- [x] Sửa lỗi cấu hình build NestJS (`apps/api/tsconfig.build.json`): đặt `"incremental": false` để tránh `nest build` bỏ qua emit file không đổi khi `deleteOutDir: true`.

#### Kết quả kiểm chứng Giai đoạn 1
- `npm --prefix apps/api test` → **PASS** (5/5 test files, **29/29 tests**)
- `npm --prefix apps/api run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/api run build` (`nest build`) → **PASS** (0 lỗi)
- Smoke-test DI boot `GET http://127.0.0.1:4098/health` → **200 OK** (`SubtitlesModule dependencies initialized`)

#### Giai đoạn 2 — Hoàn thành (Slice 2 & Slice 3)
- [x] **Slice 2 — Backend Pipeline (`apps/api`):**
  - `src/subtitles/ass-parser.ts` + `ass-parser.test.ts` (3 tests): parse `.ass` (`[Events]` / `Dialogue:`, giữ dấu phẩy trong thoại, auto-detect GBK/Big5/UTF-8, lọc thẻ rác) và xuất `.ass` chuẩn.
  - `src/subtitles/inline-rewrite.service.ts` + `inline-rewrite.service.test.ts` (2 tests): gợi ý 3 phương án viết lại (`shorter`, `natural`, `sino_vietnamese`) dùng `@google/genai` v3, cách ly timestamp, hỗ trợ BYOK.
  - Mongoose schemas (`src/series/schemas/series.schema.ts`, `src/projects/schemas/project.schema.ts`) — đã khai báo tường minh `type: String` cho các trường enum/union tương thích `@nestjs/mongoose`.
  - BullMQ Queue & Worker (`src/projects/translation.processor.ts`), RxJS SSE stream (`src/projects/translation.events.ts`) kèm kho giữ BYOK key tạm thời trong RAM (không lưu API key vào MongoDB hay Redis).
  - REST Controllers & DTOs (`class-validator`): `SeriesController` (`/series`), `ProjectsController` (`/projects/upload`, `/projects/batch-translate`, `/projects/:id`, `/projects/:id/cues`, `/projects/:id/glossary/extract`, `/projects/:id/translate`, `@Sse(':id/events')`, `/projects/:id/cues/:cueId/rewrite`, `/projects/:id/export?format=srt|ass`).
  - Đăng ký `MongooseModule.forRootAsync`, `BullModule.forRootAsync`, `SeriesModule`, `ProjectsModule` trong `src/app.module.ts`.
- [x] **Slice 3 — Frontend MVP Web Editor (`apps/web`, shadcn/ui + Tailwind v4):**
  - Helpers: `src/lib/types.ts`, `src/lib/subtitle-linter.ts` (QA tức thời + `Map` O(1)), `src/lib/byok-storage.ts` (`localStorage` cục bộ), `src/lib/api-client.ts` (REST + `EventSource` SSE).
  - Studio components (`src/components/studio/`): `subtitle-studio.tsx`, `subtitle-row.tsx` (`React.memo` + `content-visibility: auto`), `glossary-panel.tsx`, `upload-dialog.tsx`, `byok-dialog.tsx`, `series-dialog.tsx`, `batch-translate-dialog.tsx`, `rewrite-dialog.tsx`.
  - Hỗ trợ đầy đủ: quản lý dự án & Series/Ma trận xưng hô, Upload `.srt`/`.ass`, BYOK header, Quét & sửa Glossary, dịch đơn/Batch Queue, thanh tiến độ SSE realtime, lọc lỗi QA (`>42 ký tự`, `CPS >20`, `Chồng`, `Sót chữ Hán`), Inline AI Rewrite 3 phương án và xuất `.srt`/`.ass`.
  - Sửa sạch 4 cảnh báo React 19 ESLint (`react-hooks/set-state-in-effect`) bằng pattern `key` remount dialog và event handler.

#### Kết quả kiểm chứng Giai đoạn 2
- `npm --prefix apps/api test` → **PASS** (7/7 test files, **34/34 tests**)
- `npm --prefix apps/api run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/api run build` → **PASS** (0 lỗi)
- Live smoke-test NestJS + MongoDB + Redis: `GET /health` (**200**), `GET /series` (**200**), `GET /projects` (**200**), `POST /projects/upload` (**201**), `GET /export?format=ass` (**200**), `DELETE /projects/:id` (**200**)
- `npm --prefix apps/web run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/web run lint` → **PASS** (0 lỗi, 0 cảnh báo)
- `npm --prefix apps/web run build` (`next build`) → **PASS** (0 lỗi, `/` prerendered static)

#### Giai đoạn 3 — Hoàn thành (Studio Video kiểu CapCut — Giai đoạn A)
- [x] Cài đặt `@ffmpeg/ffmpeg` và `@ffmpeg/util` trong `apps/web` (0 vulnerabilities).
- [x] **Shared Style Schema & Preview–Export Parity (`apps/web/src/lib/`):**
  - `subtitle-style.ts`: chuẩn hóa schema `SubtitleStyle` & `BlurBoxConfig`, 8 preset 1-Click TikTok/Douyin/Review/Cổ Trang, hàm `drawSubtitleOnCanvas` (WYSIWYG Canvas 2D), `generateStyledAss` (đồng bộ màu BGR/opacity/`BorderStyle`/`\pos(x,y)` từ cùng schema), và `buildFfmpegBurnInArgs` (lọc `crop` + `boxblur` + `overlay` + `subtitles`).
  - `subtitle-time.ts`: tiện ích `msToSrtTime`, `findActiveCue`, `updateCueTiming`, `splitCueAtTime`, `mergeCueWithNext`.
  - `editor-store.ts`: Zustand + `zundo` (`temporal` limit 50) quản lý Undo/Redo cho style phụ đề & Blur Box.
- [x] **CapCut-style Studio Components (`apps/web/src/components/studio/`):**
  - `waveform-timeline.tsx`: `wavesurfer.js` v8 (`RegionsPlugin` + `TimelinePlugin`) đồng bộ 2 chiều với thẻ `<video>`, kéo thả/resize region đổi timestamp trực tiếp, zoom slider, nút `Tách dòng` & `Gộp dòng kế`.
  - `style-panel.tsx`: 8 Preset 1-Click, chỉnh cỡ chữ/màu/viền/bóng/hộp nền/độ mờ/vị trí Y, nút Undo/Redo/Reset, bật/tắt & chỉnh độ mờ Blur Box.
  - `video-burn-in-dialog.tsx`: burn-in `.mp4` 100% client-side qua `ffmpeg.wasm` (`@ffmpeg/core@0.12.6` single-thread UMD), tùy chọn nạp font tiếng Việt `.ttf` vào virtual FS (`/fonts/custom.ttf`), thanh tiến độ encoding và tải `.mp4` trực tiếp.
  - `video-studio.tsx`: phát video cục bộ qua `URL.createObjectURL` (tự động `revokeObjectURL` khi đổi/unmount, không upload video lên server), kéo thả vị trí phụ đề (snap giữa `X=0.5`), kéo & resize Blur Box trực tiếp trên video, xuất `.ass` theo style.
  - Tích hợp tab **`Studio Video (CapCut)`** vào `subtitle-studio.tsx`.
- [x] **Đồng bộ Backend cho Tách/Gộp dòng (`apps/api`):** Bổ sung `PUT /projects/:id/cues` (`ReplaceCuesDto`, `ProjectsService.replaceCues`) để lưu toàn bộ mảng cues khi số lượng dòng thay đổi do Split/Merge, và nối vào `apiClient.replaceCues`.

#### Kết quả kiểm chứng Giai đoạn 3
- `npm --prefix apps/api test` → **PASS** (7/7 test files, **34/34 tests**)
- `npm --prefix apps/api run typecheck` & `build` → **PASS** (0 lỗi)
- `npm --prefix apps/web run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/web run lint` → **PASS** (0 lỗi, 0 cảnh báo)
- `npm --prefix apps/web run build` (`next build`) → **PASS** (0 lỗi, `/` prerendered static)

#### Giai đoạn 4 — Hoàn thành (Video-first Pivot: Slice 4A, 4B, 4C)
- [x] **Slice 4A — Đồng bộ Docs/Rules & Backend ASR (`apps/api`, NestJS 11):**
  - Đồng bộ 2 tài liệu mới (`03:24 AM`) vào `docs/ke_hoach_webapp_dich_sub_trung.pdf` và `docs/antigravity_setup_guide.md`.
  - Cập nhật `.agent/rules/project-rules.md` & `AGENTS.md` (giữ **NestJS 11 + shadcn/ui**, bổ sung mô hình Video-first, `groq-sdk`, audio-only upload, Cover Box mặc định 20% đáy, shared edit/overlay schema).
  - Cài đặt `groq-sdk`, bổ sung `GROQ_WHISPER_MODEL=whisper-large-v3-turbo` vào `apps/api/.env.example`.
  - Xây dựng `src/asr/` theo TDD: `asr-normalizer.ts`, `asr.service.ts` (`toFile` + `verbose_json`, retry HTTP 429/503 exponential backoff, BYOK `x-groq-api-key`, **chặn upload video thô**), `asr.service.test.ts` (6 tests), `asr.module.ts`.
  - Mở rộng `Project.sourceFormat` hỗ trợ `'asr'`, đăng ký `AsrModule` và thêm endpoint `POST /projects/from-audio`.
- [x] **Slice 4B — Luồng Video-first trên Frontend (`apps/web`, shadcn/ui):**
  - `src/lib/audio-extractor.ts`: dùng `@ffmpeg/ffmpeg` tách audio nén nhẹ **16kHz mono 32kbps MP3** ngay trên trình duyệt (chỉ ~2–3MB, **không upload video gốc**).
  - `src/lib/byok-storage.ts`, `byok-dialog.tsx`, `src/lib/api-client.ts`: hỗ trợ song song **Gemini API Key** (`x-gemini-api-key`) và **Groq API Key** (`x-groq-api-key`) lưu cục bộ `localStorage`; bổ sung `uploadFromAudio`.
  - `video-first-dropzone.tsx`: kéo thả `.mp4` ngay ở màn hình chính → tách audio → ASR → tùy chọn tự động đẩy dịch nền BullMQ → mở thẳng tab **`Studio Video (CapCut)`** với video đã nạp sẵn.
- [x] **Slice 4C — Nâng cấp Lite Video Editor (Cover Box 20% đáy + 4 công cụ dựng cơ bản):**
  - Mở rộng schema chuẩn (`src/lib/subtitle-style.ts` & `src/lib/editor-store.ts`):
    - **Cover Box:** bật mặc định ở 20% đáy (`enabled: true, x: 0.05, y: 0.78, width: 0.9, height: 0.2`), tùy chọn **Gaussian Blur** hoặc **Hộp màu đặc (Solid Box)**.
    - **4 công cụ dựng video cơ bản:** Tỷ lệ khung hình (`original`, `9:16`, `16:9`, `1:1`), **Trim** (đặt Đầu/Cuối từ playhead), **Âm lượng gốc / Mute** (`0..200%`), **Tiêu đề cố định & Logo/Watermark** (ảnh cục bộ kéo thả trên stage).
  - Cập nhật `style-panel.tsx`, `video-studio.tsx`, `video-burn-in-dialog.tsx` và `buildFfmpegBurnInArgs` để preview WYSIWYG và xuất MP4 `ffmpeg.wasm` đồng bộ (`-ss`/`-to`, `scale`+`pad`, `boxblur`/`drawbox`, `overlay` Logo, `volume=`/`-an`, burn-in `.ass` kèm Tiêu đề).

#### Kết quả kiểm chứng Giai đoạn 4 (Slice 4A–4C)
- `npm --prefix apps/api test` → **PASS** (8/8 test files, **40/40 tests**)
- `npm --prefix apps/api run typecheck` & `build` → **PASS** (0 lỗi)
- Smoke-test NestJS + MongoDB + Redis: `AsrModule` initialized, `GET /health` (**200**), `POST /projects/from-audio` gửi nhầm `video/mp4` → **400 Bad Request** (đúng ràng buộc audio-only)
- `npm --prefix apps/web run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/web run lint` → **PASS** (0 lỗi, 0 cảnh báo)
- `npm --prefix apps/web run build` (`next build`) → **PASS** (0 lỗi, `/` prerendered static)

#### Giai đoạn 5 — Hoàn thành (Slice 5A–5D)
- [x] **Slice 5A — Multi-Provider Translation Fallback (`apps/api`):**
  - `src/subtitles/fallback-translator.service.ts` + `fallback-translator.service.test.ts` (3 tests): gọi OpenRouter `:free` (`qwen/qwen3-235b-a22b:free`, cấu hình qua `OPENROUTER_MODEL`), cách ly timestamp, tự lọc markdown code fence, retry HTTP 429/503 exponential backoff.
  - Tích hợp fallback tự động trong `TranslationProcessor` khi Gemini gặp lỗi và `OPENROUTER_API_KEY` có sẵn.
- [x] **Slice 5B — Hiệu ứng phụ đề, Highlight từ khóa & Phím tắt (`apps/web`):**
  - Mở rộng `src/lib/subtitle-style.ts` & `style-panel.tsx`: thêm hiệu ứng **`Fade`**, **`Pop-in`**, **`Karaoke`**, và nhấn mạnh từ khóa cú pháp `*từ khóa*` (đồng bộ cả Canvas 2D preview lẫn tag `.ass` `\fad`, `\t(\fscx\fscy)`, `\k`, `\c`).
  - Thêm phím tắt toàn cục trong `video-studio.tsx`: `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` (Undo/Redo style & Blur Box) và `Space` (Phát/Tạm dừng khi không focus vào ô nhập liệu).
- [x] **Slice 5C — Hardsub OCR Vision Pipeline (`apps/api` + `apps/web`):**
  - Backend: `src/ocr/` (`hardsub-ocr.service.ts`, `hardsub-ocr.service.test.ts` — 3 tests, `ocr.controller.ts` `POST /ocr/extract-frames`, `ocr.module.ts`) dùng `@google/genai` v3 Vision (`gemini-helium`) + Structured Output, khử trùng lặp khung hình liên tiếp thành `SubtitleCue[]`.
  - Frontend: `src/components/studio/hardsub-ocr-dialog.tsx` cắt ảnh JPEG nhỏ đúng vùng Cover Box trên trình duyệt (tối đa 60 khung hình, chu kỳ `1.0s`/`1.5s`/`2.0s`), **không upload video gốc**, và gọi `onReplaceCues(..., true)` để lưu trọn vẹn qua `PUT /projects/:id/cues`.
- [x] **Slice 5D — Đóng gói Docker production:** Tạo `apps/api/Dockerfile`, `apps/web/Dockerfile` (multi-stage Node 22 alpine) và `docker-compose.prod.yml`.

#### Kết quả kiểm chứng Giai đoạn 5
- `npm --prefix apps/api test` → **PASS** (10/10 test files, **46/46 tests**)
- `npm --prefix apps/api run typecheck` & `build` → **PASS** (0 lỗi)
- Smoke-test NestJS + MongoDB + Redis: `OcrModule` initialized, `GET /health` (**200**), `POST /ocr/extract-frames` rỗng → **400 Bad Request**
- `npm --prefix apps/web run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/web run lint` → **PASS** (0 lỗi, 0 cảnh báo)
- `npm --prefix apps/web run build` (`next build`) → **PASS** (0 lỗi, `/` prerendered static)

#### Giai đoạn 6 — Hoàn thành (Slice 6A–6D)
- [x] **Slice 6A — Fallback ASR `gemini-transcribe-1` (`v1beta`, `apps/api/src/asr/`):**
  - `gemini-asr-fallback.ts` + `gemini-asr-fallback.test.ts` (4 tests): cắt chuỗi theo **UTF-8 byte offsets** an toàn cho chữ Hán, gom word-level timestamps thành cue theo dấu câu / khoảng nghỉ > 700ms / độ dài > 24 ký tự.
  - Tích hợp fallback tự động trong `AsrService` khi thiếu Groq key hoặc Groq gặp lỗi và có Gemini key (`x-gemini-api-key` / `GEMINI_API_KEY`).
- [x] **Slice 6B — AI Dubbing tiếng Việt miễn phí (`msedge-tts`):**
  - Backend: `src/dubbing/` (`dubbing.service.ts`, `dubbing.service.test.ts` — 2 tests, `dubbing.controller.ts` `GET /dubbing/voices`, `POST /dubbing/synthesize`, `dubbing.module.ts`) hỗ trợ 2 giọng Việt (`vi-VN-HoaiMyNeural`, `vi-VN-NamMinhNeural`), tự lọc dấu `*highlight*` và chỉnh tốc độ `-50%..+50%`.
  - Frontend: `src/components/studio/dubbing-dialog.tsx` + nút `Lồng tiếng AI` ngay trên thanh công cụ `VideoStudio`.
- [x] **Slice 6C — Xuất video tăng tốc phần cứng bằng WebCodecs (`mp4-muxer`, `apps/web`):**
  - `src/lib/webcodecs-exporter.ts`: dùng `VideoEncoder` (`avc1.640028`) + `mp4-muxer` kết hợp cùng `drawSubtitleOnCanvas`, Cover Box (Blur/Solid), Logo và Trim range.
  - Bổ sung chọn bộ máy **`ffmpeg.wasm (Hình + Tiếng)`** / **`WebCodecs (Nhanh, H.264)`** trong `video-burn-in-dialog.tsx`.
- [x] **Slice 6D — Auth & Quota (`apps/api/src/auth/`):**
  - `schemas/user.schema.ts` (khai báo tường minh `type: String` / `type: Number`), `auth.service.ts` + `auth.service.test.ts` (2 tests — `scryptSync` + HMAC-SHA256 JWT bằng `node:crypto`, zero deps ngoài), `auth.controller.ts` (`POST /auth/register`, `POST /auth/login`, `GET /auth/me`), `auth.module.ts`.
  - Lưu ý bảo mật: BYOK users luôn không tốn quota; bổ sung `AUTH_SECRET` & `DAILY_FREE_LINE_LIMIT` trong `apps/api/.env.example`.

#### Kết quả kiểm chứng Giai đoạn 6
- `npm --prefix apps/api test` → **PASS** (13/13 test files, **54/54 tests**)
- `npm --prefix apps/api run typecheck` & `build` → **PASS** (0 lỗi)
- Smoke-test NestJS + MongoDB + Redis: `GET /health` (**200**), `GET /dubbing/voices` (**200**), `GET /auth/me` không token (**401**)
- `npm --prefix apps/web run typecheck` → **PASS** (0 lỗi)
- `npm --prefix apps/web run lint` → **PASS** (0 lỗi, 0 cảnh báo)
- `npm --prefix apps/web run build` (`next build`) → **PASS** (0 lỗi, `/` prerendered static)

#### Lưu ý nhỏ trước khi đưa lên Production
- `mp4-muxer@5.2.2` báo deprecated (đã có `Mediabunny` thay thế nếu sau này cần nâng cấp muxer kèm track audio cho WebCodecs).
- `WebCodecs` hiện xuất luồng H.264 tốc độ cao (không kèm mux audio); dùng `ffmpeg.wasm` khi cần xuất đầy đủ cả hình lẫn tiếng.
- Đã hoàn tất toàn bộ các giai đoạn trong bản kế hoạch (**Giai đoạn 0 → 6**). Sẵn sàng chạy thử thực tế và tối ưu theo phản hồi của Creator!

#### Cập nhật sau Giai đoạn 6 — Sửa lỗi thực tế & Thiết kế lại **BuSub** + Bắt buộc Đăng nhập/Đăng ký
- [x] **Sửa lỗi phát video & lưu bản dịch thực tế:**
  - Khắc phục `NotSupportedError` dưới React 19 Strict Mode trong `video-studio.tsx` bằng cách quản lý cặp `URL.createObjectURL` / `URL.revokeObjectURL` trong cùng `useEffect`.
  - Khắc phục mất trường `vi` khi spread Mongoose subdocument trong `translation.processor.ts`, `projects.service.ts` (`.lean()` + `$unset: { errorMessage: 1 }`), `gemini-translator.service.ts`, và `fallback-translator.service.ts`.
  - Cải tiến tách cue ngắn 3 lớp: `asr-normalizer.ts` + `asr-normalizer.test.ts` (5 tests: `splitLongSegment`, `normalizeWhisperWords`, `clampOverlappingCues`), bật `timestamp_granularities: ['word', 'segment']` cho Groq Whisper, siết ngưỡng `gemini-asr-fallback.ts`, prompt dịch ngắn gọn 1–2 dòng, `autoSplitLongCues()` & nút `Tách tự động`, `textarea` tự giãn dòng.
- [x] **Bắt buộc Đăng nhập / Đăng ký (`apps/api` + `apps/web`):**
  - Thêm `AuthGuard` (`Authorization: Bearer <token>` và `?token=<jwt>` cho SSE/export) và đánh dấu `AuthModule` `@Global()`.
  - Gắn `@UseGuards(AuthGuard)` lên `ProjectsController`, `SeriesController`, `OcrController`, `DubbingController`; gắn `userId` và kiểm tra quyền sở hữu trên toàn bộ thao tác `projects` (`upload`, `fromAudio`, `findAll`, `findById`, `updateMeta`, `updateCues`, `replaceCues`, `remove`, `extractGlossary`, `queueTranslation`, `batchTranslate`, `rewriteCue`, `exportSubtitle`) và `series`.
  - Sinh và cấu hình `AUTH_SECRET` cục bộ trong `apps/api/.env` (không commit).
  - Thêm `auth-storage.ts`, cập nhật `api-client.ts` (Bearer header, `?token=` cho SSE/export, tự động đăng xuất khi gặp `401`), và tạo màn hình bắt buộc `auth-screen.tsx` (`Đăng nhập` / `Đăng ký` chuẩn giao diện tối/lime **BuSub**).
- [x] **Thay đổi thương hiệu & Giao diện theo `design/`:**
  - Đổi tên toàn bộ `"ZH-VN Subtitle Studio"` → **`"BuSub"`** trong `apps/web/src/` và `apps/api/src/` (`ass-parser.ts`, `fallback-translator.service.ts`, `subtitle-style.ts`, `layout.tsx`, header).
  - Thiết kế logo SVG riêng `busub-logo.tsx` (khối vuông bo góc `#A3E635` + wordmark `BuSub` font `Space Grotesk`).
  - Áp dụng trọn bộ design tokens từ `design/home/desktop.html` & `design/studio/desktop.html` (`#111317` dark graphite, `#A3E635` lime, `#38BDF8` sky Safe Zone, `#FB7185` coral, font `Space Grotesk` / `Geist` / `Geist Mono`) trong `globals.css` & `layout.tsx`.
  - Thiết kế lại `video-first-dropzone.tsx` (3 bước pipeline pills + dropzone `#0C0E12` + form 3 cột), `waveform-timeline.tsx` (dock timeline tối + thanh công cụ `Tách dòng`, `Gộp dòng kế`, `Thêm dòng`, `Sửa chồng mốc`), `studio-nle-workspace.tsx` (bố cục 3 cột NLE + Safe Zone toggle + Inspector 4 tab `Preset` / `Che sub` / `Kiểu chữ` / `Lồng tiếng` + xuất nhanh `.SRT`/`.ASS`/`MP3`), và `subtitle-studio.tsx` (cổng Auth + Home 2 cột + header BuSub + nút `Xuất Burn-in MP4`).

#### Kết quả kiểm chứng BuSub & Auth
- `npm --prefix apps/api test` → **PASS** (14/14 test files, **59/59 tests**)
- `npm --prefix apps/api run typecheck` & `build` → **PASS** (0 lỗi)
- Smoke-test API live (`http://127.0.0.1:4000`): `GET /health` (**200**), `/projects` · `/series` · `/ocr/extract-frames` · `/dubbing/voices` không token (**401**), `POST /auth/register` (**201**), `GET /auth/me` (**200**), `GET /projects` có token (**200**), `POST /auth/login` (**201**)
- Smoke-test Web (`http://127.0.0.1:3000`): **200 OK**, chứa `BuSub`

### 2026-12-25
**Mục tiêu:** Hoàn thiện trải nghiệm biên tập NLE, xuất video Hybrid GPU tốc độ cao và xem trước thành phẩm.

#### Hoàn thành
- [x] **Sửa xuất phụ đề tiếng Việt & tăng tốc xuất video:**
  - Đóng gói font `apps/web/public/fonts/BeVietnamPro-Bold.ttf` + tự đọc tên font nội bộ (`nameId = 1`) để `libass` trong `ffmpeg.wasm` luôn vẽ đầy đủ dấu tiếng Việt.
  - Sửa 2 lỗi `mp4-muxer` (`colorSpace` null & `duration` null/undefined) bằng `addVideoChunkRaw(...)` kèm profile fallback `VideoEncoder.isConfigSupported`.
  - Triển khai chế độ mặc định **`Hybrid (GPU + Audio)`** (WebCodecs bitrate thích ứng `9 Mbps` ở 1080p / `5.5 Mbps` ở 720p + `ffmpeg.wasm -c:v copy` ghép audio gốc ~0.5–1s) và tối ưu `ffmpeg.wasm` thuần sang `-preset ultrafast -crf 20`.
  - Thiết kế lại modal **`Xuất Video MP4`** rộng thoáng hơn, kèm **xem lại thành phẩm `<video controls>`** ngay trong modal và nút **`Xuất thử 10s`**.
- [x] **Lưu trữ cục bộ & đồng bộ `studioConfig` lên MongoDB:**
  - Thêm `local-media-store.ts` (IndexedDB, giới hạn LRU tối đa 5 video gần nhất) + hiển thị dung lượng & nút **`Gỡ video cache`** trong `UserAvatarMenu`.
  - Thêm trường `studioConfig` trên `Project` (`apps/api`) và đồng bộ **toàn bộ tùy chọn bên phải** (preset, cỡ chữ, màu, Blur/Solid, trim, tỷ lệ, âm lượng, tiêu đề, logo, Undo/Redo) vào cùng nút **`Lưu` / `Đã lưu`** cạnh nút **`Xuất`**.
  - Ghi nhớ dự án đang mở (ở yên trang Home nếu F5 tại Home) và giữ nguyên cỡ chữ khi đổi Preset.
- [x] **Nâng cấp UX Studio NLE 1 màn hình:**
  - Khóa Studio trong `h-screen overflow-hidden`; thu gọn timeline sóng âm (`36px`), thanh cuộn Shadow DOM mảnh và nhãn region `10px` cắt `...` trên 1 dòng.
  - Sửa phụ đề click trực tiếp từng dòng (bỏ card sửa rời); nút **`Bỏ , . cuối`** + tự động bỏ dấu `,`/`.` cuối khi dịch mới (`chunk-planner.ts` + tests).
  - Thêm **tự động xuống dòng theo khung hình & cỡ chữ** (`wrapSubtitleLines`) đồng bộ Canvas preview và `.ASS` export.
  - Thêm **8 tay cầm kéo kích thước** (4 cạnh + 4 góc) cho hộp che Blur/Solid, **tự động focus & cuộn theo video (`Theo video`)**, **thanh kéo chia độ rộng** giữa cột Kịch bản & khung Video (`localStorage`), và nút **`Xem lớn` (Theater Preview)** sạch khung chỉnh sửa.
  - Sửa `SelectValue` hiển thị rõ nhãn tiếng Việt (`Douyin / Giải trí`), thay email trên navbar bằng `UserAvatarMenu`, đổi thông báo sang toast nổi `top-center` tự ẩn, đưa 4 ô chọn màu lên 1 hàng dạng swatch vuông.

#### Kết quả kiểm chứng
- `apps/api`: `tsc --noEmit` & `nest build` **PASS** (API live trên `:4000`).
- `apps/web`: `tsc --noEmit` & `eslint` trên các file cập nhật **PASS (0 lỗi, 0 cảnh báo)**; font `/fonts/BeVietnamPro-Bold.ttf` phục vụ `200 OK`.

- [x] **Triển khai Lồng tiếng AI hoàn chỉnh (Slice D1 → D2 → D3 — Edge-TTS miễn phí):**
  - **Slice D1 (Lõi Edge-TTS & Ghép track khớp mốc):**
    - Backend (`apps/api/src/dubbing/`): nâng chất lượng lên `24kHz 96kbps`, thêm 4 preset giọng Creator (`Hoài My — Nữ tự nhiên`, `Hoài My — Nữ review nhanh`, `Nam Minh — Nam trầm ấm`, `Nam Minh — Nam kể chuyện`), hỗ trợ `pitchHz` (`-25..+25Hz`), lọc ký tự SSML/highlight và retry 3 lần (`dubbing.service.test.ts` — **4/4 PASS**).
    - Frontend (`apps/web/src/lib/dubbing-engine.ts`, `local-media-store.ts`): tổng hợp theo batch concurrency=3 có hủy & cache theo hash từng câu (sửa 1 câu chỉ tạo lại đúng 1 câu), thuật toán **Auto-Fit ≤ 1.35×** chống chồng tiếng, ghép 1 **Master WAV Track** khớp từng ms bằng `OfflineAudioContext`, lưu cache cục bộ trong IndexedDB (`DB_VERSION = 2`, store `project-dubbing`).
    - Đồng bộ cấu hình `dubbing` (`enabled`, `voiceId`, `ratePercent`, `pitchHz`, `dubVolume`, `originalVolume`, `autoFit`, `audioMode`) vào `StudioConfigSnapshot` & nút **`Lưu`** lên MongoDB.
  - **Slice D2 (Tab Lồng tiếng, Phát đồng bộ & Track 2 Timeline):**
    - Hoàn thiện tab **`Lồng tiếng`** trực tiếp ở cột phải Studio (chọn giọng, tốc độ, cao độ, bật/tắt Auto-Fit, chế độ trộn `Tự hạ gốc` / `Trộn nhẹ` / `Tắt gốc`, âm lượng giọng AI & tiếng gốc, tạo/cập nhật/xóa track, tải `.WAV` khớp mốc).
    - Phát đồng bộ `<audio>` cùng `<video>` khi Play/Pause/Seek/Theater Mode kèm **live Auto-Ducking** xem trước; bổ sung nút tạo lại giọng AI riêng từng dòng sub; hiển thị **Track 2 (`Lồng tiếng AI`)** ngay trên `WaveformTimeline`.
  - **Slice D3 (Trộn giọng AI khi Xuất Video MP4):**
    - Nâng cấp `buildFfmpegAudioMuxArgs` & `buildFfmpegBurnInArgs` (`subtitle-style.ts`) + `video-burn-in-dialog.tsx`: hỗ trợ trộn giọng AI với 3 chế độ (`sidechaincompress` tự hạ tiếng gốc, `amix` trộn nhẹ, hoặc thay thế hoàn toàn) kèm fallback an toàn cho cả **`Hybrid (GPU + Audio)`**, **`ffmpeg.wasm`** và **`Xuất thử 10s`**.

#### Kết quả kiểm chứng Lồng tiếng AI (D1–D3)
- `npm --prefix apps/api test` → **PASS** (14/14 test files, **62/62 tests**)
- `npm --prefix apps/api run typecheck` & `build` → **PASS** (0 lỗi)
- `npm --prefix apps/web run typecheck` & `eslint` (9 files) → **PASS** (0 lỗi, 0 cảnh báo)

- [x] **Khắc phục triệt để lỗi Microsoft Edge-TTS rớt dòng hàng loạt (100% miễn phí · 0 token Gemini):**
  - Chẩn đoán nguyên nhân: gửi `concurrency = 3` × 37 câu liên tiếp làm máy chủ `speech.platform.bing.com` tạm siết IP (`no turn.end received`), khiến chỉ tạo được ~16/37 câu.
  - **Backend (`apps/api/src/dubbing/`, `main.ts`):**
    - Tuần tự hóa hàng đợi gọi Edge-TTS (`enqueueEdgeCall`, giãn cách tối thiểu `280ms`, bitrate nhẹ `24kHz 48kbps`) kèm circuit-breaker 60 giây.
    - Bổ sung preset miễn phí thứ 5 **`Chị Google — Nữ ổn định (Siêu nhanh)`** (`google_vi_female`, tự tách câu ≤180 ký tự và ghép MP3) + tự động fallback miễn phí sang Google TTS (`X-Dubbing-Provider: google-fallback`) khi Edge-TTS tạm giới hạn.
    - Mở CORS `exposedHeaders` cho `X-Dubbing-Provider` và mở rộng `dubbing.service.test.ts` lên **6/6 PASS**.
  - **Frontend (`apps/web`):**
    - Đặt `concurrency = 1` mặc định cho Edge-TTS (tránh bùng nổ WebSocket) và `3` cho `Chị Google`; nâng `MAX_AUTO_FIT_SPEED` lên `1.45×`; hỗ trợ chỉnh **Tốc độ** trực tiếp cho `Chị Google` bằng Web Audio `playbackRate` không cần gọi lại mạng; hiển thị thông báo rõ số dòng fallback.

#### Kết quả kiểm chứng bản vá ổn định Lồng tiếng AI
- `npm --prefix apps/api test` → **PASS** (14/14 test files, **64/64 tests**)
- `npm --prefix apps/api run typecheck` & `build` → **PASS** (0 lỗi)
- `npm --prefix apps/web run typecheck` & `eslint` (4 files cập nhật) → **PASS** (0 lỗi, 0 cảnh báo)
- Smoke-test live (`http://127.0.0.1:4000`): `GET /dubbing/voices` (**5 giọng**), `POST /dubbing/synthesize` với `google_vi_female` (**201**, `X-Dubbing-Provider: google`, `23040 bytes`) và `hoaimy_natural` (**201**, `X-Dubbing-Provider: google-fallback`, `23040 bytes`).

- [x] **Đồng nhất tông giọng & âm lượng toàn bộ track lồng tiếng AI:**
  - Chẩn đoán 2 nguyên nhân gây giọng câu cao câu thấp: (1) `AudioBufferSourceNode.playbackRate` tăng tốc kiểu resample khiến các câu Auto-Fit `1.35–1.45×` bị nâng tông thêm +5–6 bán cung; (2) lẫn 2 nguồn giọng Edge-TTS + Google fallback trong cùng 1 video.
  - Tạo `apps/web/src/lib/audio-time-stretch.ts`: cài đặt thuật toán **WSOLA** (`timeStretchPreservePitch`, cửa sổ Hann 30ms overlap 50% + tương quan chéo ±8ms) để tăng/giảm tốc độ mà **giữ nguyên 100% cao độ giọng**, kèm **cân bằng âm lượng RMS** (`normalizeSpeechLoudness`) giữa các câu.
  - Cập nhật `local-media-store.ts`, `dubbing-engine.ts` và `studio-nle-workspace.tsx`: lưu `provider` trên từng clip cache (`v3|` hash), **tự động đồng bộ toàn bộ track về 1 giọng duy nhất** nếu Edge-TTS phải fallback giữa chừng (tuyệt đối không trộn lẫn 2 giọng trong cùng video).
- [x] **Sửa triệt để lỗi cụt chữ cuối & thanh chỉnh tốc độ áp dụng tức thì cho mọi giọng:**
  - Bổ sung `trimSpeechSilence` trong `apps/web/src/lib/audio-time-stretch.ts` để cắt gọn 200–350ms khoảng lặng thừa đầu/cuối mỗi clip TTS nhưng giữ nguyên phụ âm cuối & dấu thanh tiếng Việt.
  - Chuyển lịch phát trong `apps/web/src/lib/dubbing-engine.ts` sang **Smart-Flow nối tiếp tự nhiên** (`actualStartMs = max(cue.startMs, prevEndMs + 45ms)`, bỏ hoàn toàn việc cắt cứng tại `nextItem.startMs`) → không còn bất kỳ câu nào bị cụt từ cuối hay nói đè.
  - Áp dụng thanh **Tốc độ** (`-30%` → `+50%`) cho **tất cả 5 giọng** qua WSOLA phía trình duyệt (tự động recompose sau 220ms trong `useEffect`, đồng bộ tức thì vị trí đang phát trên `<audio onLoadedMetadata>`, không cần tải lại mạng).
- [x] **Sửa lỗi tiếng gốc vọt to ở đầu câu khi bật Tự hạ gốc (Auto-Ducking):**
  - Chuyển xem trước Auto-Ducking trong `apps/web/src/components/studio/studio-nle-workspace.tsx` sang vòng lặp `requestAnimationFrame` 60fps có **look-ahead `320ms` trước đầu câu + hold `700ms` sau cuối câu** và chuyển âm lượng mượt (`90ms` hạ / `400ms` nâng), loại bỏ hoàn toàn độ trễ ~250ms của sự kiện `timeupdate`.
  - Đồng bộ thông số `sidechaincompress` khi xuất MP4 trong `apps/web/src/lib/subtitle-style.ts` (`threshold=0.012:attack=5:release=750:knee=4`) để bản xuất MP4 cũng hạ nền mượt, không bật to đầu câu.
- [x] **Nâng cấp Timeline 2 tầng kiểu CapCut (Sub + Voice chung 1 trục thời gian & 1 thanh cuộn):**
  - Thiết kế lại `apps/web/src/components/studio/waveform-timeline.tsx` & `apps/web/src/app/globals.css`: đặt track **Voice (Lồng tiếng AI)** ngay sát dưới track **Sub**, ẩn thanh cuộn giữa để dùng chung đúng **1 thanh cuộn ngang** ở đáy, đồng bộ 2 chiều `scrollLeft` + `zoom` (`ResizeObserver` theo `ws.getWrapper()`), căn thẳng hàng 1:1 từng đoạn `#1, #2...` với độ rộng bằng hệt đoạn Sub phía trên và kim playhead chạy xuyên suốt cả 2 tầng.
- [x] **Sửa modal Xuất Video MP4 bị tràn & không cuộn được:**
  - Khóa chiều cao `apps/web/src/components/studio/video-burn-in-dialog.tsx` trong `max-h-[90vh] flex flex-col overflow-hidden` với tiêu đề & cụm nút tải xuống (`Tải xuống`) ghim cố định trên/dưới, phần thân giữa cuộn dọc mượt (`overflow-y-auto timeline-scrollbar`).
- [x] **Yêu cầu lưu trước khi xuất & giữ nguyên bản MP4 đã xuất khi mở lại modal:**
  - Cập nhật `apps/web/src/components/studio/subtitle-studio.tsx`: khi bấm **Xuất** mà còn thay đổi chưa lưu (`dirtyCount > 0 || studioDirty`), hiện modal xác nhận **`Lưu thay đổi trước khi xuất?`** kèm nút 1 chạm **`Lưu & Tiếp tục xuất`**.
  - Nâng cấp `apps/web/src/lib/local-media-store.ts` (`DB_VERSION = 3`, store `project-exports`, giới hạn LRU 3 bản xuất gần nhất) và `apps/web/src/components/studio/video-burn-in-dialog.tsx`: tạo dấu vân tay 64-bit (`currentProjectSignature`) cho toàn bộ phụ đề, style, che sub, cắt/tỷ lệ, logo và lồng tiếng AI; đóng/mở lại modal (hoặc F5) vẫn giữ nguyên bản MP4 đã xuất kèm nhãn **`Khớp bản lưu mới nhất`**, chỉ mở xuất mới khi dự án có chỉnh sửa mới hoặc người dùng chủ động đổi chế độ/chất lượng/bản thử 10s → toàn bộ.
- [x] **Tạo sẵn Tiêu đề & Mô tả YouTube (2 tab ngay trong modal Xuất):**
  - **Backend (`apps/api`):** Tạo `apps/api/src/subtitles/youtube-metadata.service.ts` (`@google/genai` `gemini-helium`, ép JSON Schema, tách hoàn toàn timestamp, hỗ trợ BYOK & lưu vào `Project.youtubeMetadata`), endpoint `POST /projects/:id/youtube-metadata` và unit test `apps/api/src/subtitles/youtube-metadata.service.test.ts` (**2/2 PASS**).
  - **Frontend (`apps/web`):** Chia modal Xuất (`apps/web/src/components/studio/video-burn-in-dialog.tsx`) thành 2 tab **`Xuất MP4`** & **`Tiêu đề & Mô tả YouTube`** — tự nhận định dạng `YouTube Shorts` / `Video dài`, 4 phong cách viết, 4 gợi ý tiêu đề kèm bộ đếm ký tự, mô tả sửa tay & lưu lại lên server, hashtags, từ khóa tags, và nút copy 1 chạm từng mục hoặc **`Copy trọn bộ`**.

#### Kết quả kiểm chứng cuối ngày (`2026-12-25`)
- `npm --prefix apps/api test` → **PASS** (15/15 test files, **66/66 tests**)
- `npm --prefix apps/api run typecheck` & `build` → **PASS** (0 lỗi)
- `apps/web`: `tsc --noEmit` & `eslint` (toàn bộ các file cập nhật) → **PASS** (0 lỗi, 0 cảnh báo)
- Smoke-test live: API `:4000` (`GET /health` `200`, `POST /projects/:id/youtube-metadata` đã nạp route, `/dubbing/voices` & `/dubbing/synthesize` `201`), Web `:3000` (`200 OK`).

### 2026-12-26
**Mục tiêu:** Hoàn thiện 4 tính năng tăng tốc quy trình Creator (Slice 1 → 4) và lập kế hoạch mở rộng `docs/ke_hoach_mo_rong.md`.

#### Hoàn thành
- [x] **Lập kế hoạch mở rộng (`docs/ke_hoach_mo_rong.md`):** Ghi nhận lộ trình giai đoạn sau gồm Đăng trực tiếp YouTube (S1), Facebook Fanpage Reels (S2), Lồng tiếng đa nhân vật (D4) và Nhạc nền tùy chọn (BGM).
- [x] **Slice 1 — Tìm & Thay thế hàng loạt (Find & Replace):**
  - Thêm `countMatchesInCues` & `replaceInCues` trong `apps/web/src/lib/subtitle-time.ts` (thoát ký tự regex an toàn, xử lý literal `$`).
  - Bổ sung thanh **Thay thế** (`Ctrl+H`) trong `apps/web/src/components/studio/studio-nle-workspace.tsx` với đếm số khớp thời gian thực, tùy chọn phân biệt hoa/thường (`Aa`), **Thay tất cả** và nút **Hoàn tác thay thế**.
- [x] **Slice 2 — Lưu Mẫu Kênh (Channel Brand Kit / Template):**
  - Tạo `apps/web/src/lib/channel-template-store.ts` (IndexedDB `busub-channel-templates` lưu trọn bộ `StudioConfigSnapshot` kèm file **Logo kênh**), thêm `applyTemplateSnapshot` vào `apps/web/src/lib/editor-store.ts` (giữ nguyên đoạn Trim của video mới).
  - Bổ sung mục **Mẫu kênh** ngay đầu tab *Preset* ở cột phải Studio: lưu mẫu hiện tại & áp dụng 1 chạm cho video mới.
- [x] **Slice 3 — Tạo Ảnh Bìa (Thumbnail / Cover) ngay trong Modal Xuất:**
  - Tạo `apps/web/src/components/studio/thumbnail-creator-tab.tsx` và tích hợp làm tab thứ 3 (**`Ảnh bìa`**) trong `apps/web/src/components/studio/video-burn-in-dialog.tsx`.
  - Chụp khung hình cục bộ bằng thanh tua video, tự điền tiêu đề từ tab *SEO YouTube*, hỗ trợ che sub gốc, chèn Logo watermark, 3 tỷ lệ (`16:9` `1280×720`, `9:16` `1080×1920`, `1:1` `1080×1080`), 3 phong cách chữ bìa nổi bật và tải `.JPG` trực tiếp.
- [x] **Slice 4 — Nâng cấp Trang Chủ (Thư viện Dự án):**
  - Thêm `listCachedProjectFlags()` (đọc khóa IndexedDB không tốn I/O) trong `apps/web/src/lib/local-media-store.ts`.
  - Tạo `apps/web/src/components/studio/project-library-panel.tsx` và tích hợp vào `apps/web/src/components/studio/subtitle-studio.tsx`: tìm kiếm theo tên, lọc theo trạng thái (`Tất cả`/`Đã dịch`/`Chưa xong`) và Bộ phim (`Series`), **đổi tên dự án trực tiếp**, tự tạo ảnh thu nhỏ từ video cục bộ và hiển thị badge **`Lồng tiếng`**, **`MP4`**, **`SEO`**.

- [x] **Chuẩn bị hạ tầng Production cho Vercel + Render + MongoDB Atlas + Upstash Redis:**
  - Nâng cấp `apps/api/src/main.ts` (CORS hỗ trợ danh sách nhiều domain / wildcard `*.vercel.app`, giới hạn body `10mb` cho OCR frames, lắng nghe `0.0.0.0` cho Render health check) và `apps/api/src/app.module.ts` (`maxRetriesPerRequest: null`, `enableReadyCheck: false` tương thích Upstash `rediss://`).
  - Tạo Blueprint `render.yaml` triển khai 2 chạm cho `apps/api`, bổ sung `AUTH_SECRET` / `DAILY_LINE_LIMIT` vào `docker-compose.prod.yml` và viết tài liệu triển khai `docs/deploy_vercel_render.md`.
- [x] **Deploy Production thành công & nâng cấp thanh tiến trình dịch AI:**
  - Deploy Backend live trên Render (`https://busub.onrender.com`, `GET /health` `200 OK`) và Frontend live trên Vercel (`https://busub.vercel.app`, `200 OK`).
  - Nâng cấp thanh **`Đang dịch AI`** trong `apps/web/src/components/studio/subtitle-studio.tsx` & `apps/web/src/app/globals.css` thành thanh progress tương phản cao (`h-2.5` nền tối có viền, thanh chạy gradient xanh lá, hiệu ứng trượt mượt khi đang xử lý cụm đầu `0%` và hiện ngay khi bấm `Dịch AI`).
  - Thu gọn toàn bộ thanh trượt (`input[type="range"]`) trong `apps/web/src/app/globals.css` (rãnh `4px`, nút kéo `12px × 12px` đồng bộ toàn Studio).
- [x] **Sửa triệt để lỗi tiếng gốc vọt to khi giọng thuyết minh nghỉ giữa câu gốc (Union-Speech Auto-Ducking):**
  - Thêm `computeDuckedIntervals` & `isTimeInDuckedIntervals` trong `apps/web/src/lib/dubbing-engine.ts`: hợp nhất vùng thoại của **cả sub gốc (`cues`) lẫn giọng AI (`dubPlan`)**, nối liền các khoảng nghỉ ngắn `< 2s`, đảm bảo tiếng gốc không bao giờ vọt to khi giọng Việt đọc xong sớm hơn người nói gốc.
  - Thêm `buildFfmpegDuckingVolumeFilter` trong `apps/web/src/lib/subtitle-style.ts` và truyền `duckedIntervals` từ `studio-nle-workspace.tsx` → `video-burn-in-dialog.tsx` để đồng bộ **100% xem trước và xuất MP4** (thay `sidechaincompress` phản ứng muộn bằng đường bao âm lượng mượt `280ms` chính xác theo vùng thoại).
- [x] **Bộ nhận diện Favicon chuyên nghiệp cho BuSub:**
  - Tạo trọn bộ icon đồng nhất với logo **BuSub** (bo góc squircle gradient xanh lá `#A3E635` + khung phim & chữ `B.` đậm `#121F00`): `apps/web/src/app/icon.svg` (vector sắc nét), `apps/web/src/app/favicon.ico` (đa kích thước `16×16` / `32×32` / `48×48`), `apps/web/src/app/apple-icon.png` (`180×180`), kèm `viewport.themeColor: "#111317"` trong `apps/web/src/app/layout.tsx`.
- [x] **Tích hợp Swagger / OpenAPI 3 cho Backend NestJS (`apps/api`):**
  - Cài `@nestjs/swagger@^11.0.0` + `swagger-ui-express`, bật CLI plugin `@nestjs/swagger` trong `apps/api/nest-cli.json` (tự động đọc schema từ `class-validator` & TypeScript DTO).
  - Gắn Swagger UI tại `/docs` (và OpenAPI JSON tại `/docs-json`) trong `apps/api/src/main.ts` có `persistAuthorization` (Bearer JWT), cùng đầy đủ `@ApiTags`, `@ApiBearerAuth`, `@ApiOperation`, `@ApiHeader` (BYOK) và `@ApiConsumes('multipart/form-data')` trên cả 6 controller (`Health`, `Auth`, `Projects`, `Series`, `Dubbing`, `OCR`).
- [x] **Tính năng Ghi nhớ mật khẩu & phiên đăng nhập trên màn hình Đăng nhập:**
  - Nâng cấp `apps/web/src/lib/auth-storage.ts`: phân tách `localStorage` (khi bật **Ghi nhớ mật khẩu**) vs `sessionStorage` (tự đăng xuất khi đóng trình duyệt nếu bỏ tick), đồng thời mã hóa thông tin đăng nhập nhớ sẵn bằng **Web Crypto API (`AES-256-GCM`)** với khóa không xuất được (`extractable: false`) lưu trong IndexedDB `busub-auth-keystore` (không bao giờ lưu mật khẩu dạng chữ thuần).
  - Cập nhật `apps/web/src/components/studio/auth-screen.tsx` & `subtitle-studio.tsx`: thêm checkbox **`Ghi nhớ mật khẩu`**, tự động điền lại email/mật khẩu khi quay lại trang đăng nhập, nút **`Xóa mật khẩu đã nhớ`** và chuẩn hóa `name`/`autoComplete` cho trình quản lý mật khẩu trình duyệt.

#### Kết quả kiểm chứng (`2026-12-26`)
- `apps/web`: `eslint`, `tsc --noEmit`, và `next build` production → **PASS (0 lỗi, 0 cảnh báo)**.
- `apps/api`: `tsc --noEmit`, `nest build`, và `vitest` (**15/15 files · 66/66 tests**) → **PASS**.
- Production live: Web https://busub.vercel.app (`200 OK`), API https://busub.onrender.com (`GET /health` `200 OK`), Swagger cục bộ `/docs` (`200 OK`).

---

### 2026-12-27
**Mục tiêu:** Hoàn thiện trải nghiệm dựng NLE chuẩn CapCut (xuất video chạy ngầm, đồng nhất giọng đọc AI, Undo/Redo toàn Studio, bật/tắt từng dòng sub, đường gióng căn giữa và tab Hiệu ứng màu/hình video).

#### Hoàn thành
- [x] **Xuất Video chạy ngầm toàn cục (Background Export Manager + Frozen Snapshot + Tiến trình trên Home):**
  - Tạo `apps/web/src/lib/ffmpeg-mutex.ts` và bọc `apps/web/src/lib/audio-extractor.ts` để điều phối hàng đợi FIFO giữa tác vụ tách audio ASR mới và bước `ffmpeg.wasm` khi xuất video, tránh đụng bộ nhớ WASM.
  - Bổ sung `AbortSignal` & `isAbortError` vào `apps/web/src/lib/webcodecs-exporter.ts` giúp hủy xuất tức thì và giải phóng `VideoEncoder` / URL sạch sẽ.
  - Tạo trình quản lý xuất ngầm toàn cục `apps/web/src/lib/export-manager.ts` (`useExportManagerStore`, tối đa 1 tác vụ xuất MP4 tại một thời điểm, chụp đóng băng snapshot cố định `cues`/`style`/`blurBox`/`videoEdit`/`overlay`/`dubbing` + `startSignature` lúc bấm Xuất để người dùng thoải mái sửa/lưu tiếp hoặc mở dự án khác mà không làm sai lệch video đang render; hỗ trợ hủy thật `AbortController` + `ffmpeg.terminate()`).
  - Cập nhật `apps/web/src/components/studio/subtitle-studio.tsx`: gỡ hộp nổi góc dưới phải để giao diện gọn gàng, giữ cảnh báo `beforeunload` khi đang render và báo kết quả qua toast tự ẩn ở top-center.
  - Cập nhật `apps/web/src/components/studio/project-library-panel.tsx`: hiển thị thanh tiến trình xuất gọn 1 dòng (kèm nút hủy nhanh `×` & bấm mở lại modal) ngay trên thẻ dự án trong **Thư viện dự án** ở trang Home, kèm cặp icon gọn **Xem trước** (modal phát MP4 trực tiếp tại Home) và **Tải xuống** 1 chạm sau khi xuất xong.
  - Cập nhật `apps/web/src/components/studio/video-burn-in-dialog.tsx` & `studio-nle-workspace.tsx`: cho phép đóng/ẩn modal bất cứ lúc nào (**`Ẩn xuống nền`** / dấu **`×`**), tự động nạp lại bản MP4 đã xuất từ IndexedDB ngay khi chạy ngầm hoàn tất.
- [x] **Sửa lỗi lồng tiếng Hoài My / Nam Minh tự nhảy sang Chị Google & siết chặt đồng nhất 100% một giọng:**
  - Cập nhật `apps/api/src/dubbing/dubbing.service.ts` (+ unit tests trong `dubbing.service.test.ts`): tăng thử lại Edge-TTS lên tối đa 5 lượt giãn cách tăng dần (`650ms → 3200ms`), vô hiệu hóa bộ khóa 60s `edgeCooldownUntil` và tuyệt đối không tự đổi sang Google TTS khi `allowFallback: false`.
  - Cập nhật `apps/web/src/lib/dubbing-engine.ts` & `studio-nle-workspace.tsx`: luôn gửi `allowFallback: false` cho nhóm giọng Hoài My / Nam Minh, thêm lượt tự chạy bù (Pass 2) cho các câu bị Microsoft ngắt kết nối, đồng thời lọc nghiêm ngặt theo đúng tiền tố `voiceId + pitchHz + provider` (kết hợp WSOLA giữ tông + chuẩn hóa âm lượng RMS) để 1 video không bao giờ trộn 2 giọng hoặc lệch cao độ.
- [x] **Phóng to / thu ngắn Timeline bằng `Ctrl + lăn chuột` (`apps/web/src/components/studio/waveform-timeline.tsx`):**
  - Bổ sung sự kiện `wheel` (`passive: false`) toàn vùng thanh tiến trình Studio: giữ **`Ctrl + lăn chuột`** (hoặc chụm/mở 2 ngón trên touchpad) để kéo dài/thu ngắn mượt theo tỷ lệ `10–300 px/s` bám tâm ngay tại vị trí con trỏ chuột và đồng bộ 2 tầng Sub + Voice; lăn chuột thường để trượt ngang dọc timeline.
- [x] **Hoàn tác / Làm lại (`Ctrl+Z / Ctrl+Y`) hợp nhất toàn Studio & đưa xuống thanh công cụ Timeline:**
  - Tạo store lịch sử hợp nhất `apps/web/src/lib/studio-history.ts` (tối đa 60 bước, tự gom nhịp gõ chữ `600ms` & kéo thanh trượt/khung che sub `450ms`, tự làm sạch lịch sử khi chuyển dự án khác).
  - Kết nối cả `apps/web/src/lib/editor-store.ts` (Style, Preset, Mẫu kênh, Khung che sub, Trim/Tỷ lệ/Âm lượng, Logo/Tiêu đề, cấu hình Lồng tiếng) lẫn `apps/web/src/components/studio/subtitle-studio.tsx` & `studio-nle-workspace.tsx` (sửa phụ đề, Thay thế hàng loạt, xóa dấu câu, kéo mốc thời gian, Tách/Gộp/Thêm/Sửa chồng mốc, OCR) vào cùng 1 trục thời gian.
  - Chuyển 2 nút **Hoàn tác (`Ctrl+Z`)** & **Làm lại (`Ctrl+Y`)** xuống ngay đầu thanh công cụ Timeline (`waveform-timeline.tsx`) cạnh các nút **Tách, Gộp, Thêm, Sửa chồng mốc** kèm tooltip hiển thị đúng tên thao tác sắp hoàn tác/làm lại.
- [x] **Tính năng Bật / Vô hiệu hóa (Bỏ qua) từng dòng phụ đề (`disabled?: boolean`) đồng bộ toàn hệ thống:**
  - **Backend (`apps/api`):** Bổ sung trường `disabled?: boolean` (mặc định `false`, tương thích ngược 100%) vào `SubtitleCue`, Mongoose `project.schema.ts`, `project.dto.ts` & `projects.service.ts`; tự động bỏ qua dòng bị tắt khi chạy QA Linter (`subtitle-linter.ts` + unit test mới), dịch AI (`translation.processor.ts`) và xuất file `.srt` / `.ass` (tự đánh lại số thứ tự).
  - **Frontend (`apps/web`):** Thêm nút icon con mắt (`Eye` / `EyeOff`) trên từng thẻ phụ đề trong `studio-nle-workspace.tsx` (hỗ trợ `Ctrl+Z / Ctrl+Y`, làm mờ + gạch ngang + nhãn `Bỏ qua`, đồng bộ mờ trên `waveform-timeline.tsx`) và bộ lọc **`Ẩn (N)`** cạnh `QA`/`Lỗi`/`Trống`; tự động bỏ qua dòng bị tắt ở Xem trước Canvas (`findActiveCue`), xuất MP4 WebCodecs & `ffmpeg.wasm` (`generateStyledAss`), QA Linter, và tự động ghép lại track Lồng tiếng AI + Auto-Ducking trong ~0.25s không cần gọi mạng.
- [x] **Nghe thử chính xác 1 đoạn sub khi bấm icon loa (`studio-nle-workspace.tsx`):**
  - Bấm icon loa trên từng thẻ phụ đề chỉ phát đúng khoảng `startMs → endMs` (hoặc đến hết câu đọc AI nếu đang bật Lồng tiếng) rồi tự dừng chính xác ở 60fps (`requestAnimationFrame`), đồng thời đổi icon sang nút vuông dừng màu xanh lá và tự hủy giới hạn khi bấm Space hoặc tua đi nơi khác.
- [x] **Đồng bộ cuộn kịch bản song ngữ từ Timeline & đường gióng căn giữa kiểu CapCut (`studio-nle-workspace.tsx`):**
  - Click vào bất kỳ đoạn **Sub** hay **Voice** trên thanh tiến trình tự động cuộn mượt (`scrollCueCardIntoView`) đưa đúng ô phụ đề đó ra giữa cột kịch bản song ngữ (tự mở tab *Kịch bản* & bỏ lọc nếu dòng đang bị ẩn bởi bộ lọc).
  - Bổ sung hít nam châm theo tâm (`±2%`) và hiển thị **trục dọc / trục ngang nét đứt mảnh** kiểu CapCut khi kéo hoặc co giãn **Hộp che sub (Blur/Solid)**, **Chữ phụ đề** và **Logo** chạm chính giữa khung video.
- [x] **Gói 4 tính năng Chỉnh hình & Bộ lọc màu nhanh cho Creator — tách riêng tab `Hiệu ứng` (100% đồng bộ Xem trước ↔ Xuất Hybrid GPU ↔ `ffmpeg.wasm`):**
  - Mở rộng `VideoEditConfig` trong `apps/web/src/lib/subtitle-style.ts` (tương thích ngược hoàn toàn với dự án cũ, tự hưởng Undo/Redo, Lưu `studioConfig`, Mẫu kênh và kiểm tra chữ ký bản xuất MP4): **Nền mờ viền kiểu CapCut** (`backgroundMode: 'blur'` khi đổi tỷ lệ `9:16` / `1:1` / `16:9`), **Lật ngang (`flipHorizontal`) + Zoom nhẹ (`100%–125%`)**, **6 Preset bộ lọc màu + 3 thanh chỉnh Sáng / Tương phản / Bão hòa**, và **Fade-in / Fade-out mượt 0.5s đầu–cuối**.
  - Tách riêng thành tab thứ 5 **`Hiệu ứng`** ở cột phải Studio và tinh gọn 4 icon hành động (Xem trước, Tải xuống, Đổi tên, Xóa) thành 1 hàng đáy đồng đều trên từng thẻ dự án trong `project-library-panel.tsx`.
  - Đồng bộ render chính xác trên cả 3 tầng: xem trước trực tiếp 60fps (`studio-nle-workspace.tsx` + canvas nền mờ 180px), xuất **Hybrid WebCodecs** (`webcodecs-exporter.ts`) và xuất **`ffmpeg.wasm`** (`buildFfmpegBurnInArgs` + `export-manager.ts`).
- [x] **Tải video TikTok / Douyin không logo (No-Watermark) ngay ngoài Trang Home (Hướng A — thuần Node.js, tối ưu vượt bóp băng thông CDN):**
  - **Backend (`apps/api/src/downloader/`):** Tạo `DownloaderModule`, `DownloaderController` (Swagger `POST /downloader/resolve`, `POST /downloader/download`, `GET /downloader/stream`), `DownloaderService` + unit tests (`downloader.service.test.ts`). Tự tách link từ đoạn chia sẻ app Douyin/TikTok, bóc luồng MP4 không logo (TikWM HD/SD cho TikTok & SSR `_ROUTER_DATA` chuyển `playwm → play` cho Douyin), tự động dò song song 3 mức chất lượng Douyin (**`Gốc (Siêu nét)` `ratio=default` ~10 Mbps**, **`1080p Full HD` `ratio=1080p`**, **`720p Nhanh`**), khử trùng dung lượng và tự nâng mặc định lên bản nét cao thay vì 720p mobile; bảo vệ SSRF theo danh sách CDN cho phép, giới hạn `600 MB` và gỡ timeout 45s trên thân stream.
  - **Tối ưu Turbo Range đa luồng vượt bóp tốc độ ByteDance (42 MB → 50 KB/s):** Triển khai `streamTurboRangeVideo` (4 worker song song kéo mảnh `4 MB` theo HTTP `Range`, `Connection: close`, xoay vòng máy chủ CDN Douyin `line=0` / `line=1` và tự chuyển nhánh nhanh sau `12s` nếu 1 nút chậm; bộ nhớ giữ ổn định ~120 MB RSS), giúp tải trọn video Douyin `93.34 MB` xuống còn `63.68 giây` thay vì treo >10 phút ở mức <50%.
  - **Frontend (`apps/web`):** Bổ sung `resolveSocialVideo`, bộ chọn chất lượng 1 chạm kèm dung lượng thật (**`Gốc (Siêu nét)`** / **`1080p Full HD`** / **`720p Nhanh`**), đặt tên file tải về ngắn gọn có tiền tố `BuSub_` (`BuSub_<tên_rút_gọn>.mp4`), kiến trúc **1 nguồn tải duy nhất (Single Download Engine)** trong `apps/web/src/lib/download-queue-store.ts` (gộp chung cả *Tải MP4 về máy* lẫn *Đưa vào Studio* theo 2 cờ `saveToDisk` / `openStudio` — tuyệt đối không tải trùng dù bấm nút nào trước; tối đa 2 video song song + hàng chờ FIFO; giữ cache 1 file gần nhất `≤ 250 MB` để lưu/mở Studio trong `0s`; lưu bền bỉ tab + link + thẻ video + liên kết `platform:videoId → projectId` chống tạo dự án trùng bằng nút **`Mở lại Studio`** và cảnh báo `beforeunload`) trong `api-client.ts`, `video-first-dropzone.tsx` & `subtitle-studio.tsx`.
- [x] **Lồng tiếng AI chạy ngầm toàn cục & đồng bộ trạng thái ra Trang Home (`useDubbingManagerStore`):**
  - Tạo `apps/web/src/lib/dubbing-manager.ts` quản lý tác vụ tạo giọng đọc AI theo từng `projectId` độc lập với vòng đời mount/unmount của Studio (chặn chạy chồng 2 luồng cho cùng 1 dự án, giữ `AbortController` ngoài Zustand, tự ghép WAV & lưu IndexedDB khi xong dù đang ở Home hay dự án khác, bắn toast thông báo & cảnh báo `beforeunload`).
  - Nối vào `studio-nle-workspace.tsx` (rời Studio rồi quay lại vẫn giữ nguyên tiến trình `Đang tạo giọng (done/total)`, nút `Hủy` thật và tự nạp lại WAV khi hoàn tất) và `project-library-panel.tsx` (hiển thị nhãn **`Đang tạo giọng`** + thanh tiến trình gọn `done/total` kèm nút hủy `×` ngay trên thẻ dự án ngoài trang Home giống hệt *Đang dịch* và *Đang xuất MP4*).
- [x] **Tích hợp chính chủ Microsoft Azure Speech TTS (`Free F0` — 500k ký tự/tháng) cho giọng Hoài My & Nam Minh:**
  - Cập nhật `apps/api/src/dubbing/dubbing.service.ts` (+ unit tests `dubbing.service.test.ts`), `dubbing.controller.ts` (hỗ trợ cả biến môi trường `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` lẫn header BYOK `x-azure-speech-key` / `x-azure-speech-region`), `.env.example` và `render.yaml`: ưu tiên gọi REST API chính chủ Azure Speech (`southeastasia`, SSML chuẩn, tự retry `429` theo `Retry-After` / exponential backoff), tự dự phòng êm về Edge-TTS (cùng giọng Microsoft Neural) nếu chưa có key hoặc hết hạn mức tháng.
  - Cập nhật `apps/web/src/lib/local-media-store.ts`, `dubbing-engine.ts` và `studio-nle-workspace.tsx`: chấp nhận `provider: 'azure'` chung họ giọng Microsoft Neural với `'edge'` (vẫn cách ly tuyệt đối với Chị Google), nâng tốc độ gọi đồng thời lên `2` luồng song song cho Hoài My / Nam Minh.

#### Kết quả kiểm chứng (`2026-12-27` – `2026-12-28`)
- `apps/api`: `tsc --noEmit`, `nest build`, và `vitest` (**16/16 files · 75/75 tests**) → **PASS**; API cục bộ tại http://localhost:4000/health → **200 OK**, Swagger `/docs-json` đủ 3 route `/downloader/*`.
- `apps/web`: `tsc --noEmit`, `eslint` toàn bộ các file cập nhật, và **`next build` production** (`6/6` static pages, Turbopack + TypeScript strict) → **PASS (0 lỗi, 0 cảnh báo)**; web cục bộ tại http://localhost:3000 → **200 OK**.
- Benchmark thực tế video Douyin `93.34 MB` (`97,874,199 bytes`): tải trọn 100% trong `63.68 giây` (TB `1.47 MB/s`, peak `120.6 MB` RSS, `exactMatch: true`, đầu tệp MP4 `ftypisom` hợp lệ); dò 3 mức chất lượng (`Gốc 474.6 MB` / `1080p 128.6 MB` / `720p 93.3 MB`) mất `1.37 giây`.
- Kiểm chứng trực tiếp **Microsoft Azure Speech (`southeastasia`)**: Hoài My `654 ms` (`19.8 KB` MP3), Nam Minh `544 ms` (`20.3 KB` MP3), `provider: 'azure'`.
- Đã push toàn bộ lên nhánh `main` để Vercel (https://busub.vercel.app) & Render (https://busub.onrender.com) tự động deploy bản Production mới.

---

### 2026-12-31
**Mục tiêu:** Tối ưu mạnh tốc độ xuất video chế độ **Hybrid (GPU + Audio)** cho mọi video (cả clip ngắn 10–60s lẫn video dài 10+ phút), giảm RAM đỉnh và tránh bóp tốc độ khi chuyển tab.

#### Hoàn thành
- [x] **Bộ hàm tối ưu nền tảng & Vitest cho `apps/web` (`export-render-helpers.ts` + `vitest.config.ts`):**
  - Cài `vitest@^2.1.8` và thêm `npm --prefix apps/web test`.
  - Triển khai `createCueCursor` (tra cứu phụ đề `O(1)`), `computeSubtitleCacheKey` (cache lớp phụ đề theo dòng/trạng thái tĩnh của `fade`/`pop`/từ đang đọc `karaoke`), `resolveBlurScratchRect` (cắt vùng có đệm chống viền đen mép & thu nhỏ `1/4` trước khi blur), `createFpsDecimator` (giữ nguyên 1:1 video `24/25/30fps`, hạ `60fps → 30fps` không lệch tiếng), `resolveExportDimensions` (`Gốc` / `720p Nhanh`) và `chooseAudioPipelineMode`.
  - Mở rộng `drawSubtitleOnCanvas` trong `apps/web/src/lib/subtitle-style.ts` hỗ trợ `OffscreenCanvasRenderingContext2D` và tùy chọn `skipTitle`.
- [x] **Trình tổng hợp khung hình dùng chung (`canvas-frame-compositor.ts`):**
  - Cài `mediabunny@1.66.8`.
  - Pre-render tiêu đề ghim 1 lần duy nhất, chỉ vẽ lại phụ đề khi nội dung/animation đổi (giảm >95% thao tác vẽ chữ), làm mờ Cover Box trên scratch canvas `1/4` (~80× ít pixel hơn) và làm mờ nền letterbox trên scratch canvas `1/8` (~64× ít pixel hơn).
- [x] **Pipeline giải mã/mã hóa GPU tuần tự & ghép/trộn audio 1 lượt (`mediabunny-exporter.ts`):**
  - Thay hoàn toàn vòng lặp `HTMLVideoElement.currentTime` seek bằng `BlobSource` + WebCodecs `VideoSampleSink` (`prefer-hardware`, đóng `VideoSample` trong `finally`) → `OffscreenCanvas` → `CanvasSource` (`avc`, `prefer-hardware`, backpressure tự động).
  - Ghép audio gốc AAC trực tiếp (`EncodedAudioPacketSource`) hoặc trộn/ducking lồng tiếng AI WAV trực tiếp bằng `AudioSampleSource` + bộ giải mã PCM WAV thuần (tự resample chuẩn `48 kHz stereo` và kiểm tra chính xác `canEncodeAudio('aac', { sampleRate, numberOfChannels })`, đồng bộ 100% đường bao hạ tiếng `280ms` của xem trước & FFmpeg) ngay trong cùng 1 lượt xuất — bỏ hẳn bước tải/chạy `ffmpeg.wasm` (~30 MB + sao chép hàng trăm MB vào WASM RAM) ở các trường hợp phổ biến.
- [x] **Web Worker chuyên dụng giữ ấm & Fallback tự động (`hybrid-export.worker.ts`, `webcodecs-exporter.ts`, `export-manager.ts`, `local-media-store.ts`):**
  - Chạy toàn bộ xuất Hybrid trong module Web Worker riêng (giữ ấm Worker giữa các lần xuất liên tiếp cho clip ngắn, bỏ qua tải font mạng với font hệ thống, truyền `ArrayBuffer` zero-copy, không giảm tốc khi chuyển tab, hủy thật bằng `worker.terminate()`).
  - Tự động dự phòng mượt về `<video>` WebCodecs đã tối ưu (dùng chung `CanvasFrameCompositor` + `prefer-hardware` + giới hạn `encodeQueueSize <= 6`) nếu gặp codec không hỗ trợ giải mã WebCodecs; ở chế độ fallback FFmpeg lồng tiếng `replace`, bỏ ghi thừa file video gốc vào WASM MEMFS.
- [x] **Giao diện Modal Xuất nâng cấp (`video-burn-in-dialog.tsx`):**
  - Thêm tùy chọn **Độ phân giải** (`Gốc` / `720p Nhanh`) và **Khung hình** (`Tối đa 30 fps` / `Giữ nguyên gốc`) cho Hybrid, đồng bộ kiểm tra cache IndexedDB và hiển thị trực tiếp **tốc độ `fps` + thời gian còn lại (`ETA`)** khi đang xuất.

#### Kết quả kiểm chứng (`2026-12-31`)
- `npm --prefix apps/web test` → **PASS** (4/4 test files, **19/19 tests**: `export-render-helpers`, `canvas-frame-compositor`, `mediabunny-exporter`, `webcodecs-exporter`).
- `npm --prefix apps/web run typecheck` → **PASS** (0 lỗi).
- `npm --prefix apps/web run lint` → **PASS** (0 lỗi, 0 cảnh báo).
- `npm --prefix apps/web run build` (`next build`, Turbopack production) → **PASS** (compiled `3.8s`, `6/6` pages, 0 lỗi).
- Đã push toàn bộ lên nhánh `main` để Vercel (https://busub.vercel.app) & Render (https://busub.onrender.com) tự động deploy bản Production mới.

---

### 2027-01-01
**Mục tiêu:** Khắc phục triệt để lỗi ngắt câu/tách dòng phụ đề bất hợp lý sau ASR (đoạn thoại nhanh không dấu câu bị cắt cứng 16 chữ), mở rộng hỗ trợ **Auto-Caption** + **Tiếng Trung → Tiếng Anh-Mỹ (`en-US`)**, và thiết kế trọn bộ **Giao diện Mobile kiểu CapCut** cho toàn bộ ứng dụng web.

#### Hoàn thành
- [x] **Kiến trúc ngắt câu & tách dòng thông minh 3 tầng sau ASR (`apps/api/src/asr/`):**
  - **Tầng 1 (`asr.service.ts`):** Bổ sung `prompt` gợi ý dấu câu chuẩn theo ngôn ngữ nguồn (`zh` Giản thể `，。！？`, `vi`, `en`) và hỗ trợ `auto` (tự nhận diện ngôn ngữ nói) trên Groq Whisper + trả về raw `words` timestamps cho Tầng 3.
  - **Tầng 2 (`asr-normalizer.ts` & `gemini-asr-fallback.ts`):** Thay cơ chế cắt cứng 16 ký tự bằng **Smart Lookback Split** (cửa sổ mềm `16–22` chữ cho CJK và `38–48` ký tự cho Latin `vi`/`en` không cắt giữa từ), chấm điểm điểm ngắt theo dấu câu → khoảng nghỉ nhỏ `>= 100ms` → trợ từ kết câu tiếng Trung (`呢`, `吗`, `吧`, `啊`, `了`...) + đại từ mở vế mới (`我`, `你`, `他`, `那`, `这`).
  - **Tầng 3 (`subtitle-resegmenter.service.ts`):** Tạo `SubtitleResegmenterService` + `buildCharTimelineFromWords` / `buildCharTimelineFromCues` / `alignSentencesToCharTimeline` (tuân thủ nghiêm ngặt Timestamp Isolation — chỉ gửi chuỗi văn bản thuần không kèm mốc thời gian sang Gemini, khớp ngược từng ký tự về đúng `startMs`/`endMs` gốc với cơ chế chống lệch/hallucination fallback an toàn về Tầng 2).
  - Chạy tự động ngay sau ASR trong `ProjectsService.createFromAudio` và bổ sung endpoint `POST /projects/:id/resegment` cùng nút **`Ngắt câu AI`** (hỗ trợ `Ctrl+Z/Ctrl+Y`) ngay trong thanh công cụ Studio (`studio-nle-workspace.tsx`).
- [x] **Tạo phụ đề gốc không dịch (Auto-Caption) & Dịch Trung → Anh-Mỹ (`en-US`):**
  - Mở rộng schema & DTO (`project.schema.ts`, `project.dto.ts`, `subtitle.types.ts`) với `sourceLanguage` (`'zh' | 'vi' | 'en' | 'auto'`, mặc định `'zh'`) và `targetLanguage` (`'vi' | 'en-US' | 'none'`, mặc định `'vi'`), tương thích ngược 100% dự án cũ; chế độ `'none'` tự điền phụ đề gốc hoàn chỉnh & tắt cảnh báo `UNTRANSLATED_HANZI` trên cả API & Web linter (`allowHanzi`).
  - Nâng cấp trọn bộ AI Backend (`translation-presets.ts`, `gemini-translator.service.ts`, `fallback-translator.service.ts`, `glossary-extractor.service.ts`, `inline-rewrite.service.ts`, `youtube-metadata.service.ts`, `translation.processor.ts`) hỗ trợ văn phong **American English (`en-US`)** tự nhiên theo từng thể loại.
  - Mở rộng `DubbingService` (`dubbing.service.ts` + `subtitle-style.ts` + `dubbing-engine.ts`) thêm **5 giọng Anh-Mỹ miễn phí** (`en_us_jenny`, `en_us_aria`, `en_us_guy`, `en_us_davis`, `google_en_female`) với SSML `xml:lang='en-US'` chuẩn cho Azure Speech Free F0 / Edge-TTS và Google TTS `tl=en`.
  - Cập nhật giao diện `video-first-dropzone.tsx`, `upload-dialog.tsx`, `subtitle-studio.tsx`, `studio-nle-workspace.tsx` (chọn cặp ngôn ngữ nguồn/đích, nút đổi ngôn ngữ đích nhanh trong Studio, nút `Ngắt câu AI`, sắp xếp ưu tiên giọng Mỹ + gợi ý 1 chạm cho dự án `en-US`) và badge ngôn ngữ (`ZH→EN`, `SUB VI`, `AUTO-SUB`) trên `project-library-panel.tsx`.
- [x] **Giao diện Mobile toàn ứng dụng theo phong cách CapCut (`apps/web`, giữ nguyên 100% Desktop `lg:` ≥ 1024px):**
  - **Nền tảng Viewport, Cảm ứng & Modal (`layout.tsx`, `globals.css`, `dialog.tsx`, `busub-logo.tsx`, `auth-screen.tsx`):** Bổ sung `viewportFit: 'cover'`, tiện ích `.no-scrollbar` & `.pb-safe` (`env(safe-area-inset-bottom)`), tăng kích thước nút kéo `input[type="range"]` cho màn hình cảm ứng (`@media (pointer: coarse)`), giới hạn khung modal `max-w-[calc(100vw-1rem)] max-h-[92dvh] overflow-y-auto` và chuyển màn hình Đăng nhập/Đăng ký sang bố cục 1 cột gọn trên di động.
  - **Header di động, Bottom Sheet Menu & Drawer Thư viện dự án (`subtitle-studio.tsx`, `project-library-panel.tsx`):** Dùng `100dvh` tránh lỗi thanh địa chỉ trình duyệt mobile; thêm Header mobile 1 hàng gọn (nút quay lại, nút mở Drawer `Dự án (N)` có chấm trạng thái chạy ngầm, nút `Lưu`/`Xuất` và `Menu` dạng Bottom Sheet chứa Bộ phim, Dịch hàng loạt, BYOK, Tải `.srt/.ass`, Đăng xuất).
  - **Studio NLE kiểu CapCut trên di động (`studio-nle-workspace.tsx`):** Ghim khung xem trước video ở trên (`42dvh` mặc định, kèm thanh kéo ngang chỉnh tự do `26–62dvh` và chạm đúp đặt lại), thêm `touch-none` + mở rộng điểm chạm cho khung che sub Blur/Solid, 8 tay nắm co giãn, Logo và nút kéo vị trí sub (`opacity-75 lg:opacity-0`); thanh 7 tab cố định dưới đáy (`Sub`, `Từ điển`, `Preset`, `Che sub`, `Chữ`, `Hiệu ứng`, `Giọng`) đồng bộ trạng thái 2 chiều với Desktop và nút 1 chạm bật/tắt Waveform Timeline.
  - **Tinh chỉnh Timeline, Dropzone & Hộp thoại Xuất (`waveform-timeline.tsx`, `video-first-dropzone.tsx`, `video-burn-in-dialog.tsx`):** Thanh công cụ timeline trượt ngang gọn không vỡ hàng, Dropzone & Social Downloader co giãn sạch ở bề rộng `360px–390px`, modal Xuất MP4 / SEO YouTube / Ảnh bìa dùng `max-h-[92dvh]` và tự xuống hàng mượt cho các nhóm nút chọn chất lượng/độ phân giải/khung hình.
- [x] **Tối ưu mạnh tốc độ tách sub (giải quyết nút thắt đứng lâu ở mốc 70%):**
  - Chuyển model mặc định của `SubtitleResegmenterService` (`apps/api/src/asr/subtitle-resegmenter.service.ts`, `.env.example`) sang **`gemini-3.1-flash-lite`** (`GEMINI_RESEGMENT_MODEL`) với `generation_config: { thinking_level: 'minimal' }`, vừa nhanh hơn (`~1,7s` khớp `776/776` chữ Hán) vừa giữ nguyên 100% hạn mức 20 req/ngày của `gemini-helium` cho khâu dịch.
  - Mở rộng `GenAiInteractionsClient` (`gemini-translator.service.ts`) hỗ trợ truyền `{ retries: { strategy: 'none' }, timeout_ms }` để tắt vòng lặp retry ngầm ~34s của SDK `@google/genai`, bổ sung **Circuit Breaker** ngắt tức thì về Tầng 2 (`~266 ms` thay vì 1–5+ phút) khi gặp `429`/`401`/`403`/`404`.
  - Tăng kích thước block từ `480` → `1.200` chữ Hán (`2.600` ký tự Latin), tăng ngưỡng tách khoảng lặng lên `3,5s`, chạy song song `concurrency = 3` bảo toàn thứ tự thời gian, áp ngân sách tối đa `18s` (`10s/block`) và ghi log đo thời gian `ASR + Resegment` trong `projects.service.ts`.
  - Cập nhật thanh tiến trình `70% → 88%` hiển thị rõ từng giai đoạn (*Groq Whisper ASR* → *Ngắt câu AI* → *Hoàn thiện mốc thời gian*) trong `subtitle-studio.tsx`.
- [x] **Lưu bền bỉ lịch sử Danh sách tải TikTok/Douyin qua F5 (Mức 1 — 0 ảnh hưởng hiệu suất):**
  - Cập nhật `apps/web/src/lib/download-queue-store.ts` (+ 3 unit tests trong `download-queue-store.test.ts`): lưu metadata tối đa **25 mục** vào `localStorage` (`busub:social-download-tasks:v1`) chỉ tại các điểm đổi trạng thái (không ghi theo `onProgress`), `hydrateFromStorage()` an toàn sau mount tránh lệch SSR, tự chuyển tác vụ đang tải dở khi F5 thành trạng thái gián đoạn để bấm **Thử lại**.
  - Lưu kèm link gốc `sourceUrl` + `qualityId` để tự gọi `resolveSocialVideo(sourceUrl)` làm mới URL CDN khi hết hạn chữ ký (`403`) lúc tải lại hoặc đưa vào Studio từ danh sách lịch sử trên `video-first-dropzone.tsx`.
- [x] **Sửa lỗi dịch video dài (`ZH → en-US` / `ZH → VI`) khi hết quota ngày `gemini-helium` & hiển thị chi tiết lỗi:**
  - Tách riêng lỗi hết hạn mức ngày (`isDailyQuotaExceededError` trong `apps/api/src/subtitles/retry.ts`) để ngắt ngay không chờ retry vô ích và triển khai chuỗi tự động dự phòng **`gemini-helium → gemini-3.5-flash-lite → gemini-3.1-flash-lite`** (`callGeminiWithModelFallback` trong `gemini-translator.service.ts`) dùng chung cho cả **Dịch sub**, **Quét từ điển** (`glossary-extractor.service.ts`), **Viết lại AI** (`inline-rewrite.service.ts`) và **SEO YouTube** (`youtube-metadata.service.ts`).
  - Sửa `buildTranslationOutputSchema` theo đúng ngôn ngữ đích `en-US` (bỏ mô tả tiếng Việt cũ), gia cố `parseTranslatedArray` lọc khung markdown & ép kiểu `id` chuỗi số.
  - Lưu từng cụm đã dịch xuống MongoDB ngay sau mỗi cụm `40` dòng & nâng `lockDuration: 120_000` trong `translation.processor.ts` (video dài 13+ phút không bị mất tiến độ nếu gặp lỗi mạng).
  - Hiển thị banner chi tiết `errorMessage` + nút **Thử dịch lại** 1 chạm trong Studio (`subtitle-studio.tsx`) và dòng báo lỗi + tooltip trên thẻ dự án (`project-library-panel.tsx`).
- [x] **Xử lý sót sub đoạn mở đầu có nhạc nền & Quét bù giọng theo đoạn (4 lớp):**
  - **Lớp 1 (`audio-extractor.ts` + `audio-extractor.test.ts`):** Bổ sung chuỗi lọc giọng nói `highpass=f=80,lowpass=f=7600,dynaudnorm=f=150:g=15` khi tách MP3 (có fallback tự động về lệnh gốc) và hàm `extractCompressedAudioRange` cắt đoạn cực nhanh kèm **Vocal Boost** (`highpass=f=140,lowpass=f=4800,dynaudnorm=f=100:g=11`).
  - **Lớp 2 (`asr-normalizer.ts` + `asr.service.ts` + unit tests):** Thêm `reconcileWordsAndSegments` thu hồi tự động đoạn đầu/cuối nếu `words` bị hụt so với `segments`, `mergeRangeCues` gộp/thay thế không chồng mốc, và mở rộng chế độ `accurate` (**`whisper-large-v3`** 32 lớp + fallback **`gemini-transcribe-1`** khi trả rỗng) và `gemini`.
  - **Lớp 3 (`POST /projects/:id/asr-range`, `subtitle-studio.tsx`):** Tự động phát hiện đoạn đầu trống (`firstCue.startMs >= 4.000ms`), cắt nhanh `[0s → đầu câu 1]` (tối đa `90s`) trên trình duyệt và quét bù bằng `Whisper Large v3` + `Vocal Boost` trước khi đẩy đi dịch.
  - **Lớp 4 (`range-asr-dialog.tsx`, `studio-nle-workspace.tsx`):** Bổ sung nút **`Bù giọng`** cạnh nút `OCR` cho phép quét bù thủ công bất kỳ khoảng thời gian nào (tự gợi ý `00:00 → câu đầu tiên`), chọn `Whisper Large v3` hoặc `Gemini Audio`, bật/tắt `Lọc nhạc nền mạnh`, chế độ `Gộp thêm`/`Thay đoạn này` và hỗ trợ `Ctrl+Z`.

#### Kết quả kiểm chứng (`2027-01-01`)
- `apps/api`: `vitest` (**17/17 files · 97/97 tests**), `tsc --noEmit` & `nest build` → **PASS (0 lỗi)**.
- `apps/web`: `vitest` (**6/6 files · 25/25 tests**), `tsc --noEmit`, `eslint` & `next build` production (Turbopack) → **PASS (0 lỗi, 0 cảnh báo)**.

---

### 2027-01-02
**Mục tiêu:** Sửa dứt điểm lỗi sub hiển thị sớm/kéo dài qua khoảng lặng, giải quyết triệt để tình trạng sót câu thoại giữa video có nhạc nền (Phương án A: `Whisper Large v3` + Tự quét bù `Gemini Audio`), lọc danh sách giọng đọc AI theo ngôn ngữ dự án và sửa cảnh báo React 19 `setState-in-render`.

#### Hoàn thành
- [x] **Khôi phục độ chuẩn mốc thời gian ASR (`audio-extractor.ts`, `asr-normalizer.ts`, `subtitle-resegmenter.service.ts`):**
  - Trả mặc định tách audio toàn video (`extractCompressedAudio`) về luồng thô sạch `-vn -ac 1 -ar 16000 -b:a 32k` (bỏ `dynaudnorm` mặc định từng làm tăng ồn nền), chỉ áp dụng `VOCAL_BOOST_FILTER` với mức khuếch đại giới hạn `m=2.5` khi người dùng bật lọc nhạc nền mạnh trong `Bù giọng`.
  - Bổ sung `sanitizeWhisperWords` cắt gọn các từ bị Whisper kéo giãn vào khoảng im lặng đầu/cuối, `expandMultiSentenceWords` tự tách các cụm nhiều câu theo dấu kết câu nội bộ (`。！？!?`) để tách chuẩn từng lượt thoại nhân vật trên cả 4 chế độ ASR, bật **Speaker Diarization (`diarization_mode: 'speaker'`, `spk:0`/`spk:1`)** trên `gemini-transcribe-1` (≤ 15 phút) và đặt tường chắn cứng (`650ms` + đổi người nói `speaker`) trong `normalizeWhisperWords` & `SubtitleResegmenterService`.
- [x] **Triển khai Phương án A — Chống sót câu thoại toàn video (Home ASR Selector + Smart Multi-Gap Energy Rescue):**
  - **Backend (`asr.service.ts`, `asr-normalizer.ts`, `gemini-asr-fallback.ts`, `project.dto.ts`, `projects.controller.ts`, `projects.service.ts`):**
    - Hỗ trợ tham số `asrEngine` (`'accurate' | 'gemini' | 'fast'`) tại `POST /projects/from-audio` với mặc định **`accurate` (`whisper-large-v3` 32 tầng)**; khi chọn `'gemini'` (`gemini-transcribe-1`) tự động truyền kèm mảng `words` chuẩn xác và dự phòng mượt về `whisper-large-v3` nếu chạm hạn mức.
    - Nâng cấp `reconcileWordsAndSegments` luôn bảo toàn trọn vẹn mảng `words` (gộp cả các đoạn thu hồi từ `segments`) để không bị rơi về nhánh cũ; bổ sung gom batch JSON theo `id` cho cả nhánh cue-level trong `SubtitleResegmenterService` (giảm từ `25` request xuống `1–2` request, chấm dứt lỗi 429 giới hạn 15 RPM Free Tier và đảm bảo không rơi mất bất kỳ cue nào).
  - **Frontend (`audio-gap-detector.ts` + `audio-gap-detector.test.ts`, `audio-extractor.ts`, `video-first-dropzone.tsx`, `subtitle-studio.tsx`, `api-client.ts`, `types.ts`):**
    - Bổ sung bộ chọn **Bộ nhận diện giọng nói (ASR)** ngay tại trang Home với 3 chế độ: *Chính xác cao (`Whisper v3 + Bù Gemini` — mặc định)*, *Xuyên nhạc nền (`Gemini Audio`)* và *Siêu nhanh (`Whisper Turbo`)*.
    - Xây dựng **Smart Multi-Gap Energy Rescue** (`detectSpeechGapsFromAudioFile`, `selectPrioritySpeechGaps`): giải mã nhanh chính file MP3 đã tách (< 200ms qua Web Audio API, 100% client-side), lọc pre-emphasis dải tần giọng nói để phát hiện **mọi khoảng trống ≥ 4s (đầu, giữa, cuối video)** thực sự có tiếng nhân vật (bỏ qua đoạn im lặng thật), ưu tiên tối đa 5 đoạn nặng nhất (tách lát ≤ 45s) và cắt hàng loạt trong **1 phiên `ffmpeg.wasm` duy nhất** (`extractAudioSlicesFromAudio`) rồi gửi `gemini-transcribe-1` quét bù và gộp mượt vào dự án.
- [x] **Tích hợp TinyASR (Telegram) làm tùy chọn ASR thứ 4 — 100% cục bộ trên trình duyệt (0 Quota, Apache 2.0):**
  - Đóng gói 2 file nhân WASM đơn luồng SIMD128 chính thức (`tinyasr-relaxed.wasm` ~860 KB + `tinyasr.wasm` ~865 KB, không cần `SharedArrayBuffer` / COOP-COEP) kèm `worker.js` tại `apps/web/public/tinyasr/`.
  - Xây dựng bộ tiện ích & quản lý model (`tinyasr-utils.ts` + `tinyasr-utils.test.ts`, `tinyasr-models.ts`, `tinyasr-pcm.ts`, `tinyasr-client.ts`): tự động tải model lượng tử INT4 từ Hugging Face CDN (`zh.tzf.gz`, `vi.tzf.gz`, `en-ru-uk.tzf.gz`, `silero_vad.onnx.gz`, `tinylid.bin.gz`), giải nén gzip trình duyệt và lưu cache bền bỉ trong **Cache Storage API** (`busub-tinyasr-models-v10`); giải mã trực tiếp 16 kHz mono PCM (fallback `ffmpeg.wasm` cho file > 150 MB), hỗ trợ `Auto` nhận diện ngôn ngữ bằng `TinyLID` và tách sub với `beam = 4` trong Web Worker.
  - Bổ sung endpoint JSON `POST /projects/from-transcript` (`project.dto.ts`, `projects.controller.ts`, `projects.service.ts`, `normalizeClientTranscriptWords` + `mergeTinyFragments` trong `asr-normalizer.ts`): nhận trực tiếp mảng word timestamps từ trình duyệt (0 byte upload audio, không cần Groq/Gemini key), nâng ngưỡng `pauseSplitMs = 700ms` và tự động gom mảnh vụn 1–3 chữ / vế lửng vào đúng câu hoàn chỉnh; đặt **Cục bộ / Miễn phí (TinyASR Telegram)** làm chế độ nhận diện mặc định tại `video-first-dropzone.tsx` + `subtitle-studio.tsx`.
- [x] **Chốt chặn chống trượt ID & Nâng cấp Prompt dịch trọn ý, tự sửa đồng âm ASR (`chunk-planner.ts`, `gemini-translator.service.ts`, `translation.processor.ts`, `subtitle.types.ts`):**
  - Bổ sung `isSuspectedIdShift` phát hiện ngay khi model dự phòng (như `gemini-3.5-flash-lite`) tự gộp dòng làm trượt ID (hụt đuôi liên tiếp ≥ 2 dòng hoặc thiếu ≥ 15% dòng), tự động **từ chối nguyên cụm bị lệch** và chia nhỏ thành các cụm 10/5 dòng để dịch lại khớp 1-đối-1 tuyệt đối kèm quy tắc khóa ID nghiêm ngặt trong prompt cả Tiếng Việt và Tiếng Anh-Mỹ (`en-US`).
  - Bổ sung luật **Bảo toàn 100% ý nghĩa & tên riêng (cấm cắt xén)** kết hợp ngắt 2 dòng `\n` cân đối khi vượt 42 ký tự; truyền kèm **Tiêu đề video (`videoTitle`)** + chỉ dẫn **tự sửa lỗi đồng âm ASR theo ngữ cảnh** và đặt `generation_config: { thinking_level: 'low' }` + timeout `60s` để `gemini-helium` phản hồi nhanh không bị timeout rơi về model Lite.
- [x] **Sửa triệt để lỗi HTTP 500 (`Internal server error`) khi bấm Lưu trên Production (`project.schema.ts`, `subtitle-linter.ts`, `projects.service.ts`, `subtitle-studio.tsx`):**
  - Đổi `SubtitleCueDoc.zh` từ `@Prop({ required: true, default: '' })` sang `@Prop({ type: String, default: '' })` để Mongoose không còn từ chối chuỗi rỗng `""` (xảy ra khi người dùng bấm `+ Thêm` phụ đề thủ công rồi bấm Lưu `PUT /projects/:id/cues`).
  - Bảo vệ `lintSubtitles` (`typeof cue.vi !== 'string'`) tránh `TypeError` khi dữ liệu cũ có `vi: null`, lọc sạch payload `replaceCues` ở Frontend (loại bỏ trường dư như `_id`/`null`), kiểm tra `Types.ObjectId.isValid` và bọc lỗi Mongoose `ValidationError`/`CastError` thành `400 BadRequestException` có log chi tiết.
- [x] **Lọc giọng đọc AI theo ngôn ngữ dự án & sửa lỗi React 19 `setState-in-render`:**
  - Bổ sung `resolveDubbingLocaleForProject` & `getVoicesForProject` (`subtitle-style.ts` + `subtitle-style.test.ts`, `studio-nle-workspace.tsx`): dự án Tiếng Việt chỉ hiện nhóm giọng `vi-VN`, dự án Tiếng Anh-Mỹ chỉ hiện nhóm giọng `en-US` và tự đồng bộ `voiceId` hợp lệ khi đổi dự án/ngôn ngữ.
  - Sửa triệt để lỗi `Cannot update a component (StudioNleWorkspace) while rendering a different component (SubtitleStudio)` trong `subtitle-studio.tsx` bằng cách tách toàn bộ `recordCuesChange`, `writeCuesDraft` và các lệnh `setState` phụ ra khỏi functional updater thông qua `activeProjectIdRef` và `activeCuesRef`.

#### Kết quả kiểm chứng (`2027-01-02`)
- `apps/api`: `vitest` (**17/17 files · 111/111 tests**), `tsc --noEmit` & `nest build` → **PASS (0 lỗi)**.
- `apps/web`: `vitest` (**9/9 files · 35/35 tests**), `tsc --noEmit`, kiểm tra khởi tạo thực 17 export WASM (`tinyasr.wasm` + `tinyasr-relaxed.wasm`), `eslint` & `next build` production (Turbopack, `6/6` pages) → **PASS (0 lỗi, 0 cảnh báo)**.
