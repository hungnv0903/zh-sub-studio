import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './health/health.controller';
import { SubtitlesModule } from './subtitles/subtitles.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    SubtitlesModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
