import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { AuthGuard } from '../auth/auth.guard';
import {
  DownloaderService,
  MAX_SOCIAL_VIDEO_BYTES,
  sanitizeFilename,
} from './downloader.service';

class ResolveVideoDto {
  @ApiProperty({
    example: 'https://www.tiktok.com/@tiktok/video/7106594312292453675',
    description:
      'Đường link video TikTok hoặc Douyin (hỗ trợ dán nguyên đoạn chia sẻ từ app Douyin/TikTok)',
  })
  @IsString()
  @IsNotEmpty()
  url!: string;
}

class DownloadVideoDto {
  @ApiProperty({
    description: 'Link luồng MP4 nhận được từ POST /downloader/resolve',
  })
  @IsString()
  @IsNotEmpty()
  downloadUrl!: string;

  @ApiPropertyOptional({ example: 'douyin_video.mp4' })
  @IsOptional()
  @IsString()
  filename?: string;
}

@ApiTags('Video Downloader (TikTok / Douyin)')
@ApiBearerAuth('bearer')
@Controller('downloader')
@UseGuards(AuthGuard)
export class DownloaderController {
  constructor(private readonly downloaderService: DownloaderService) {}

  @Post('resolve')
  @ApiOperation({
    summary: 'Phân tích link TikTok / Douyin và lấy thông tin + luồng MP4 không logo',
  })
  resolve(@Body() dto: ResolveVideoDto) {
    return this.downloaderService.resolveVideo(dto.url);
  }

  private async streamVideoResponse(
    downloadUrl: string,
    filename: string | undefined,
    res: Response,
  ): Promise<void> {
    // Allow large 80-250 MB Douyin/TikTok videos to stream without Node/Express socket timeout
    res.setTimeout(0);

    const safeName = sanitizeFilename(
      (filename || 'video').replace(/\.mp4$/i, ''),
      String(Date.now()),
    );
    const asciiStem = safeName
      .replace(/\.mp4$/i, '')
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/"/g, '')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    const asciiFallback =
      asciiStem && !/^busub$/i.test(asciiStem)
        ? `${asciiStem}.mp4`
        : 'BuSub_video.mp4';

    const probe = await this.downloaderService.probeRangeSupport(downloadUrl);

    if (probe.supportsTurbo && probe.totalBytes !== null) {
      res.setHeader(
        'Content-Type',
        probe.contentType.includes('video') ? probe.contentType : 'video/mp4',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      );
      res.setHeader('Content-Length', String(probe.totalBytes));
      res.setHeader('X-Download-Mode', 'turbo-range');

      const streamController = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) {
          streamController.abort();
        }
      });

      try {
        await this.downloaderService.streamTurboRangeVideo({
          originalDownloadUrl: downloadUrl,
          resolvedUrl: probe.resolvedUrl,
          isDouyinPlayRedirect: probe.isDouyinPlayRedirect,
          totalBytes: probe.totalBytes,
          signal: streamController.signal,
          writeChunk: async (chunk: Buffer) => {
            if (streamController.signal.aborted || res.writableEnded) return;
            const ok = res.write(chunk);
            if (!ok) {
              await new Promise<void>((resolve) => {
                const onDrain = () => {
                  res.off('close', onClose);
                  resolve();
                };
                const onClose = () => {
                  res.off('drain', onDrain);
                  resolve();
                };
                res.once('drain', onDrain);
                res.once('close', onClose);
              });
            }
          },
        });
        if (!res.writableEnded) {
          res.end();
        }
      } catch {
        if (!res.headersSent) {
          res.status(502).json({ message: 'Luồng tải video bị gián đoạn.' });
        } else if (!res.writableEnded) {
          res.end();
        }
      }
      return;
    }

    // Standard single-stream fallback (for short clips <= 6 MB or non-Range servers)
    const { body, contentType, contentLength, abortUpstream } =
      await this.downloaderService.openUpstreamVideoStream(downloadUrl);

    res.setHeader(
      'Content-Type',
      contentType.includes('video') ? contentType : 'video/mp4',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    );
    if (contentLength !== null && contentLength > 0) {
      res.setHeader('Content-Length', String(contentLength));
    }

    const nodeStream = Readable.fromWeb(
      body as unknown as import('node:stream/web').ReadableStream,
    );

    let streamedBytes = 0;
    nodeStream.on('data', (chunk: Buffer) => {
      streamedBytes += chunk.length;
      if (streamedBytes > MAX_SOCIAL_VIDEO_BYTES) {
        abortUpstream();
        nodeStream.destroy(new BadRequestException('Video exceeds size limit.'));
      }
    });

    nodeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).json({ message: 'Luồng tải video bị gián đoạn.' });
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    res.on('close', () => {
      if (!res.writableEnded) {
        abortUpstream();
        if (!nodeStream.destroyed) {
          nodeStream.destroy();
        }
      }
    });

    nodeStream.pipe(res);
  }

  @Post('download')
  @ApiOperation({
    summary: 'Stream trực tiếp file MP4 không logo về trình duyệt (tự động tăng tốc 3 luồng cho video lớn)',
  })
  @ApiProduces('video/mp4')
  async download(@Body() dto: DownloadVideoDto, @Res() res: Response) {
    await this.streamVideoResponse(dto.downloadUrl, dto.filename, res);
  }

  @Get('stream')
  @ApiOperation({
    summary: 'Link tải thẳng MP4 bằng trình tải gốc của trình duyệt (hỗ trợ ?token=JWT)',
  })
  @ApiQuery({ name: 'downloadUrl', required: true })
  @ApiQuery({ name: 'filename', required: false })
  @ApiProduces('video/mp4')
  async streamDirect(
    @Query('downloadUrl') downloadUrl: string,
    @Query('filename') filename: string | undefined,
    @Res() res: Response,
  ) {
    if (!downloadUrl?.trim()) {
      throw new BadRequestException('Thiếu tham số downloadUrl.');
    }
    await this.streamVideoResponse(downloadUrl, filename, res);
  }
}
