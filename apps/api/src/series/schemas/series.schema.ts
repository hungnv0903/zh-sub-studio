import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import type {
  GlossaryEntry,
  PronounRule,
  TranslationPresetId,
} from '../../subtitles/subtitle.types';

export type SeriesDocument = HydratedDocument<Series>;

@Schema({ _id: false })
class GlossaryEntryDoc implements GlossaryEntry {
  @Prop({ required: true, trim: true })
  source!: string;

  @Prop({ required: true, trim: true })
  target!: string;

  @Prop({ type: String, enum: ['character', 'location', 'title', 'term'] })
  category?: GlossaryEntry['category'];

  @Prop({ trim: true })
  note?: string;
}

const GlossaryEntrySchema = SchemaFactory.createForClass(GlossaryEntryDoc);

@Schema({ _id: false })
class PronounRuleDoc implements PronounRule {
  @Prop({ required: true, trim: true })
  speaker!: string;

  @Prop({ required: true, trim: true })
  listener!: string;

  @Prop({ required: true, trim: true })
  selfPronoun!: string;

  @Prop({ required: true, trim: true })
  addressPronoun!: string;
}

const PronounRuleSchema = SchemaFactory.createForClass(PronounRuleDoc);

@Schema({ timestamps: true, collection: 'series' })
export class Series {
  @Prop({ type: String, index: true })
  userId?: string;

  @Prop({ required: true, trim: true })
  title!: string;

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

  @Prop({ type: [GlossaryEntrySchema], default: [] })
  glossary!: GlossaryEntry[];

  @Prop({ type: [PronounRuleSchema], default: [] })
  pronounRules!: PronounRule[];
}

export const SeriesSchema = SchemaFactory.createForClass(Series);
