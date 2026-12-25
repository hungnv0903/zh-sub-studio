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
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import {
  BatchTranslateDto,
  ExtractGlossaryDto,
  GenerateYoutubeMetadataDto,
  ReplaceCuesDto,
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

@Controller('projects')
@UseGuards(AuthGuard)
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly eventsService: TranslationEventsService,
  ) {}

  @Post('upload')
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

  @Post('batch-translate')
  batchTranslate(
    @Body() dto: BatchTranslateDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.batchTranslate(dto, byokApiKey, req.user?.sub);
  }

  @Get()
  findAll(@Req() req: AuthenticatedRequest) {
    return this.projectsService.findAll(req.user?.sub);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.projectsService.findById(id, req.user?.sub);
  }

  @Patch(':id')
  updateMeta(
    @Param('id') id: string,
    @Body() dto: UpdateProjectMetaDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.projectsService.updateMeta(id, dto, req.user?.sub);
  }

  @Patch(':id/cues')
  updateCues(
    @Param('id') id: string,
    @Body() dto: UpdateCuesDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.projectsService.updateCues(id, dto, req.user?.sub);
  }

  @Put(':id/cues')
  replaceCues(
    @Param('id') id: string,
    @Body() dto: ReplaceCuesDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.projectsService.replaceCues(id, dto, req.user?.sub);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.projectsService.remove(id, req.user?.sub);
  }

  @Post(':id/glossary/extract')
  extractGlossary(
    @Param('id') id: string,
    @Body() dto: ExtractGlossaryDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.extractGlossary(id, dto, byokApiKey, req.user?.sub);
  }

  @Post(':id/translate')
  translate(
    @Param('id') id: string,
    @Body() dto: StartTranslationDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.queueTranslation(id, dto, byokApiKey, req.user?.sub);
  }

  @Sse(':id/events')
  streamEvents(@Param('id') id: string): Observable<MessageEvent> {
    return this.eventsService.streamForProject(id);
  }

  @Post(':id/cues/:cueId/rewrite')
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
