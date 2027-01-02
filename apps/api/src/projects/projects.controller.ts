import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  Sse,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  type MessageEvent,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import {
  AsrRangeDto,
  BatchTranslateDto,
  CreateFromTranscriptDto,
  ExtractGlossaryDto,
  GenerateYoutubeMetadataDto,
  ReplaceCuesDto,
  ResegmentProjectDto,
  RewriteCueDto,
  StartTranslationDto,
  UpdateCuesDto,
  UpdateProjectMetaDto,
  UploadProjectDto,
} from './dto/project.dto';
import { ProjectsService } from './projects.service';
import { TranslationEventsService } from './translation.events';

const MAX_SUBTITLE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_AUDIO_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

@ApiTags('Projects')
@ApiBearerAuth('bearer')
@Controller('projects')
@UseGuards(AuthGuard)
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly eventsService: TranslationEventsService,
  ) {}

  @Post('upload')
  @ApiOperation({ summary: 'Tải file phụ đề .SRT / .ASS (hỗ trợ GBK, GB2312, Big5, UTF-8)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary', description: 'Tệp .srt hoặc .ass' },
        title: { type: 'string' },
        preset: {
          type: 'string',
          enum: [
            'xianxia_costume',
            'modern_romance',
            'douyin_entertainment',
            'documentary_tech',
          ],
        },
        sourceLanguage: {
          type: 'string',
          enum: ['zh', 'vi', 'en', 'auto'],
        },
        targetLanguage: {
          type: 'string',
          enum: ['vi', 'en-US', 'none'],
        },
        seriesId: { type: 'string' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_SUBTITLE_FILE_BYTES },
    }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadProjectDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.projectsService.uploadProject(file, dto, req.user?.sub);
  }

  @Post('from-audio')
  @ApiOperation({
    summary: 'Tạo dự án từ audio MP3 nén (tách trên trình duyệt) bằng ASR Groq Whisper / Gemini',
  })
  @ApiConsumes('multipart/form-data')
  @ApiHeader({ name: 'x-groq-api-key', required: false, description: 'BYOK Groq API key' })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key (ASR fallback)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['audio'],
      properties: {
        audio: { type: 'string', format: 'binary', description: 'File audio 16kHz mono MP3' },
        title: { type: 'string' },
        preset: {
          type: 'string',
          enum: [
            'xianxia_costume',
            'modern_romance',
            'douyin_entertainment',
            'documentary_tech',
          ],
        },
        sourceLanguage: {
          type: 'string',
          enum: ['zh', 'vi', 'en', 'auto'],
        },
        targetLanguage: {
          type: 'string',
          enum: ['vi', 'en-US', 'none'],
        },
        seriesId: { type: 'string' },
        asrEngine: {
          type: 'string',
          enum: ['accurate', 'gemini', 'fast'],
          description: 'Bộ nhận diện giọng nói (mặc định accurate = Whisper Large v3)',
        },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('audio', {
      limits: { fileSize: MAX_AUDIO_FILE_BYTES },
    }),
  )
  fromAudio(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadProjectDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-groq-api-key') groqApiKey?: string,
    @Headers('x-gemini-api-key') geminiApiKey?: string,
  ) {
    return this.projectsService.createFromAudio(
      file,
      dto,
      groqApiKey,
      geminiApiKey,
      req.user?.sub,
    );
  }

  @Post('from-transcript')
  @ApiOperation({
    summary: 'Tạo dự án từ mảng word timestamps nhận diện cục bộ trên trình duyệt (TinyASR WASM — không upload audio)',
  })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key (tùy chọn)' })
  fromTranscript(
    @Body() dto: CreateFromTranscriptDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') geminiApiKey?: string,
  ) {
    return this.projectsService.createFromTranscript(
      dto,
      geminiApiKey,
      req.user?.sub,
    );
  }

  @Post('batch-translate')
  @ApiOperation({ summary: 'Xếp hàng dịch hàng loạt nhiều dự án cùng lúc (BullMQ)' })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key' })
  batchTranslate(
    @Body() dto: BatchTranslateDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.batchTranslate(dto, byokApiKey, req.user?.sub);
  }

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách dự án của người dùng' })
  findAll(@Req() req: AuthenticatedRequest) {
    return this.projectsService.findAll(req.user?.sub);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Lấy chi tiết dự án bao gồm toàn bộ cues, glossary và studioConfig' })
  findOne(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.projectsService.findById(id, req.user?.sub);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật tiêu đề, preset, glossary, studioConfig hoặc youtubeMetadata' })
  updateMeta(
    @Param('id') id: string,
    @Body() dto: UpdateProjectMetaDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.projectsService.updateMeta(id, dto, req.user?.sub);
  }

  @Patch(':id/cues')
  @ApiOperation({ summary: 'Lưu thay đổi từng dòng phụ đề (partial update) và chạy lại QA Linter' })
  updateCues(
    @Param('id') id: string,
    @Body() dto: UpdateCuesDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.projectsService.updateCues(id, dto, req.user?.sub);
  }

  @Put(':id/cues')
  @ApiOperation({ summary: 'Thay thế toàn bộ danh sách dòng phụ đề (tách / gộp / thêm dòng)' })
  replaceCues(
    @Param('id') id: string,
    @Body() dto: ReplaceCuesDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.projectsService.replaceCues(id, dto, req.user?.sub);
  }

  @Post(':id/resegment')
  @ApiOperation({
    summary: 'Tái ngắt câu & thêm dấu câu thông minh bằng AI theo ngữ nghĩa, khớp ngược mốc thời gian gốc',
  })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key' })
  resegmentCues(
    @Param('id') id: string,
    @Body() dto: ResegmentProjectDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.resegmentCues(id, dto, byokApiKey, req.user?.sub);
  }

  @Post(':id/asr-range')
  @ApiOperation({
    summary: 'Quét bù ASR độ chính xác cao (Whisper Large v3 / Gemini Audio) cho một đoạn thời gian cụ thể và gộp vào phụ đề',
  })
  @ApiConsumes('multipart/form-data')
  @ApiHeader({ name: 'x-groq-api-key', required: false, description: 'BYOK Groq API key' })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key' })
  @UseInterceptors(
    FileInterceptor('audio', {
      limits: { fileSize: MAX_AUDIO_FILE_BYTES },
    }),
  )
  asrRange(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: AsrRangeDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-groq-api-key') groqApiKey?: string,
    @Headers('x-gemini-api-key') geminiApiKey?: string,
  ) {
    return this.projectsService.rescueAudioRange(
      id,
      file,
      dto,
      groqApiKey,
      geminiApiKey,
      req.user?.sub,
    );
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa 1 dự án' })
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.projectsService.remove(id, req.user?.sub);
  }

  @Post(':id/glossary/extract')
  @ApiOperation({ summary: 'Quét tự động tên nhân vật, địa danh & thuật ngữ bằng Gemini' })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key' })
  extractGlossary(
    @Param('id') id: string,
    @Body() dto: ExtractGlossaryDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.extractGlossary(id, dto, byokApiKey, req.user?.sub);
  }

  @Post(':id/translate')
  @ApiOperation({ summary: 'Đưa dự án vào hàng đợi dịch AI ngữ cảnh (40 dòng/cụm + 5 dòng ngữ cảnh)' })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key' })
  translate(
    @Param('id') id: string,
    @Body() dto: StartTranslationDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.queueTranslation(id, dto, byokApiKey, req.user?.sub);
  }

  @Sse(':id/events')
  @ApiOperation({ summary: 'Luồng SSE cập nhật tiến độ dịch nền theo thời gian thực' })
  streamEvents(@Param('id') id: string): Observable<MessageEvent> {
    return this.eventsService.streamForProject(id);
  }

  @Post(':id/cues/:cueId/rewrite')
  @ApiOperation({ summary: 'Gợi ý viết lại 1 dòng phụ đề theo 3 phong cách (Ngắn gọn / Tự nhiên / Hán Việt)' })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key' })
  rewriteCue(
    @Param('id') id: string,
    @Param('cueId', ParseIntPipe) cueId: number,
    @Body() dto: RewriteCueDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.rewriteCue(id, cueId, dto, byokApiKey, req.user?.sub);
  }

  @Post(':id/youtube-metadata')
  @ApiOperation({ summary: 'Sinh 4 gợi ý tiêu đề, mô tả chuẩn SEO, hashtags & tags YouTube bằng Gemini' })
  @ApiHeader({ name: 'x-gemini-api-key', required: false, description: 'BYOK Gemini API key' })
  generateYoutubeMetadata(
    @Param('id') id: string,
    @Body() dto: GenerateYoutubeMetadataDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.generateYoutubeMetadata(
      id,
      dto,
      byokApiKey,
      req.user?.sub,
    );
  }

  @Get(':id/export')
  @ApiOperation({ summary: 'Xuất file phụ đề .srt hoặc .ass UTF-8' })
  @ApiQuery({ name: 'format', enum: ['srt', 'ass'], required: false })
  async exportSubtitle(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Query('format') format: string = 'srt',
    @Res() res: Response,
  ) {
    if (format !== 'srt' && format !== 'ass') {
      throw new BadRequestException('format query param must be "srt" or "ass".');
    }

    const exported = await this.projectsService.exportSubtitle(
      id,
      format,
      req.user?.sub,
    );
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(exported.filename)}"`,
    );
    res.send(exported.content);
  }
}
