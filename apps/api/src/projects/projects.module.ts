import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AsrModule } from '../asr/asr.module';
import { Series, SeriesSchema } from '../series/schemas/series.schema';
import { SubtitlesModule } from '../subtitles/subtitles.module';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { Project, ProjectSchema } from './schemas/project.schema';
import { TranslationEventsService } from './translation.events';
import {
  TRANSLATION_QUEUE_NAME,
  TranslationProcessor,
} from './translation.processor';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Project.name, schema: ProjectSchema },
      { name: Series.name, schema: SeriesSchema },
    ]),
    BullModule.registerQueue({ name: TRANSLATION_QUEUE_NAME }),
    SubtitlesModule,
    AsrModule,
  ],
  controllers: [ProjectsController],
  providers: [ProjectsService, TranslationEventsService, TranslationProcessor],
})
export class ProjectsModule {}
