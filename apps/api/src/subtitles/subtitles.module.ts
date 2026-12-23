import { Module } from '@nestjs/common';
import { GeminiTranslatorService } from './gemini-translator.service';
import { GlossaryExtractorService } from './glossary-extractor.service';
import { InlineRewriteService } from './inline-rewrite.service';

@Module({
  providers: [
    GeminiTranslatorService,
    GlossaryExtractorService,
    InlineRewriteService,
  ],
  exports: [
    GeminiTranslatorService,
    GlossaryExtractorService,
    InlineRewriteService,
  ],
})
export class SubtitlesModule {}
