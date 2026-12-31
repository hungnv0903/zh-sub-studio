import { Module } from '@nestjs/common';
import { AsrService } from './asr.service';
import { SubtitleResegmenterService } from './subtitle-resegmenter.service';

@Module({
  providers: [AsrService, SubtitleResegmenterService],
  exports: [AsrService, SubtitleResegmenterService],
})
export class AsrModule {}
