import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Model, Types } from 'mongoose';
import { AsrService } from '../asr/asr.service';
import { Series, type SeriesDocument } from '../series/schemas/series.schema';
import { buildAss, parseAssBuffer } from '../subtitles/ass-parser';
import { DEFAULT_CHUNK_SIZE } from '../subtitles/chunk-planner';
import { GlossaryExtractorService } from '../subtitles/glossary-extractor.service';
import {
  InlineRewriteService,
  type RewriteOption,
} from '../subtitles/inline-rewrite.service';
import {
  YoutubeMetadataService,
  type YoutubeMetadataResult,
} from '../subtitles/youtube-metadata.service';
import { buildSrt, parseSrtBuffer } from '../subtitles/srt-parser';
import { lintSubtitles } from '../subtitles/subtitle-linter';
import type { GlossaryEntry, PronounRule } from '../subtitles/subtitle.types';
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
import { Project, type ProjectDocument } from './schemas/project.schema';
import { TranslationEventsService } from './translation.events';
import {
  TRANSLATION_QUEUE_NAME,
  type TranslationJobData,
} from './translation.processor';

@Injectable()
export class ProjectsService {
  constructor(
    @InjectModel(Project.name)
    private readonly projectModel: Model<ProjectDocument>,
    @InjectModel(Series.name)
    private readonly seriesModel: Model<SeriesDocument>,
    @InjectQueue(TRANSLATION_QUEUE_NAME)
    private readonly translationQueue: Queue<TranslationJobData>,
    private readonly glossaryExtractor: GlossaryExtractorService,
    private readonly inlineRewriteService: InlineRewriteService,
    private readonly youtubeMetadataService: YoutubeMetadataService,
    private readonly asrService: AsrService,
    private readonly eventsService: TranslationEventsService,
  ) {}

  async uploadProject(
    file: Express.Multer.File,
    dto: UploadProjectDto,
    userId?: string,
  ): Promise<ProjectDocument> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Subtitle file (.srt or .ass) is required.');
    }

    const ext = extname(file.originalname).toLowerCase();
    if (ext !== '.srt' && ext !== '.ass') {
      throw new BadRequestException('Only .srt and .ass subtitle files are supported.');
    }

    const sourceFormat: 'srt' | 'ass' = ext === '.ass' ? 'ass' : 'srt';
    let parsed;
    try {
      parsed =
        sourceFormat === 'ass'
          ? parseAssBuffer(file.buffer)
          : parseSrtBuffer(file.buffer);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to parse subtitle file.';
      throw new BadRequestException(message);
    }

    if (parsed.cues.length === 0) {
      throw new BadRequestException('Subtitle file contains no dialogue cues.');
    }

    let seriesGlossary: GlossaryEntry[] = [];
    let seriesPronouns: PronounRule[] = [];
    let seriesPreset = dto.preset;
    let seriesObjectId: Types.ObjectId | undefined;

    if (dto.seriesId) {
      const series = await this.seriesModel.findById(dto.seriesId).exec();
      if (!series) {
        throw new NotFoundException(`Series "${dto.seriesId}" not found.`);
      }
      seriesObjectId = series._id;
      seriesGlossary = series.glossary;
      seriesPronouns = series.pronounRules;
      seriesPreset = seriesPreset ?? series.preset;
    }

    const lintIssues = lintSubtitles(parsed.cues);
    const defaultTitle = file.originalname.replace(/\.(srt|ass)$/i, '');

    return this.projectModel.create({
      userId,
      title: dto.title?.trim() || defaultTitle,
      seriesId: seriesObjectId,
      originalFilename: file.originalname,
      sourceFormat,
      encoding: parsed.encoding,
      preset: seriesPreset ?? 'xianxia_costume',
      status: 'draft',
      cues: parsed.cues,
      glossary: seriesGlossary,
      pronounRules: seriesPronouns,
      lintIssues,
      missingIds: [],
      completedChunks: 0,
      totalChunks: Math.ceil(parsed.cues.length / DEFAULT_CHUNK_SIZE),
    });
  }

  async createFromAudio(
    file: Express.Multer.File,
    dto: UploadProjectDto,
    groqApiKey?: string,
    geminiApiKey?: string,
    userId?: string,
  ): Promise<ProjectDocument> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Compressed audio file is required for ASR.');
    }

    let asrResult;
    try {
      asrResult = await this.asrService.transcribeAudio({
        buffer: file.buffer,
        filename: file.originalname,
        mimeType: file.mimetype || 'audio/mpeg',
        apiKey: groqApiKey,
        geminiApiKey,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'ASR transcription failed.';
      throw new BadRequestException(message);
    }

    if (asrResult.cues.length === 0) {
      throw new BadRequestException('No Chinese speech detected in audio track.');
    }

    let seriesGlossary: GlossaryEntry[] = [];
    let seriesPronouns: PronounRule[] = [];
    let seriesPreset = dto.preset;
    let seriesObjectId: Types.ObjectId | undefined;

    if (dto.seriesId) {
      const series = await this.seriesModel.findById(dto.seriesId).exec();
      if (!series) {
        throw new NotFoundException(`Series "${dto.seriesId}" not found.`);
      }
      seriesObjectId = series._id;
      seriesGlossary = series.glossary;
      seriesPronouns = series.pronounRules;
      seriesPreset = seriesPreset ?? series.preset;
    }

    const lintIssues = lintSubtitles(asrResult.cues);
    const defaultTitle = file.originalname.replace(/\.(mp3|ogg|wav|m4a|flac|opus|webm)$/i, '');

    return this.projectModel.create({
      userId,
      title: dto.title?.trim() || defaultTitle,
      seriesId: seriesObjectId,
      originalFilename: file.originalname,
      sourceFormat: 'asr',
      encoding: 'utf-8',
      preset: seriesPreset ?? 'xianxia_costume',
      status: 'draft',
      cues: asrResult.cues,
      glossary: seriesGlossary,
      pronounRules: seriesPronouns,
      lintIssues,
      missingIds: [],
      completedChunks: 0,
      totalChunks: Math.ceil(asrResult.cues.length / DEFAULT_CHUNK_SIZE),
    });
  }

  async findAll(userId?: string) {
    const filter = userId ? { userId } : {};
    return this.projectModel
      .find(filter)
      .select('-cues')
      .sort({ updatedAt: -1 })
      .exec();
  }

  async findById(id: string, userId?: string): Promise<ProjectDocument> {
    const project = await this.projectModel.findById(id).exec();
    if (!project || (userId && project.userId !== userId)) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    return project;
  }

  async updateMeta(
    id: string,
    dto: UpdateProjectMetaDto,
    userId?: string,
  ): Promise<ProjectDocument> {
    await this.findById(id, userId);
    const update: Record<string, unknown> = {};
    if (dto.title !== undefined) update.title = dto.title;
    if (dto.preset !== undefined) update.preset = dto.preset;
    if (dto.glossary !== undefined) update.glossary = dto.glossary;
    if (dto.pronounRules !== undefined) update.pronounRules = dto.pronounRules;
    if (dto.studioConfig !== undefined) update.studioConfig = dto.studioConfig;
    if (dto.youtubeMetadata !== undefined) {
      update.youtubeMetadata = dto.youtubeMetadata;
    }
    if (dto.seriesId !== undefined) {
      const series = await this.seriesModel.findById(dto.seriesId).exec();
      if (!series || (userId && series.userId !== userId)) {
        throw new NotFoundException(`Series "${dto.seriesId}" not found.`);
      }
      update.seriesId = series._id;
    }

    const updated = await this.projectModel
      .findByIdAndUpdate(id, { $set: update }, { new: true, runValidators: true })
      .exec();

    if (!updated) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    return updated;
  }

  async updateCues(
    id: string,
    dto: UpdateCuesDto,
    userId?: string,
  ): Promise<ProjectDocument> {
    const project = await this.projectModel.findById(id).lean().exec();
    if (!project || (userId && project.userId !== userId)) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    const updateMap = new Map(dto.cues.map((item) => [item.id, item]));

    const nextCues = project.cues.map((cue) => {
      const patch = updateMap.get(cue.id);
      if (!patch) {
        return cue;
      }
      return {
        id: cue.id,
        startTime: patch.startTime ?? cue.startTime,
        endTime: patch.endTime ?? cue.endTime,
        startMs: patch.startMs ?? cue.startMs,
        endMs: patch.endMs ?? cue.endMs,
        zh: cue.zh,
        vi: patch.vi,
        disabled: patch.disabled !== undefined ? patch.disabled : Boolean(cue.disabled),
      };
    });

    const lintIssues = lintSubtitles(nextCues);
    const updated = await this.projectModel
      .findByIdAndUpdate(
        id,
        {
          $set: {
            cues: nextCues,
            lintIssues,
          },
        },
        { new: true },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    return updated;
  }

  async replaceCues(
    id: string,
    dto: ReplaceCuesDto,
    userId?: string,
  ): Promise<ProjectDocument> {
    await this.findById(id, userId);
    const lintIssues = lintSubtitles(dto.cues);
    const updated = await this.projectModel
      .findByIdAndUpdate(
        id,
        {
          $set: {
            cues: dto.cues,
            lintIssues,
            totalChunks: Math.ceil(dto.cues.length / DEFAULT_CHUNK_SIZE),
          },
        },
        { new: true, runValidators: true },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    return updated;
  }

  async remove(id: string, userId?: string): Promise<{ deleted: true; id: string }> {
    await this.findById(id, userId);
    const deleted = await this.projectModel.findByIdAndDelete(id).exec();
    if (!deleted) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    return { deleted: true, id };
  }

  async extractGlossary(
    id: string,
    dto: ExtractGlossaryDto,
    byokApiKey?: string,
    userId?: string,
  ): Promise<{ glossary: GlossaryEntry[] }> {
    const project = await this.findById(id, userId);
    let extracted: GlossaryEntry[];

    try {
      extracted = await this.glossaryExtractor.extractGlossary(project.cues, {
        preset: dto.preset ?? project.preset,
        maxEntries: dto.maxEntries ?? 30,
        model: dto.model,
        apiKey: byokApiKey,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Failed to extract glossary.';
      throw new BadRequestException(message);
    }

    const mergedMap = new Map<string, GlossaryEntry>();
    for (const existing of project.glossary) {
      mergedMap.set(existing.source, existing);
    }
    for (const entry of extracted) {
      if (!mergedMap.has(entry.source)) {
        mergedMap.set(entry.source, entry);
      }
    }

    const glossary = Array.from(mergedMap.values());
    await this.projectModel
      .findByIdAndUpdate(id, { $set: { glossary } })
      .exec();

    return { glossary };
  }

  async queueTranslation(
    id: string,
    dto: StartTranslationDto,
    byokApiKey?: string,
    userId?: string,
  ): Promise<{ jobId: string; projectId: string; status: 'queued'; totalChunks: number }> {
    const project = await this.findById(id, userId);
    const totalChunks = Math.ceil(project.cues.length / DEFAULT_CHUNK_SIZE);
    const jobId = randomUUID();

    if (byokApiKey?.trim()) {
      this.eventsService.setEphemeralKey(jobId, byokApiKey);
    }

    try {
      await this.translationQueue.add(
        'translate-project',
        {
          projectId: id,
          preset: dto.preset ?? project.preset,
          model: dto.model,
        },
        {
          jobId,
          removeOnComplete: true,
          removeOnFail: { age: 300 },
        },
      );
    } catch (error: unknown) {
      this.eventsService.consumeEphemeralKey(jobId);
      throw error;
    }

    await this.projectModel
      .findByIdAndUpdate(id, {
        $set: {
          status: 'queued',
          lastJobId: jobId,
          totalChunks,
          completedChunks: 0,
        },
        $unset: { errorMessage: 1 },
      })
      .exec();

    this.eventsService.emit({
      projectId: id,
      jobId,
      status: 'queued',
      completedChunks: 0,
      totalChunks,
      percent: 0,
    });

    return {
      jobId,
      projectId: id,
      status: 'queued',
      totalChunks,
    };
  }

  async batchTranslate(
    dto: BatchTranslateDto,
    byokApiKey?: string,
    userId?: string,
  ) {
    const results = [];
    for (const projectId of dto.projectIds) {
      results.push(
        await this.queueTranslation(
          projectId,
          { preset: dto.preset, model: dto.model },
          byokApiKey,
          userId,
        ),
      );
    }
    return { queuedCount: results.length, jobs: results };
  }

  async rewriteCue(
    projectId: string,
    cueId: number,
    dto: RewriteCueDto,
    byokApiKey?: string,
    userId?: string,
  ): Promise<{ cueId: number; options: RewriteOption[] }> {
    const project = await this.projectModel.findById(projectId).lean().exec();
    if (!project || (userId && project.userId !== userId)) {
      throw new NotFoundException(`Project "${projectId}" not found.`);
    }
    const targetIndex = project.cues.findIndex((cue) => cue.id === cueId);
    if (targetIndex === -1) {
      throw new NotFoundException(`Cue ${cueId} not found in project "${projectId}".`);
    }

    const target = project.cues[targetIndex];
    if (!target) {
      throw new NotFoundException(`Cue ${cueId} not found.`);
    }

    const previousCues = project.cues.slice(Math.max(0, targetIndex - 3), targetIndex);
    const nextCues = project.cues.slice(targetIndex + 1, targetIndex + 3);

    try {
      const options = await this.inlineRewriteService.rewriteLine({
        target,
        previousCues,
        nextCues,
        preset: dto.preset ?? project.preset,
        glossary: project.glossary,
        pronounRules: project.pronounRules,
        model: dto.model,
        apiKey: byokApiKey,
      });
      return { cueId, options };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Rewrite failed.';
      throw new BadRequestException(message);
    }
  }

  async generateYoutubeMetadata(
    projectId: string,
    dto: GenerateYoutubeMetadataDto,
    byokApiKey?: string,
    userId?: string,
  ): Promise<{ youtubeMetadata: YoutubeMetadataResult }> {
    const project = await this.projectModel.findById(projectId).lean().exec();
    if (!project || (userId && project.userId !== userId)) {
      throw new NotFoundException(`Project "${projectId}" not found.`);
    }

    try {
      const youtubeMetadata = await this.youtubeMetadataService.generateMetadata(
        project.cues,
        {
          projectTitle: project.title,
          preset: project.preset,
          format: dto.format,
          tone: dto.tone,
          model: dto.model,
          apiKey: byokApiKey,
        },
      );

      await this.projectModel
        .findByIdAndUpdate(projectId, { $set: { youtubeMetadata } })
        .exec();

      return { youtubeMetadata };
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'Không tạo được tiêu đề & mô tả YouTube.';
      throw new BadRequestException(message);
    }
  }

  async exportSubtitle(
    id: string,
    format: 'srt' | 'ass',
    userId?: string,
  ): Promise<{ filename: string; content: string }> {
    const project = await this.findById(id, userId);
    const safeBaseName = project.title.replace(/[^\w\-. ]+/g, '_').trim() || 'subtitle';
    const activeCues = project.cues
      .filter((c) => !c.disabled)
      .map((c, idx) => ({ ...c, id: idx + 1 }));

    if (format === 'ass') {
      return {
        filename: `${safeBaseName}.ass`,
        content: buildAss(activeCues, { title: project.title }),
      };
    }

    return {
      filename: `${safeBaseName}.srt`,
      content: buildSrt(activeCues),
    };
  }
}
