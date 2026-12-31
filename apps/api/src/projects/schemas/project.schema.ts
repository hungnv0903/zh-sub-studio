import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import type {
  GlossaryEntry,
  LintIssue,
  PronounRule,
  SourceLanguage,
  SubtitleCue,
  TargetLanguage,
  TranslationPresetId,
} from '../../subtitles/subtitle.types';

export type ProjectDocument = HydratedDocument<Project>;

export type ProjectStatus =
  | 'draft'
  | 'queued'
  | 'translating'
  | 'completed'
  | 'failed';

@Schema({ _id: false })
class SubtitleCueDoc implements SubtitleCue {
  @Prop({ required: true })
  id!: number;

  @Prop({ required: true })
  startTime!: string;

  @Prop({ required: true })
  endTime!: string;

  @Prop({ required: true })
  startMs!: number;

  @Prop({ required: true })
  endMs!: number;

  @Prop({ required: true, default: '' })
  zh!: string;

  @Prop()
  vi?: string;

  @Prop({ default: false })
  disabled?: boolean;
}

const SubtitleCueSchema = SchemaFactory.createForClass(SubtitleCueDoc);

@Schema({ _id: false })
class LintIssueDoc implements LintIssue {
  @Prop({ required: true })
  cueId!: number;

  @Prop({
    type: String,
    required: true,
    enum: ['LINE_TOO_LONG', 'CPS_TOO_HIGH', 'TIMESTAMP_OVERLAP', 'UNTRANSLATED_HANZI'],
  })
  code!: LintIssue['code'];

  @Prop({ type: String, required: true, enum: ['warning', 'error'] })
  severity!: LintIssue['severity'];

  @Prop({ required: true })
  message!: string;

  @Prop()
  value?: number;

  @Prop()
  limit?: number;
}

const LintIssueSchema = SchemaFactory.createForClass(LintIssueDoc);

@Schema({ _id: false })
class ProjectGlossaryDoc implements GlossaryEntry {
  @Prop({ required: true, trim: true })
  source!: string;

  @Prop({ required: true, trim: true })
  target!: string;

  @Prop({ type: String, enum: ['character', 'location', 'title', 'term'] })
  category?: GlossaryEntry['category'];

  @Prop({ trim: true })
  note?: string;
}

const ProjectGlossarySchema = SchemaFactory.createForClass(ProjectGlossaryDoc);

@Schema({ _id: false })
class ProjectPronounRuleDoc implements PronounRule {
  @Prop({ required: true, trim: true })
  speaker!: string;

  @Prop({ required: true, trim: true })
  listener!: string;

  @Prop({ required: true, trim: true })
  selfPronoun!: string;

  @Prop({ required: true, trim: true })
  addressPronoun!: string;
}

const ProjectPronounRuleSchema = SchemaFactory.createForClass(ProjectPronounRuleDoc);

@Schema({ timestamps: true, collection: 'projects' })
export class Project {
  @Prop({ type: String, index: true })
  userId?: string;

  @Prop({ required: true, trim: true })
  title!: string;

  @Prop({ type: Types.ObjectId, ref: 'Series' })
  seriesId?: Types.ObjectId;

  @Prop({ required: true })
  originalFilename!: string;

  @Prop({ type: String, required: true, enum: ['srt', 'ass', 'asr'] })
  sourceFormat!: 'srt' | 'ass' | 'asr';

  @Prop({ required: true, default: 'utf-8' })
  encoding!: string;

  @Prop({
    type: String,
    required: true,
    enum: ['zh', 'vi', 'en', 'auto'],
    default: 'zh',
  })
  sourceLanguage!: SourceLanguage;

  @Prop({
    type: String,
    required: true,
    enum: ['vi', 'en-US', 'none'],
    default: 'vi',
  })
  targetLanguage!: TargetLanguage;

  @Prop({
    type: String,
    required: true,
    enum: [
      'xianxia_costume',
      'modern_romance',
      'douyin_entertainment',
      'documentary_tech',
    ],
    default: 'xianxia_costume',
  })
  preset!: TranslationPresetId;

  @Prop({
    type: String,
    required: true,
    enum: ['draft', 'queued', 'translating', 'completed', 'failed'],
    default: 'draft',
  })
  status!: ProjectStatus;

  @Prop({ type: [SubtitleCueSchema], default: [] })
  cues!: SubtitleCue[];

  @Prop({ type: [ProjectGlossarySchema], default: [] })
  glossary!: GlossaryEntry[];

  @Prop({ type: [ProjectPronounRuleSchema], default: [] })
  pronounRules!: PronounRule[];

  @Prop({ type: [LintIssueSchema], default: [] })
  lintIssues!: LintIssue[];

  @Prop({ type: [Number], default: [] })
  missingIds!: number[];

  @Prop({ default: 0 })
  completedChunks!: number;

  @Prop({ default: 0 })
  totalChunks!: number;

  @Prop({ type: Object })
  studioConfig?: Record<string, unknown>;

  @Prop({ type: Object })
  youtubeMetadata?: Record<string, unknown>;

  @Prop()
  lastJobId?: string;

  @Prop()
  errorMessage?: string;
}

export const ProjectSchema = SchemaFactory.createForClass(Project);
