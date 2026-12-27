import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

function parseAllowedOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0);
}

function isOriginAllowed(origin: string, allowed: string[]): boolean {
  const normalized = origin.replace(/\/+$/, '');
  for (const rule of allowed) {
    if (rule === '*' || rule === normalized) return true;
    if (rule.includes('*')) {
      const escaped = rule
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[^/]+');
      if (new RegExp(`^${escaped}$`, 'i').test(normalized)) {
        return true;
      }
    }
  }
  return false;
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);

  const rawCors = configService.get<string>(
    'CORS_ORIGIN',
    'http://localhost:3000',
  );
  const allowedOrigins = parseAllowedOrigins(rawCors);
  const port = Number(configService.get<string>('PORT', '4000'));

  app.useBodyParser('json', { limit: '10mb' });
  app.useBodyParser('urlencoded', { limit: '10mb', extended: true });

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || isOriginAllowed(origin, allowedOrigins)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin "${origin}" is not allowed by CORS.`));
    },
    exposedHeaders: [
      'X-Dubbing-Voice',
      'X-Dubbing-Preset',
      'X-Dubbing-Provider',
      'Content-Length',
      'Content-Disposition',
    ],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('BuSub API — ZH-VN Video & Subtitle Studio')
    .setDescription(
      'REST & SSE API cho BuSub: Auth, Quản lý Dự án & Bộ phim (Series), ASR (Groq Whisper / Gemini), Dịch phụ đề ngữ cảnh (BullMQ), Lồng tiếng AI miễn phí (Edge-TTS / Google TTS), Hardsub OCR và Tạo SEO YouTube.',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Dán access token nhận được từ POST /auth/login hoặc POST /auth/register',
      },
      'bearer',
    )
    .build();

  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, swaggerDocument, {
    customSiteTitle: 'BuSub API Docs (Swagger)',
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      filter: true,
    },
  });

  await app.listen(port, '0.0.0.0');
  console.log(`[api] NestJS listening on http://0.0.0.0:${port}`);
  console.log(`[api] Swagger UI available at http://localhost:${port}/docs`);
}

void bootstrap();
