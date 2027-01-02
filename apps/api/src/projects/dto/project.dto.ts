import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { GlossaryEntryDto, PronounRuleDto } from '../../series/dto/series.dto';
import type {
  SourceLanguage,
  TargetLanguage,
  TranslationPresetId,
} from '../../subtitles/subtitle.types';

const PRESET_IDS: TranslationPresetId[] = [
  'xianxia_costume',
  'modern_romance',
  'douyin_entertainment',
  'documentary_tech',
];

const SOURCE_LANGUAGES: SourceLanguage[] = ['zh', 'vi', 'en', 'auto'];
const TARGET_LANGUAGES: TargetLanguage[] = ['vi', 'en-US', 'none'];

export class UploadProjectDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  title?: string;

  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

  @IsOptional()
  @IsIn(SOURCE_LANGUAGES)
  sourceLanguage?: SourceLanguage;

  @IsOptional()
  @IsIn(TARGET_LANGUAGES)
  targetLanguage?: TargetLanguage;

  @IsOptional()
  @IsMongoId()
  seriesId?: string;

  @IsOptional()
  @IsIn(['fast', 'accurate', 'gemini'])
  asrEngine?: 'fast' | 'accurate' | 'gemini';
}

export class UpdateProjectMetaDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  title?: string;

  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

  @IsOptional()
  @IsIn(SOURCE_LANGUAGES)
  sourceLanguage?: SourceLanguage;

  @IsOptional()
  @IsIn(TARGET_LANGUAGES)
  targetLanguage?: TargetLanguage;

  @IsOptional()
  @IsMongoId()
  seriesId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GlossaryEntryDto)
  glossary?: GlossaryEntryDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PronounRuleDto)
  pronounRules?: PronounRuleDto[];

  @IsOptional()
  @IsObject()
  studioConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  youtubeMetadata?: Record<string, unknown>;
}

export class CueUpdateItemDto {
  @IsInt()
  @Min(1)
  id!: number;

  @IsString()
  vi!: string;

  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  startMs?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  endMs?: number;

  @IsOptional()
  @IsBoolean()
  disabled?: boolean;
}

export class UpdateCuesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CueUpdateItemDto)
  cues!: CueUpdateItemDto[];
}

export class FullCueItemDto {
  @IsInt()
  @Min(1)
  id!: number;

  @IsString()
  @IsNotEmpty()
  startTime!: string;

  @IsString()
  @IsNotEmpty()
  endTime!: string;

  @IsNumber()
  @Min(0)
  startMs!: number;

  @IsNumber()
  @Min(0)
  endMs!: number;

  @IsString()
  zh!: string;

  @IsOptional()
  @IsString()
  vi?: string;

  @IsOptional()
  @IsBoolean()
  disabled?: boolean;
}

export class ReplaceCuesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FullCueItemDto)
  cues!: FullCueItemDto[];
}

export class StartTranslationDto {
  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

  @IsOptional()
  @IsString()
  model?: string;
}

export class BatchTranslateDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsMongoId({ each: true })
  projectIds!: string[];

  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

  @IsOptional()
  @IsString()
  model?: string;
}

export class ExtractGlossaryDto {
  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxEntries?: number;

  @IsOptional()
  @IsString()
  model?: string;
}

export class RewriteCueDto {
  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

  @IsOptional()
  @IsString()
  model?: string;
}

export class GenerateYoutubeMetadataDto {
  @IsOptional()
  @IsIn(['shorts', 'long'])
  format?: 'shorts' | 'long';

  @IsOptional()
  @IsIn(['curiosity', 'storytelling', 'educational', 'entertainment'])
  tone?: 'curiosity' | 'storytelling' | 'educational' | 'entertainment';

  @IsOptional()
  @IsString()
  model?: string;
}

export class ResegmentProjectDto {
  @IsOptional()
  @IsString()
  model?: string;
}

export class AsrRangeDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  startOffsetMs!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  endOffsetMs?: number;

  @IsOptional()
  @IsIn(['fast', 'accurate', 'gemini'])
  engine?: 'fast' | 'accurate' | 'gemini';

  @IsOptional()
  @IsIn(['merge', 'replace'])
  mode?: 'merge' | 'replace';

  @IsOptional()
  @IsIn(SOURCE_LANGUAGES)
  sourceLanguage?: SourceLanguage;
}

export class TranscriptWordDto {
  @IsString()
  word!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  start!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  end!: number;
}

export class CreateFromTranscriptDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  title?: string;

  @IsOptional()
  @IsString()
  originalFilename?: string;

  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

  @IsOptional()
  @IsIn(SOURCE_LANGUAGES)
  sourceLanguage?: SourceLanguage;

  @IsOptional()
  @IsIn(TARGET_LANGUAGES)
  targetLanguage?: TargetLanguage;

  @IsOptional()
  @IsString()
  detectedLanguage?: string;

  @IsOptional()
  @IsMongoId()
  seriesId?: string;

  @IsOptional()
  @IsBoolean()
  runResegment?: boolean;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => TranscriptWordDto)
  words!: TranscriptWordDto[];
}
