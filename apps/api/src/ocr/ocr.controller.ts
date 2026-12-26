import { BadRequestException, Body, Controller, Headers, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { HardsubOcrService } from './hardsub-ocr.service';

class OcrFrameDto {
  @IsInt()
  @Min(0)
  timestampMs!: number;

  @IsString()
  @IsNotEmpty()
  imageBase64!: string;

  @IsOptional()
  @IsString()
  mimeType?: string;
}

class ExtractOcrDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(120)
  @ValidateNested({ each: true })
  @Type(() => OcrFrameDto)
  frames!: OcrFrameDto[];

  @IsOptional()
  @IsInt()
  @Min(200)
  intervalMs?: number;

  @IsOptional()
  @IsString()
  model?: string;
}

@ApiTags('OCR (Hardsub Vision)')
@ApiBearerAuth('bearer')
@Controller('ocr')
@UseGuards(AuthGuard)
export class OcrController {
  constructor(private readonly ocrService: HardsubOcrService) {}

  @Post('extract-frames')
  @ApiOperation({
    summary: 'Trích xuất phụ đề cứng (hardsub) tiếng Trung từ chuỗi ảnh crop bằng Gemini Vision',
  })
  @ApiHeader({
    name: 'x-gemini-api-key',
    required: false,
    description: 'BYOK Gemini API key (tùy chọn, mặc định dùng key server)',
  })
  async extractFrames(
    @Body() dto: ExtractOcrDto,
    @Headers('x-gemini-api-key') geminiApiKey?: string,
  ) {
    try {
      const cues = await this.ocrService.extractFromFrames({
        frames: dto.frames,
        intervalMs: dto.intervalMs,
        apiKey: geminiApiKey,
        model: dto.model,
      });
      return { cues };
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Hardsub OCR failed.';
      throw new BadRequestException(message);
    }
  }
}
