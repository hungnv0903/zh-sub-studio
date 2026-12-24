'use client';

import { useRef, useState } from 'react';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { Download, Film, RotateCcw, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  buildFfmpegAudioMuxArgs,
  buildFfmpegBurnInArgs,
  generateStyledAss,
  resolveOutputDimensions,
  type BlurBoxConfig,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from '@/lib/subtitle-style';
import {
  exportVideoWithWebCodecs,
  isWebCodecsSupported,
  resolveTargetBitrate,
} from '@/lib/webcodecs-exporter';
import type { SubtitleCue } from '@/lib/types';

interface VideoBurnInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  videoFile: File | null;
  logoFile: File | null;
  videoWidth: number;
  videoHeight: number;
  projectTitle: string;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
}

const CORE_BASE_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd';
const DEFAULT_BUNDLED_FONT_URL = '/fonts/BeVietnamPro-Bold.ttf';
const DEFAULT_BUNDLED_FONT_FAMILY = 'Be Vietnam Pro';

/**
 * Reads the internal TTF/OTF Font Family Name (nameId = 1) so libass inside
 * ffmpeg.wasm matches the font loaded into /fonts without falling back silently.
 */
function readTtfFamilyName(bytes: Uint8Array): string | null {
  try {
    if (bytes.byteLength < 12) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const numTables = view.getUint16(4, false);
    for (let i = 0; i < numTables; i++) {
      const off = 12 + i * 16;
      if (off + 16 > bytes.byteLength) return null;
      const tag = String.fromCharCode(
        bytes[off]!,
        bytes[off + 1]!,
        bytes[off + 2]!,
        bytes[off + 3]!,
      );
      if (tag !== 'name') continue;

      const tblOff = view.getUint32(off + 8, false);
      if (tblOff + 6 > bytes.byteLength) return null;
      const count = view.getUint16(tblOff + 2, false);
      const strOff = tblOff + view.getUint16(tblOff + 4, false);

      for (let j = 0; j < count; j++) {
        const rOff = tblOff + 6 + j * 12;
        if (rOff + 12 > bytes.byteLength) break;
        const platform = view.getUint16(rOff, false);
        const nameId = view.getUint16(rOff + 6, false);
        if (nameId !== 1) continue;
        const len = view.getUint16(rOff + 8, false);
        const sOff = strOff + view.getUint16(rOff + 10, false);
        if (sOff + len > bytes.byteLength) continue;
        if (platform === 3) {
          let text = '';
          for (let k = 0; k + 1 < len; k += 2) {
            text += String.fromCharCode(view.getUint16(sOff + k, false));
          }
          if (text.trim()) return text.trim();
        } else if (platform === 1) {
          const text = new TextDecoder('latin1').decode(
            bytes.subarray(sOff, sOff + len),
          );
          if (text.trim()) return text.trim();
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function VideoBurnInDialog({
  open,
  onOpenChange,
  videoFile,
  logoFile,
  videoWidth,
  videoHeight,
  projectTitle,
  cues,
  style,
  blurBox,
  videoEdit,
  overlay,
}: VideoBurnInDialogProps) {
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const webCodecsOk = isWebCodecsSupported();
  const [fontFile, setFontFile] = useState<File | null>(null);
  const [engine, setEngine] = useState<'hybrid' | 'ffmpeg'>(() =>
    webCodecsOk ? 'hybrid' : 'ffmpeg',
  );
  const [quality, setQuality] = useState<'high' | 'balanced'>('high');
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputIsSample, setOutputIsSample] = useState(false);

  const outDims = resolveOutputDimensions(
    videoWidth,
    videoHeight,
    videoEdit.aspectRatio,
  );
  const targetMbps = (
    resolveTargetBitrate(outDims.width, outDims.height, 30, quality) / 1_000_000
  ).toFixed(1);

  const ensureFfmpeg = async (onRatio?: (ratio: number) => void): Promise<FFmpeg> => {
    if (!ffmpegRef.current) {
      const instance = new FFmpeg();
      instance.on('log', ({ message }) => {
        if (
          message.includes('libass') ||
          message.includes('fontselect') ||
          message.includes('subtitles')
        ) {
          console.info('[ffmpeg]', message);
        }
      });
      if (onRatio) {
        instance.on('progress', ({ progress: ratio }) => onRatio(ratio));
      }
      await instance.load({
        coreURL: await toBlobURL(`${CORE_BASE_URL}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(
          `${CORE_BASE_URL}/ffmpeg-core.wasm`,
          'application/wasm',
        ),
      });
      ffmpegRef.current = instance;
    }
    return ffmpegRef.current;
  };

  const handleClose = (next: boolean) => {
    if (running) return;
    if (!next && outputUrl) {
      URL.revokeObjectURL(outputUrl);
      setOutputUrl(null);
      setOutputIsSample(false);
    }
    onOpenChange(next);
  };

  const handleResetOutput = () => {
    if (outputUrl) {
      URL.revokeObjectURL(outputUrl);
      setOutputUrl(null);
    }
    setOutputIsSample(false);
    setStage('');
    setProgress(0);
    setError(null);
  };

  const handleStartBurnIn = async (sample10s: boolean = false) => {
    if (!videoFile) {
      setError('Vui lòng chọn file video cục bộ trước khi xuất MP4.');
      return;
    }

    const effectiveVideoEdit: VideoEditConfig = sample10s
      ? {
          ...videoEdit,
          trimEndMs:
            videoEdit.trimEndMs !== null
              ? Math.min(videoEdit.trimEndMs, videoEdit.trimStartMs + 10_000)
              : videoEdit.trimStartMs + 10_000,
        }
      : videoEdit;

    setRunning(true);
    setError(null);
    setProgress(5);
    setOutputIsSample(sample10s);

    if (engine === 'hybrid') {
      try {
        const videoOnlyBlob = await exportVideoWithWebCodecs({
          videoFile,
          logoFile,
          cues,
          style,
          blurBox,
          videoEdit: effectiveVideoEdit,
          overlay,
          quality,
          onProgress: (pct, msg) => {
            const scaled = effectiveVideoEdit.muted ? pct : Math.round(pct * 0.82);
            setProgress(Math.max(5, scaled));
            setStage(msg);
          },
        });

        // Skip ffmpeg audio remux completely if video is muted
        if (effectiveVideoEdit.muted) {
          if (outputUrl) URL.revokeObjectURL(outputUrl);
          setOutputUrl(URL.createObjectURL(videoOnlyBlob));
          setProgress(100);
          setStage(
            sample10s
              ? 'Hoàn tất bản thử 10s! Xem lại bên dưới.'
              : 'Hoàn tất! Video đã sẵn sàng tải xuống.',
          );
          return;
        }

        setProgress(86);
        setStage('Đang ghép âm thanh gốc siêu tốc (-c:v copy)...');

        const ffmpeg = await ensureFfmpeg();
        const inputExt = videoFile.name.split('.').pop()?.toLowerCase() || 'mp4';
        const videoOnlyName = 'hybrid_video.mp4';
        const origInputName = `hybrid_orig.${inputExt}`;
        const outputName = 'hybrid_out.mp4';

        await ffmpeg.writeFile(videoOnlyName, await fetchFile(videoOnlyBlob));
        await ffmpeg.writeFile(origInputName, await fetchFile(videoFile));

        const muxArgs = buildFfmpegAudioMuxArgs({
          videoOnlyName,
          originalInputName: origInputName,
          outputName,
          videoEdit: effectiveVideoEdit,
        });

        await ffmpeg.exec(muxArgs);

        const data = await ffmpeg.readFile(outputName);
        const bytes =
          data instanceof Uint8Array
            ? new Uint8Array(data)
            : new TextEncoder().encode(data);
        const finalBlob = new Blob([bytes.buffer], { type: 'video/mp4' });

        if (outputUrl) URL.revokeObjectURL(outputUrl);
        setOutputUrl(URL.createObjectURL(finalBlob));
        setProgress(100);
        setStage('Hoàn tất! Video sắc nét đầy đủ hình + tiếng đã sẵn sàng.');
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? `Xuất Hybrid thất bại: ${err.message} — bạn có thể chuyển sang chế độ ffmpeg.wasm.`
            : 'Xuất Hybrid thất bại.',
        );
        setStage('');
      } finally {
        setRunning(false);
      }
      return;
    }

    setStage('Đang khởi tạo ffmpeg.wasm trên trình duyệt...');

    try {
      const ffmpeg = await ensureFfmpeg((ratio) => {
        const pct = Math.min(99, Math.max(10, Math.round(ratio * 100)));
        setProgress(pct);
        setStage(`Đang mã hóa video cục bộ (${pct}%)...`);
      });

      const inputExt = videoFile.name.split('.').pop()?.toLowerCase() || 'mp4';
      const inputName = `input.${inputExt}`;
      const assName = 'subtitles.ass';
      const outputName = 'output.mp4';

      setStage('Đang nạp video, logo & phụ đề vào bộ nhớ ảo...');
      setProgress(10);

      await ffmpeg.writeFile(inputName, await fetchFile(videoFile));

      let logoName: string | undefined;
      if (logoFile) {
        const logoExt = logoFile.name.split('.').pop()?.toLowerCase() || 'png';
        logoName = `logo.${logoExt}`;
        await ffmpeg.writeFile(logoName, await fetchFile(logoFile));
      }

      // Always load a Vietnamese-capable .ttf into ffmpeg.wasm's virtual /fonts dir
      // so libass renders Vietnamese glyphs instead of silently outputting blank text.
      let fontsDir: string | undefined;
      let fontFamilyOverride: string | undefined;
      try {
        await ffmpeg.createDir('/fonts');
      } catch {
        // Directory may already exist
      }

      if (fontFile) {
        const fontBytes = await fetchFile(fontFile);
        await ffmpeg.writeFile('/fonts/custom.ttf', fontBytes);
        fontsDir = '/fonts';
        fontFamilyOverride = readTtfFamilyName(fontBytes) ?? undefined;
      } else {
        const fontRes = await fetch(DEFAULT_BUNDLED_FONT_URL);
        if (fontRes.ok) {
          const fontBytes = new Uint8Array(await fontRes.arrayBuffer());
          await ffmpeg.writeFile('/fonts/default.ttf', fontBytes);
          fontsDir = '/fonts';
          fontFamilyOverride =
            readTtfFamilyName(fontBytes) ?? DEFAULT_BUNDLED_FONT_FAMILY;
        }
      }

      const assContent = generateStyledAss(
        cues,
        style,
        outDims.width,
        outDims.height,
        projectTitle,
        {
          trimStartMs: effectiveVideoEdit.trimStartMs,
          trimEndMs: effectiveVideoEdit.trimEndMs,
          overlay,
          fontFamilyOverride,
        },
      );
      await ffmpeg.writeFile(assName, new TextEncoder().encode(assContent));

      const args = buildFfmpegBurnInArgs({
        inputName,
        outputName,
        assName,
        blurBox,
        videoEdit: effectiveVideoEdit,
        overlay,
        logoName,
        videoWidth,
        videoHeight,
        fontsDir,
      });

      setStage('Đang xử lý khung hình, che sub & đóng cứng phụ đề...');
      await ffmpeg.exec(args);

      const data = await ffmpeg.readFile(outputName);
      const bytes =
        data instanceof Uint8Array
          ? new Uint8Array(data)
          : new TextEncoder().encode(data);
      const blob = new Blob([bytes.buffer], { type: 'video/mp4' });
      if (outputUrl) {
        URL.revokeObjectURL(outputUrl);
      }
      setOutputUrl(URL.createObjectURL(blob));
      setProgress(100);
      setStage('Hoàn tất! Video đã sẵn sàng tải xuống.');
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? `Xuất video thất bại: ${err.message}`
          : 'Xuất video thất bại trên trình duyệt.',
      );
      setStage('');
    } finally {
      setRunning(false);
    }
  };

  const safeFilename = `${projectTitle.replace(/[^\w\-. ]+/g, '_').trim() || 'video'}-subbed.mp4`;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-xl p-6 gap-5">
        <DialogHeader className="pr-6">
          <DialogTitle className="flex items-center gap-2 text-lg font-heading">
            <Film className="size-5 text-primary shrink-0" />
            Xuất Video MP4
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Áp dụng đồng bộ: Trim, tỷ lệ khung hình, âm lượng, che sub ({blurBox.mode === 'solid' ? 'Solid' : 'Blur'}), Logo/Tiêu đề và phụ đề Việt — xử lý 100% cục bộ trên trình duyệt.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-outline-variant bg-surface-container/70 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="truncate">
              <strong className="text-on-surface">Video:</strong>{' '}
              <span className="text-on-surface-variant">{videoFile?.name ?? 'Chưa chọn'}</span>
            </div>
            <div>
              <strong className="text-on-surface">Độ phân giải:</strong>{' '}
              <span className="font-mono text-primary">
                {outDims.width}×{outDims.height} ({videoEdit.aspectRatio})
              </span>
            </div>
            <div>
              <strong className="text-on-surface">Phụ đề:</strong>{' '}
              <span className="text-on-surface-variant">{cues.length} dòng</span> ·{' '}
              <strong className="text-on-surface">Che sub:</strong>{' '}
              <span className="text-on-surface-variant">
                {blurBox.enabled ? (blurBox.mode === 'solid' ? 'Hộp màu đặc' : 'Gaussian Blur') : 'Tắt'}
              </span>
            </div>
            <div>
              <strong className="text-on-surface">Âm thanh:</strong>{' '}
              <span className="text-on-surface-variant">
                {videoEdit.muted ? 'Tắt tiếng' : `${Math.round(videoEdit.volume * 100)}%`}
              </span>{' '}
              · <strong className="text-on-surface">Logo:</strong>{' '}
              <span className="text-on-surface-variant">{logoFile ? logoFile.name : 'Không'}</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="font-semibold text-on-surface">Chọn chế độ xuất</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={running || !webCodecsOk}
                onClick={() => setEngine('hybrid')}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  engine === 'hybrid'
                    ? 'border-primary bg-primary-container/50'
                    : 'border-outline-variant bg-surface-container hover:bg-surface-high'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-on-surface inline-flex items-center gap-1">
                    <Zap className="h-3.5 w-3.5 text-primary" />
                    Hybrid (GPU + Audio)
                  </span>
                  <span className="rounded-full bg-primary/20 text-primary px-2 py-0.5 text-[10px] font-semibold">
                    Khuyên dùng
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-on-surface-variant leading-snug">
                  WebCodecs GPU mã hóa hình sắc nét ({targetMbps} Mbps) + ghép âm thanh gốc tức thì. Nhanh 5–10×.
                </p>
              </button>

              <button
                type="button"
                disabled={running}
                onClick={() => setEngine('ffmpeg')}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                  engine === 'ffmpeg'
                    ? 'border-primary bg-primary-container/50'
                    : 'border-outline-variant bg-surface-container hover:bg-surface-high'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-on-surface">ffmpeg.wasm</span>
                  <span className="rounded-full bg-surface-highest text-on-surface-variant px-2 py-0.5 text-[10px] font-semibold">
                    Ổn định
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-on-surface-variant leading-snug">
                  Tương thích mọi trình duyệt, đã tối ưu <code className="font-mono">CRF 20</code> nét hơn &amp; <code className="font-mono">ultrafast</code>.
                </p>
              </button>
            </div>
          </div>

          {engine === 'hybrid' ? (
            <div className="flex items-center justify-between rounded-xl bg-surface-container px-3 py-2">
              <span className="text-on-surface-variant">Chất lượng hình ảnh</span>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-surface-low">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setQuality('high')}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                    quality === 'high'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Cao ({(resolveTargetBitrate(outDims.width, outDims.height, 30, 'high') / 1_000_000).toFixed(1)} Mbps)
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setQuality('balanced')}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                    quality === 'balanced'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Cân bằng ({(resolveTargetBitrate(outDims.width, outDims.height, 30, 'balanced') / 1_000_000).toFixed(1)} Mbps)
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="burn-font-input" className="font-medium text-muted-foreground">
                Font tiếng Việt tùy chọn (.ttf — mặc định dùng Be Vietnam Pro Bold)
              </label>
              <Input
                id="burn-font-input"
                type="file"
                accept=".ttf,.otf"
                disabled={running}
                onChange={(e) => setFontFile(e.target.files?.[0] ?? null)}
              />
            </div>
          )}

          {stage ? (
            <div className="flex items-center gap-2.5 rounded-lg bg-surface-container px-3 py-2">
              <span className="truncate text-[11px] text-on-surface-variant flex-1">
                {stage}
              </span>
              <Progress value={progress} className="w-28 shrink-0" />
              <span className="font-mono text-[11px] text-primary tabular-nums shrink-0">
                {progress}%
              </span>
            </div>
          ) : null}

          {outputUrl ? (
            <div className="space-y-2 rounded-xl border border-primary/40 bg-surface-lowest p-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold text-primary">
                  {outputIsSample
                    ? 'Xem trước bản thử 10s (thành phẩm thật)'
                    : 'Xem trước thành phẩm MP4'}
                </span>
                <button
                  type="button"
                  onClick={handleResetOutput}
                  className="inline-flex items-center gap-1 text-[11px] text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Chọn lại chế độ
                </button>
              </div>
              <video
                src={outputUrl}
                controls
                playsInline
                className="w-full max-h-[280px] rounded-lg bg-black"
              />
            </div>
          ) : null}

          {error ? (
            <p className="rounded-lg border border-coral/40 bg-coral-container/40 px-3 py-2 text-on-coral-container">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2 flex-wrap sm:flex-nowrap">
          <Button
            type="button"
            variant="outline"
            disabled={running}
            onClick={() => handleClose(false)}
          >
            Đóng
          </Button>
          {outputUrl ? (
            <>
              {outputIsSample ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={running}
                  onClick={() => void handleStartBurnIn(false)}
                >
                  Xuất toàn bộ MP4
                </Button>
              ) : null}
              <Button render={<a href={outputUrl} download={safeFilename} />}>
                <Download className="size-3.5" />
                {outputIsSample ? 'Tải bản thử 10s' : `Tải ${safeFilename}`}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={running || !videoFile || cues.length === 0}
                onClick={() => void handleStartBurnIn(true)}
              >
                Xuất thử 10s
              </Button>
              <Button
                type="button"
                disabled={running || !videoFile || cues.length === 0}
                onClick={() => void handleStartBurnIn(false)}
              >
                {running ? 'Đang xuất video...' : 'Bắt đầu xuất MP4'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
