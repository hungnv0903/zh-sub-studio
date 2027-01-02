import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Job } from 'bullmq';
import { Model } from 'mongoose';
import { Series, type SeriesDocument } from '../series/schemas/series.schema';
import { FallbackTranslatorService } from '../subtitles/fallback-translator.service';
import { GeminiTranslatorService } from '../subtitles/gemini-translator.service';
import { lintSubtitles } from '../subtitles/subtitle-linter';
import type {
  GlossaryEntry,
  PronounRule,
  TranslationPresetId,
} from '../subtitles/subtitle.types';
import { Project, type ProjectDocument } from './schemas/project.schema';
import { TranslationEventsService } from './translation.events';

export const TRANSLATION_QUEUE_NAME = 'translation';

export interface TranslationJobData {
  projectId: string;
  preset?: TranslationPresetId;
  model?: string;
}

function mergeGlossary(
  seriesEntries: GlossaryEntry[],
  projectEntries: GlossaryEntry[],
): GlossaryEntry[] {
  const map = new Map<string, GlossaryEntry>();
  for (const entry of seriesEntries) {
    map.set(entry.source, entry);
  }
  for (const entry of projectEntries) {
    map.set(entry.source, entry);
  }
  return Array.from(map.values());
}

function mergePronounRules(
  seriesRules: PronounRule[],
  projectRules: PronounRule[],
): PronounRule[] {
  const map = new Map<string, PronounRule>();
  for (const rule of seriesRules) {
    map.set(`${rule.speaker}=>${rule.listener}`, rule);
  }
  for (const rule of projectRules) {
    map.set(`${rule.speaker}=>${rule.listener}`, rule);
  }
  return Array.from(map.values());
}

@Processor(TRANSLATION_QUEUE_NAME, { concurrency: 1, lockDuration: 120_000 })
export class TranslationProcessor extends WorkerHost {
  private readonly logger = new Logger(TranslationProcessor.name);

  constructor(
    @InjectModel(Project.name)
    private readonly projectModel: Model<ProjectDocument>,
    @InjectModel(Series.name)
    private readonly seriesModel: Model<SeriesDocument>,
    private readonly translator: GeminiTranslatorService,
    private readonly fallbackTranslator: FallbackTranslatorService,
    private readonly eventsService: TranslationEventsService,
  ) {
    super();
  }

  async process(job: Job<TranslationJobData>): Promise<void> {
    const jobId = job.id ? String(job.id) : '';
    const { projectId, preset: presetOverride, model } = job.data;
    const byokApiKey = jobId
      ? this.eventsService.consumeEphemeralKey(jobId)
      : undefined;

    const project = await this.projectModel.findById(projectId).lean().exec();
    if (!project) {
      this.logger.warn(`Project "${projectId}" no longer exists for job ${jobId}`);
      return;
    }

    let seriesGlossary: GlossaryEntry[] = [];
    let seriesPronouns: PronounRule[] = [];
    if (project.seriesId) {
      const series = await this.seriesModel.findById(project.seriesId).lean().exec();
      if (series) {
        seriesGlossary = series.glossary;
        seriesPronouns = series.pronounRules;
      }
    }

    const effectivePreset = presetOverride ?? project.preset;
    const glossary = mergeGlossary(seriesGlossary, project.glossary);
    const pronounRules = mergePronounRules(seriesPronouns, project.pronounRules);

    await this.projectModel
      .findByIdAndUpdate(projectId, {
        $set: {
          status: 'translating',
          preset: effectivePreset,
          completedChunks: 0,
        },
        $unset: { errorMessage: 1 },
      })
      .exec();

    this.eventsService.emit({
      projectId,
      jobId,
      status: 'translating',
      completedChunks: 0,
      totalChunks: project.totalChunks,
      percent: 0,
    });

    const activeCuesToTranslate = project.cues.filter((c) => !c.disabled);
    const sourceLanguage = project.sourceLanguage ?? 'zh';
    const targetLanguage = project.targetLanguage ?? 'vi';
    let latestCompletedChunks = 0;

    try {
      let result;
      try {
        result = await this.translator.translateSubtitles(activeCuesToTranslate, {
          preset: effectivePreset,
          sourceLanguage,
          targetLanguage,
          videoTitle: project.title,
          sourceFormat: project.sourceFormat,
          glossary,
          pronounRules,
          model,
          apiKey: byokApiKey,
          onChunkTranslated: async ({ completedChunks, totalChunks, translatedMap }) => {
            latestCompletedChunks = completedChunks;
            const partialCues = project.cues.map((cue) => {
              if (cue.disabled) return cue;
              const translatedVi = translatedMap.get(cue.id);
              return translatedVi !== undefined ? { ...cue, vi: translatedVi } : cue;
            });
            await this.projectModel
              .findByIdAndUpdate(projectId, {
                $set: {
                  cues: partialCues,
                  completedChunks,
                  totalChunks,
                },
              })
              .exec();
          },
          onChunkProgress: (completed, total) => {
            const percent = total > 0 ? Math.round((completed / total) * 100) : 100;
            this.eventsService.emit({
              projectId,
              jobId,
              status: 'translating',
              completedChunks: completed,
              totalChunks: total,
              percent,
            });
          },
        });
      } catch (primaryError: unknown) {
        if (!this.fallbackTranslator.hasAvailableFallback()) {
          throw primaryError;
        }
        const reason =
          primaryError instanceof Error ? primaryError.message : 'primary failed';
        this.logger.warn(
          `Gemini failed for project ${projectId} (${reason}); falling back to OpenRouter.`,
        );
        result = await this.fallbackTranslator.translateWithOpenRouter(
          activeCuesToTranslate,
          {
            preset: effectivePreset,
            sourceLanguage,
            targetLanguage,
            glossary,
            pronounRules,
            onChunkProgress: (completed, total) => {
              const percent = total > 0 ? Math.round((completed / total) * 100) : 100;
              this.eventsService.emit({
                projectId,
                jobId,
                status: 'translating',
                completedChunks: completed,
                totalChunks: total,
                percent,
              });
            },
          },
        );
      }

      const translatedById = new Map(result.cues.map((c) => [c.id, c]));
      const mergedCues = project.cues.map((cue) => {
        if (cue.disabled) return cue;
        const translated = translatedById.get(cue.id);
        return translated ? { ...cue, vi: translated.vi } : cue;
      });
      const lintIssues = lintSubtitles(mergedCues, {
        allowHanzi: targetLanguage === 'none',
      });

      await this.projectModel
        .findByIdAndUpdate(projectId, {
          $set: {
            status: 'completed',
            cues: mergedCues,
            lintIssues,
            missingIds: result.missingIds,
            completedChunks: result.chunkCount,
            totalChunks: result.chunkCount,
          },
          $unset: { errorMessage: 1 },
        })
        .exec();

      this.eventsService.emit({
        projectId,
        jobId,
        status: 'completed',
        completedChunks: result.chunkCount,
        totalChunks: result.chunkCount,
        percent: 100,
        missingIds: result.missingIds,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Translation job failed.';
      this.logger.error(`Translation failed for project ${projectId}: ${message}`);

      await this.projectModel
        .findByIdAndUpdate(projectId, {
          $set: {
            status: 'failed',
            completedChunks: latestCompletedChunks,
            errorMessage: message,
          },
        })
        .exec();

      this.eventsService.emit({
        projectId,
        jobId,
        status: 'failed',
        completedChunks: latestCompletedChunks,
        totalChunks: project.totalChunks,
        percent:
          project.totalChunks > 0
            ? Math.round((latestCompletedChunks / project.totalChunks) * 100)
            : 0,
        errorMessage: message,
      });

      throw error;
    }
  }
}
