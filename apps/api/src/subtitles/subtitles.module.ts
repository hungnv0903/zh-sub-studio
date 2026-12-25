import { Module } from '@nestjs/common';
import { FallbackTranslatorService } from './fallback-translator.service';
import { GeminiTranslatorService } from './gemini-translator.service';
import { GlossaryExtractorService } from './glossary-extractor.service';
import { InlineRewriteService } from './inline-rewrite.service';
import { YoutubeMetadataService } from './youtube-metadata.service';

@Module({
  providers: [
    GeminiTranslatorService,
    FallbackTranslatorService,
    GlossaryExtractorService,
    InlineRewriteService,
    YoutubeMetadataService,
  ],
  exports: [
    GeminiTranslatorService,
    FallbackTranslatorService,
    GlossaryExtractorService,
    InlineRewriteService,
    YoutubeMetadataService,
  ],
})
export class SubtitlesModule {}
