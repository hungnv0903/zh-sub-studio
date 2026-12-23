import { Module } from '@nestjs/common';
import { GeminiTranslatorService } from './gemini-translator.service';
import { GlossaryExtractorService } from './glossary-extractor.service';

@Module({
  providers: [GeminiTranslatorService, GlossaryExtractorService],
  exports: [GeminiTranslatorService, GlossaryExtractorService],
})
export class SubtitlesModule {}
