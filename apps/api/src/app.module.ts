import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from './auth/auth.module';
import { DownloaderModule } from './downloader/downloader.module';
import { DubbingModule } from './dubbing/dubbing.module';
import { HealthController } from './health/health.controller';
import { OcrModule } from './ocr/ocr.module';
import { ProjectsModule } from './projects/projects.module';
import { SeriesModule } from './series/series.module';
import { SubtitlesModule } from './subtitles/subtitles.module';

function parseRedisConnection(redisUrl: string) {
  const url = new URL(redisUrl.trim());
  const isTls = url.protocol === 'rediss:';
  return {
    host: url.hostname,
    port: Number(url.port || '6379'),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(isTls ? { tls: {} } : {}),
    // Required by BullMQ v5 and prevents Upstash Serverless Redis ready-check disconnects
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config
          .get<string>('MONGODB_URI', 'mongodb://127.0.0.1:27017/zh_sub_studio')
          .trim(),
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: parseRedisConnection(
          config.get<string>('REDIS_URL', 'redis://127.0.0.1:6379'),
        ),
      }),
    }),
    SubtitlesModule,
    OcrModule,
    DubbingModule,
    DownloaderModule,
    AuthModule,
    SeriesModule,
    ProjectsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
