import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DownloaderController } from './downloader.controller';
import { DownloaderService } from './downloader.service';

@Module({
  imports: [AuthModule],
  controllers: [DownloaderController],
  providers: [DownloaderService],
  exports: [DownloaderService],
})
export class DownloaderModule {}
