import { Module } from '@nestjs/common';
import { FallbackTranslatorService } from './fallback-translator.service';
import { GeminiTranslatorService } from './gemini-translator.service';
import { GlossaryExtractorService } from './glossary-extractor.service';
import { InlineRewriteService } from './inline-rewrite.service';

@Module({
  providers: [
    GeminiTranslatorService,
    FallbackTranslatorService,
    GlossaryExtractorService,
    InlineRewriteService,
  ],
  exports: [
    GeminiTranslatorService,
    FallbackTranslatorService,
    GlossaryExtractorService,
    InlineRewriteService,
  ],
})
export class SubtitlesModule {}
