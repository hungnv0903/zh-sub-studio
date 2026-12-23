import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import type { TranslationPresetId } from '../../subtitles/subtitle.types';

const PRESET_IDS: TranslationPresetId[] = [
  'xianxia_costume',
  'modern_romance',
  'douyin_entertainment',
  'documentary_tech',
];

export class GlossaryEntryDto {
  @IsString()
  @IsNotEmpty()
  source!: string;

  @IsString()
  @IsNotEmpty()
  target!: string;

  @IsOptional()
  @IsIn(['character', 'location', 'title', 'term'])
  category?: 'character' | 'location' | 'title' | 'term';

  @IsOptional()
  @IsString()
  note?: string;
}

export class PronounRuleDto {
  @IsString()
  @IsNotEmpty()
  speaker!: string;

  @IsString()
  @IsNotEmpty()
  listener!: string;

  @IsString()
  @IsNotEmpty()
  selfPronoun!: string;

  @IsString()
  @IsNotEmpty()
  addressPronoun!: string;
}

export class CreateSeriesDto {
  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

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
}

export class UpdateSeriesDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  title?: string;

  @IsOptional()
  @IsIn(PRESET_IDS)
  preset?: TranslationPresetId;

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
}
