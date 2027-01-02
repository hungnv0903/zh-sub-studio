import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Model, Types } from 'mongoose';
import {
  mergeRangeCues,
  normalizeClientTranscriptWords,
} from '../asr/asr-normalizer';
import { AsrService } from '../asr/asr.service';
import { SubtitleResegmenterService } from '../asr/subtitle-resegmenter.service';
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
import { Project, type ProjectDocument } from './schemas/project.schema';
import { TranslationEventsService } from './translation.events';
import {
  TRANSLATION_QUEUE_NAME,
  type TranslationJobData,
} from './translation.processor';

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);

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
    private readonly subtitleResegmenter: SubtitleResegmenterService,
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

    const sourceLanguage = dto.sourceLanguage ?? 'zh';
    const targetLanguage = dto.targetLanguage ?? 'vi';
    const isSameLanguageCaption = targetLanguage === 'none';
    const initialCues = isSameLanguageCaption
      ? parsed.cues.map((cue) => ({ ...cue, vi: cue.vi ?? cue.zh }))
      : parsed.cues;
    const totalChunks = Math.ceil(initialCues.length / DEFAULT_CHUNK_SIZE);
    const lintIssues = lintSubtitles(initialCues, {
      allowHanzi: isSameLanguageCaption,
    });
    const defaultTitle = file.originalname.replace(/\.(srt|ass)$/i, '');

    return this.projectModel.create({
      userId,
      title: dto.title?.trim() || defaultTitle,
      seriesId: seriesObjectId,
      originalFilename: file.originalname,
      sourceFormat,
      encoding: parsed.encoding,
      sourceLanguage,
      targetLanguage,
      preset: seriesPreset ?? 'xianxia_costume',
      status: isSameLanguageCaption ? 'completed' : 'draft',
      cues: initialCues,
      glossary: seriesGlossary,
      pronounRules: seriesPronouns,
      lintIssues,
      missingIds: [],
      completedChunks: isSameLanguageCaption ? totalChunks : 0,
      totalChunks,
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

    const sourceLanguage = dto.sourceLanguage ?? 'zh';
    const targetLanguage = dto.targetLanguage ?? 'vi';
    const isSameLanguageCaption = targetLanguage === 'none';

    const asrStartedAt = Date.now();
    let asrResult;
    try {
      asrResult = await this.asrService.transcribeAudio({
        buffer: file.buffer,
        filename: file.originalname,
        mimeType: file.mimetype || 'audio/mpeg',
        language: sourceLanguage,
        engine: dto.asrEngine ?? 'accurate',
        apiKey: groqApiKey,
        geminiApiKey,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'ASR transcription failed.';
      throw new BadRequestException(message);
    }
    const asrElapsedMs = Date.now() - asrStartedAt;

    if (asrResult.cues.length === 0) {
      throw new BadRequestException('No speech detected in audio track.');
    }

    // Layer 3: Fast parallel AI Semantic Re-Segmentation using Flash-Lite & strict time budget
    // (automatically fails fast to Layer 2 smart lookback cues if no key, 429 quota, or timeout)
    const resegStartedAt = Date.now();
    const resegmented = await this.subtitleResegmenter.resegment({
      cues: asrResult.cues,
      words: asrResult.words,
      sourceLanguage:
        sourceLanguage === 'auto' && asrResult.detectedLanguage
          ? asrResult.detectedLanguage
          : sourceLanguage,
      apiKey: geminiApiKey,
      perBlockTimeoutMs: 10_000,
      totalTimeoutMs: 18_000,
      maxRetries: 0,
      concurrency: 3,
    });
    const resegElapsedMs = Date.now() - resegStartedAt;
    this.logger.log(
      `createFromAudio pipeline: ASR=${asrElapsedMs}ms (${asrResult.provider}/${asrResult.model}, cues=${asrResult.cues.length}) + Resegment=${resegElapsedMs}ms (applied=${resegmented.applied}, finalCues=${resegmented.cues.length})`,
    );

    const finalCues = isSameLanguageCaption
      ? resegmented.cues.map((cue) => ({ ...cue, vi: cue.zh }))
      : resegmented.cues;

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

    const totalChunks = Math.ceil(finalCues.length / DEFAULT_CHUNK_SIZE);
    const lintIssues = lintSubtitles(finalCues, {
      allowHanzi: isSameLanguageCaption,
    });
    const defaultTitle = file.originalname.replace(/\.(mp3|ogg|wav|m4a|flac|opus|webm)$/i, '');

    return this.projectModel.create({
      userId,
      title: dto.title?.trim() || defaultTitle,
      seriesId: seriesObjectId,
      originalFilename: file.originalname,
      sourceFormat: 'asr',
      encoding: 'utf-8',
      sourceLanguage,
      targetLanguage,
      preset: seriesPreset ?? 'xianxia_costume',
      status: isSameLanguageCaption ? 'completed' : 'draft',
      cues: finalCues,
      glossary: seriesGlossary,
      pronounRules: seriesPronouns,
      lintIssues,
      missingIds: [],
      completedChunks: isSameLanguageCaption ? totalChunks : 0,
      totalChunks,
    });
  }

  async createFromTranscript(
    dto: CreateFromTranscriptDto,
    geminiApiKey?: string,
    userId?: string,
  ): Promise<ProjectDocument> {
    if (!Array.isArray(dto.words) || dto.words.length === 0) {
      throw new BadRequestException('No speech words detected in transcript.');
    }

    const sourceLanguage = dto.sourceLanguage ?? 'zh';
    const targetLanguage = dto.targetLanguage ?? 'vi';
    const isSameLanguageCaption = targetLanguage === 'none';
    const effectiveLang =
      sourceLanguage === 'auto' && dto.detectedLanguage?.trim()
        ? dto.detectedLanguage.trim()
        : sourceLanguage;

    const normalized = normalizeClientTranscriptWords(dto.words, {
      language: effectiveLang,
      sameLanguageCaption: false,
    });

    if (normalized.cues.length === 0) {
      throw new BadRequestException('No speech words detected in transcript.');
    }

    let finalRawCues = normalized.cues;
    if (dto.runResegment) {
      const resegmented = await this.subtitleResegmenter.resegment({
        cues: normalized.cues,
        words: normalized.words,
        sourceLanguage: effectiveLang,
        apiKey: geminiApiKey,
        perBlockTimeoutMs: 10_000,
        totalTimeoutMs: 18_000,
        maxRetries: 0,
        concurrency: 3,
      });
      finalRawCues = resegmented.cues;
    }

    const finalCues = isSameLanguageCaption
      ? finalRawCues.map((cue) => ({ ...cue, vi: cue.zh }))
      : finalRawCues;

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

    const totalChunks = Math.ceil(finalCues.length / DEFAULT_CHUNK_SIZE);
    const lintIssues = lintSubtitles(finalCues, {
      allowHanzi: isSameLanguageCaption,
    });
    const rawFilename = dto.originalFilename?.trim() || 'tinyasr-local.mp4';
    const defaultTitle = rawFilename.replace(/\.[^.]+$/, '') || 'Untitled';

    this.logger.log(
      `createFromTranscript (client-side TinyASR): words=${normalized.words.length} -> cues=${finalCues.length} (lang=${effectiveLang}->${targetLanguage})`,
    );

    return this.projectModel.create({
      userId,
      title: dto.title?.trim() || defaultTitle,
      seriesId: seriesObjectId,
      originalFilename: rawFilename,
      sourceFormat: 'asr',
      encoding: 'utf-8',
      sourceLanguage,
      targetLanguage,
      preset: seriesPreset ?? 'xianxia_costume',
      status: isSameLanguageCaption ? 'completed' : 'draft',
      cues: finalCues,
      glossary: seriesGlossary,
      pronounRules: seriesPronouns,
      lintIssues,
      missingIds: [],
      completedChunks: isSameLanguageCaption ? totalChunks : 0,
      totalChunks,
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
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    const project = await this.projectModel.findById(id).exec();
    if (!project || (userId && project.userId !== userId)) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    return project;
  }

  private handlePersistenceError(context: string, error: unknown): never {
    const errName =
      typeof error === 'object' && error !== null && 'name' in error
        ? String((error as { name?: unknown }).name)
        : '';
    const errMsg = error instanceof Error ? error.message : String(error);
    this.logger.error(`${context} failed (${errName || 'Error'}): ${errMsg}`);
    if (errName === 'ValidationError' || errName === 'CastError') {
      throw new BadRequestException(`Dữ liệu không hợp lệ khi lưu: ${errMsg}`);
    }
    throw error;
  }

  async updateMeta(
    id: string,
    dto: UpdateProjectMetaDto,
    userId?: string,
  ): Promise<ProjectDocument> {
    const existing = await this.findById(id, userId);
    const update: Record<string, unknown> = {};
    if (dto.title !== undefined) update.title = dto.title;
    if (dto.preset !== undefined) update.preset = dto.preset;
    if (dto.sourceLanguage !== undefined) {
      update.sourceLanguage = dto.sourceLanguage;
    }
    if (dto.targetLanguage !== undefined) {
      update.targetLanguage = dto.targetLanguage;
      update.lintIssues = lintSubtitles(existing.cues, {
        allowHanzi: dto.targetLanguage === 'none',
      });
    }
    if (dto.glossary !== undefined) update.glossary = dto.glossary;
    if (dto.pronounRules !== undefined) update.pronounRules = dto.pronounRules;
    if (dto.studioConfig !== undefined) update.studioConfig = dto.studioConfig;
    if (dto.youtubeMetadata !== undefined) {
      update.youtubeMetadata = dto.youtubeMetadata;
    }
    if (dto.seriesId !== undefined) {
      if (!Types.ObjectId.isValid(dto.seriesId)) {
        throw new NotFoundException(`Series "${dto.seriesId}" not found.`);
      }
      const series = await this.seriesModel.findById(dto.seriesId).exec();
      if (!series || (userId && series.userId !== userId)) {
        throw new NotFoundException(`Series "${dto.seriesId}" not found.`);
      }
      update.seriesId = series._id;
    }

    let updated: ProjectDocument | null;
    try {
      updated = await this.projectModel
        .findByIdAndUpdate(id, { $set: update }, { new: true, runValidators: true })
        .exec();
    } catch (error: unknown) {
      this.handlePersistenceError(`updateMeta(${id})`, error);
    }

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
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    const project = await this.projectModel.findById(id).lean().exec();
    if (!project || (userId && project.userId !== userId)) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    const updateMap = new Map(dto.cues.map((item) => [item.id, item]));

    const nextCues = project.cues.map((cue) => {
      const patch = updateMap.get(cue.id);
      if (!patch) {
        return {
          id: cue.id,
          startTime: cue.startTime,
          endTime: cue.endTime,
          startMs: cue.startMs,
          endMs: cue.endMs,
          zh: cue.zh ?? '',
          vi: typeof cue.vi === 'string' ? cue.vi : undefined,
          disabled: Boolean(cue.disabled),
        };
      }
      return {
        id: cue.id,
        startTime: patch.startTime ?? cue.startTime,
        endTime: patch.endTime ?? cue.endTime,
        startMs: patch.startMs ?? cue.startMs,
        endMs: patch.endMs ?? cue.endMs,
        zh: cue.zh ?? '',
        vi: patch.vi,
        disabled: patch.disabled !== undefined ? patch.disabled : Boolean(cue.disabled),
      };
    });

    const lintIssues = lintSubtitles(nextCues, {
      allowHanzi: project.targetLanguage === 'none',
    });
    let updated: ProjectDocument | null;
    try {
      updated = await this.projectModel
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
    } catch (error: unknown) {
      this.handlePersistenceError(`updateCues(${id})`, error);
    }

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
    const project = await this.findById(id, userId);
    const normalizedCues = dto.cues.map((cue, idx) => ({
      id: cue.id ?? idx + 1,
      startTime: cue.startTime,
      endTime: cue.endTime,
      startMs: cue.startMs,
      endMs: cue.endMs,
      zh: cue.zh ?? '',
      ...(typeof cue.vi === 'string' ? { vi: cue.vi } : {}),
      disabled: Boolean(cue.disabled),
    }));
    const lintIssues = lintSubtitles(normalizedCues, {
      allowHanzi: project.targetLanguage === 'none',
    });
    let updated: ProjectDocument | null;
    try {
      updated = await this.projectModel
        .findByIdAndUpdate(
          id,
          {
            $set: {
              cues: normalizedCues,
              lintIssues,
              totalChunks: Math.ceil(normalizedCues.length / DEFAULT_CHUNK_SIZE),
            },
          },
          { new: true, runValidators: true },
        )
        .exec();
    } catch (error: unknown) {
      this.handlePersistenceError(`replaceCues(${id})`, error);
    }

    if (!updated) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }
    return updated;
  }

  async resegmentCues(
    id: string,
    dto: ResegmentProjectDto,
    byokApiKey?: string,
    userId?: string,
  ): Promise<{
    project: ProjectDocument;
    applied: boolean;
    beforeCount: number;
    afterCount: number;
  }> {
    const project = await this.findById(id, userId);
    const beforeCount = project.cues.length;
    if (beforeCount === 0) {
      return { project, applied: false, beforeCount: 0, afterCount: 0 };
    }

    const result = await this.subtitleResegmenter.resegment({
      cues: project.cues.map((c) => ({
        id: c.id,
        startTime: c.startTime,
        endTime: c.endTime,
        startMs: c.startMs,
        endMs: c.endMs,
        zh: c.zh,
        vi: c.vi,
        disabled: c.disabled,
      })),
      sourceLanguage: project.sourceLanguage ?? 'zh',
      apiKey: byokApiKey,
      model: dto.model,
      perBlockTimeoutMs: 15_000,
      totalTimeoutMs: 60_000,
      maxRetries: 0,
      concurrency: 3,
    });

    if (!result.applied) {
      return {
        project,
        applied: false,
        beforeCount,
        afterCount: beforeCount,
      };
    }

    const isSameLanguageCaption = project.targetLanguage === 'none';
    const nextCues = isSameLanguageCaption
      ? result.cues.map((c) => ({ ...c, vi: c.zh }))
      : result.cues;
    const totalChunks = Math.ceil(nextCues.length / DEFAULT_CHUNK_SIZE);
    const lintIssues = lintSubtitles(nextCues, {
      allowHanzi: isSameLanguageCaption,
    });

    const updated = await this.projectModel
      .findByIdAndUpdate(
        id,
        {
          $set: {
            cues: nextCues,
            lintIssues,
            totalChunks,
            completedChunks: isSameLanguageCaption ? totalChunks : 0,
            status: isSameLanguageCaption ? 'completed' : 'draft',
            missingIds: [],
          },
        },
        { new: true },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }

    return {
      project: updated,
      applied: true,
      beforeCount,
      afterCount: nextCues.length,
    };
  }

  async rescueAudioRange(
    id: string,
    file: Express.Multer.File,
    dto: AsrRangeDto,
    groqApiKey?: string,
    geminiApiKey?: string,
    userId?: string,
  ): Promise<{
    project: ProjectDocument;
    addedCount: number;
    provider: 'groq' | 'gemini';
    model: string;
  }> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Compressed audio range slice is required.');
    }

    const project = await this.findById(id, userId);
    const sourceLanguage = dto.sourceLanguage ?? project.sourceLanguage ?? 'zh';
    const engine = dto.engine ?? 'accurate';
    const mode = dto.mode ?? 'merge';
    const startOffsetMs = Math.max(0, Math.round(dto.startOffsetMs ?? 0));
    const endOffsetMs =
      typeof dto.endOffsetMs === 'number' && dto.endOffsetMs > startOffsetMs
        ? Math.round(dto.endOffsetMs)
        : undefined;

    const startedAt = Date.now();
    let asrResult;
    try {
      asrResult = await this.asrService.transcribeAudio({
        buffer: file.buffer,
        filename: file.originalname || 'range.mp3',
        mimeType: file.mimetype || 'audio/mpeg',
        language: sourceLanguage,
        engine,
        apiKey: groqApiKey,
        geminiApiKey,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Range ASR transcription failed.';
      throw new BadRequestException(message);
    }

    if (asrResult.cues.length === 0) {
      this.logger.log(
        `rescueAudioRange(${id}): 0 speech cues detected in [${startOffsetMs}..${endOffsetMs ?? 'end'}ms] via ${asrResult.provider}/${asrResult.model} (${Date.now() - startedAt}ms)`,
      );
      return {
        project,
        addedCount: 0,
        provider: asrResult.provider,
        model: asrResult.model,
      };
    }

    const resegmented = await this.subtitleResegmenter.resegment({
      cues: asrResult.cues,
      words: asrResult.words,
      sourceLanguage:
        sourceLanguage === 'auto' && asrResult.detectedLanguage
          ? asrResult.detectedLanguage
          : sourceLanguage,
      apiKey: geminiApiKey,
      perBlockTimeoutMs: 8_000,
      totalTimeoutMs: 12_000,
      maxRetries: 0,
      concurrency: 3,
    });

    const isSameLanguageCaption = project.targetLanguage === 'none';
    const rescuedCues = isSameLanguageCaption
      ? resegmented.cues.map((c) => ({ ...c, vi: c.zh }))
      : resegmented.cues;

    const existingPlain = project.cues.map((c) => ({
      id: c.id,
      startTime: c.startTime,
      endTime: c.endTime,
      startMs: c.startMs,
      endMs: c.endMs,
      zh: c.zh,
      vi: c.vi,
      disabled: c.disabled,
    }));

    const merged = mergeRangeCues({
      existingCues: existingPlain,
      rescuedCues,
      startOffsetMs,
      endOffsetMs,
      mode,
    });

    if (merged.addedCount === 0) {
      this.logger.log(
        `rescueAudioRange(${id}): detected ${rescuedCues.length} cues but all overlapped existing cues (${Date.now() - startedAt}ms)`,
      );
      return {
        project,
        addedCount: 0,
        provider: asrResult.provider,
        model: asrResult.model,
      };
    }

    const totalChunks = Math.ceil(merged.cues.length / DEFAULT_CHUNK_SIZE);
    const lintIssues = lintSubtitles(merged.cues, {
      allowHanzi: isSameLanguageCaption,
    });

    const updated = await this.projectModel
      .findByIdAndUpdate(
        id,
        {
          $set: {
            cues: merged.cues,
            lintIssues,
            totalChunks,
          },
        },
        { new: true },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException(`Project "${id}" not found.`);
    }

    this.logger.log(
      `rescueAudioRange(${id}): merged +${merged.addedCount} cues in [${startOffsetMs}..${endOffsetMs ?? 'end'}ms] via ${asrResult.provider}/${asrResult.model} in ${Date.now() - startedAt}ms`,
    );

    return {
      project: updated,
      addedCount: merged.addedCount,
      provider: asrResult.provider,
      model: asrResult.model,
    };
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
        sourceLanguage: project.sourceLanguage ?? 'zh',
        targetLanguage: project.targetLanguage ?? 'vi',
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
    if (project.targetLanguage === 'none') {
      throw new BadRequestException(
        'Dự án đang ở chế độ Tạo phụ đề gốc (không dịch). Hãy chuyển ngôn ngữ đích sang Tiếng Việt hoặc Tiếng Anh-Mỹ nếu muốn dịch.',
      );
    }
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
        sourceLanguage: project.sourceLanguage ?? 'zh',
        targetLanguage: project.targetLanguage ?? 'vi',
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
          sourceLanguage: project.sourceLanguage ?? 'zh',
          targetLanguage: project.targetLanguage ?? 'vi',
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
