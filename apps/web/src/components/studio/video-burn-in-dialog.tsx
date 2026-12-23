'use client';

import { useRef, useState } from 'react';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { Download, Film } from 'lucide-react';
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
  const [fontFile, setFontFile] = useState<File | null>(null);
  const [engine, setEngine] = useState<'ffmpeg' | 'webcodecs'>('ffmpeg');
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);

  const outDims = resolveOutputDimensions(
    videoWidth,
    videoHeight,
    videoEdit.aspectRatio,
  );

  const handleClose = (next: boolean) => {
    if (running) return;
    if (!next && outputUrl) {
      URL.revokeObjectURL(outputUrl);
      setOutputUrl(null);
    }
    onOpenChange(next);
  };

  const handleStartBurnIn = async () => {
    if (!videoFile) {
      setError('Vui lòng chọn file video cục bộ trước khi xuất MP4.');
      return;
    }

    setRunning(true);
    setError(null);
    setProgress(5);

    if (engine === 'webcodecs') {
      try {
        const blob = await exportVideoWithWebCodecs({
          videoFile,
          logoFile,
          cues,
          style,
          blurBox,
          videoEdit,
          overlay,
          onProgress: (pct, msg) => {
            setProgress(pct);
            setStage(msg);
          },
        });
        if (outputUrl) URL.revokeObjectURL(outputUrl);
        setOutputUrl(URL.createObjectURL(blob));
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? `WebCodecs thất bại: ${err.message}`
            : 'Xuất video WebCodecs thất bại.',
        );
        setStage('');
      } finally {
        setRunning(false);
      }
      return;
    }

    setStage('Đang khởi tạo ffmpeg.wasm trên trình duyệt...');

    try {
      if (!ffmpegRef.current) {
        const instance = new FFmpeg();
        instance.on('progress', ({ progress: ratio }) => {
          const pct = Math.min(99, Math.max(10, Math.round(ratio * 100)));
          setProgress(pct);
          setStage(`Đang mã hóa video cục bộ (${pct}%)...`);
        });

        await instance.load({
          coreURL: await toBlobURL(`${CORE_BASE_URL}/ffmpeg-core.js`, 'text/javascript'),
          wasmURL: await toBlobURL(
            `${CORE_BASE_URL}/ffmpeg-core.wasm`,
            'application/wasm',
          ),
        });
        ffmpegRef.current = instance;
      }

      const ffmpeg = ffmpegRef.current;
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

      let fontsDir: string | undefined;
      if (fontFile) {
        try {
          await ffmpeg.createDir('/fonts');
        } catch {
          // Directory may already exist
        }
        await ffmpeg.writeFile('/fonts/custom.ttf', await fetchFile(fontFile));
        fontsDir = '/fonts';
      }

      const assContent = generateStyledAss(
        cues,
        style,
        outDims.width,
        outDims.height,
        projectTitle,
        {
          trimStartMs: videoEdit.trimStartMs,
          trimEndMs: videoEdit.trimEndMs,
          overlay,
        },
      );
      await ffmpeg.writeFile(assName, new TextEncoder().encode(assContent));

      const args = buildFfmpegBurnInArgs({
        inputName,
        outputName,
        assName,
        blurBox,
        videoEdit,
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Film className="size-4" />
            Xuất Video MP4 trực tiếp trên trình duyệt (ffmpeg.wasm)
          </DialogTitle>
          <DialogDescription>
            Áp dụng đồng bộ: Trim, tỷ lệ khung hình, âm lượng, che sub ({blurBox.mode === 'solid' ? 'Solid' : 'Blur'}), Logo/Tiêu đề và phụ đề Việt — 100% cục bộ.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <div className="rounded-lg border bg-muted/40 p-3 space-y-1">
            <div>
              <strong>Video:</strong> {videoFile?.name ?? 'Chưa chọn'} →{' '}
              <span className="font-mono">
                {outDims.width}×{outDims.height} ({videoEdit.aspectRatio})
              </span>
            </div>
            <div>
              <strong>Số dòng phụ đề:</strong> {cues.length} ·{' '}
              <strong>Che sub:</strong>{' '}
              {blurBox.enabled ? (blurBox.mode === 'solid' ? 'Hộp màu đặc' : 'Gaussian Blur') : 'Tắt'}
            </div>
            <div>
              <strong>Âm thanh:</strong>{' '}
              {videoEdit.muted ? 'Tắt tiếng' : `${Math.round(videoEdit.volume * 100)}%`} ·{' '}
              <strong>Logo:</strong> {logoFile ? logoFile.name : 'Không'}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="font-medium text-muted-foreground">Bộ máy xuất MP4</span>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={engine === 'ffmpeg' ? 'default' : 'outline'}
                disabled={running}
                onClick={() => setEngine('ffmpeg')}
              >
                ffmpeg.wasm (Hình + Tiếng)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={engine === 'webcodecs' ? 'default' : 'outline'}
                disabled={running || !isWebCodecsSupported()}
                onClick={() => setEngine('webcodecs')}
              >
                WebCodecs (Nhanh, H.264)
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="burn-font-input" className="font-medium text-muted-foreground">
              Font tiếng Việt (.ttf — khuyến nghị cho ffmpeg.wasm)
            </label>
            <Input
              id="burn-font-input"
              type="file"
              accept=".ttf,.otf"
              disabled={running}
              onChange={(e) => setFontFile(e.target.files?.[0] ?? null)}
            />
          </div>

          {stage ? (
            <div className="space-y-1.5">
              <div className="flex justify-between text-muted-foreground">
                <span>{stage}</span>
                <span className="font-mono">{progress}%</span>
              </div>
              <Progress value={progress} />
            </div>
          ) : null}

          {error ? (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={running}
            onClick={() => handleClose(false)}
          >
            Đóng
          </Button>
          {outputUrl ? (
            <Button render={<a href={outputUrl} download={safeFilename} />}>
              <Download className="size-3.5" />
              Tải {safeFilename}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={running || !videoFile || cues.length === 0}
              onClick={handleStartBurnIn}
            >
              {running ? 'Đang xuất video...' : 'Bắt đầu Burn-in MP4'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
