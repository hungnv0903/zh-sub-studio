import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  const corsOrigin = configService.get<string>('CORS_ORIGIN', 'http://localhost:3000');
  const port = Number(configService.get<string>('PORT', '4000'));

  app.enableCors({
    origin: corsOrigin,
    exposedHeaders: ['X-Dubbing-Voice', 'X-Dubbing-Preset', 'X-Dubbing-Provider'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  await app.listen(port);
  console.log(`[api] NestJS listening on http://localhost:${port}`);
}

void bootstrap();
