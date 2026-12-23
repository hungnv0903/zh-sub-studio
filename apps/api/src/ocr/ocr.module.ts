import { Module } from '@nestjs/common';
import { HardsubOcrService } from './hardsub-ocr.service';
import { OcrController } from './ocr.controller';

@Module({
  controllers: [OcrController],
  providers: [HardsubOcrService],
  exports: [HardsubOcrService],
})
export class OcrModule {}
