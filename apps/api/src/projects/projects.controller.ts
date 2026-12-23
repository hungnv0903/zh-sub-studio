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
  Res,
  Sse,
  UploadedFile,
  UseInterceptors,
  type MessageEvent,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import {
  BatchTranslateDto,
  ExtractGlossaryDto,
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
  ) {
    return this.projectsService.uploadProject(file, dto);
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
    @Headers('x-groq-api-key') groqApiKey?: string,
    @Headers('x-gemini-api-key') geminiApiKey?: string,
  ) {
    return this.projectsService.createFromAudio(
      file,
      dto,
      groqApiKey,
      geminiApiKey,
    );
  }

  @Post('batch-translate')
  batchTranslate(
    @Body() dto: BatchTranslateDto,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.batchTranslate(dto, byokApiKey);
  }

  @Get()
  findAll() {
    return this.projectsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.projectsService.findById(id);
  }

  @Patch(':id')
  updateMeta(@Param('id') id: string, @Body() dto: UpdateProjectMetaDto) {
    return this.projectsService.updateMeta(id, dto);
  }

  @Patch(':id/cues')
  updateCues(@Param('id') id: string, @Body() dto: UpdateCuesDto) {
    return this.projectsService.updateCues(id, dto);
  }

  @Put(':id/cues')
  replaceCues(@Param('id') id: string, @Body() dto: ReplaceCuesDto) {
    return this.projectsService.replaceCues(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.projectsService.remove(id);
  }

  @Post(':id/glossary/extract')
  extractGlossary(
    @Param('id') id: string,
    @Body() dto: ExtractGlossaryDto,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.extractGlossary(id, dto, byokApiKey);
  }

  @Post(':id/translate')
  translate(
    @Param('id') id: string,
    @Body() dto: StartTranslationDto,
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.queueTranslation(id, dto, byokApiKey);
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
    @Headers('x-gemini-api-key') byokApiKey?: string,
  ) {
    return this.projectsService.rewriteCue(id, cueId, dto, byokApiKey);
  }

  @Get(':id/export')
  async exportSubtitle(
    @Param('id') id: string,
    @Query('format') format: string = 'srt',
    @Res() res: Response,
  ) {
    if (format !== 'srt' && format !== 'ass') {
      throw new BadRequestException('format query param must be "srt" or "ass".');
    }

    const exported = await this.projectsService.exportSubtitle(id, format);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(exported.filename)}"`,
    );
    res.send(exported.content);
  }
}
