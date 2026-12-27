import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiProduces,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { DubbingService } from './dubbing.service';

class SynthesizeDto {
  @ApiProperty({ example: 'Xin chào các bạn đến với BuSub' })
  @IsString()
  @IsNotEmpty()
  text!: string;

  @ApiPropertyOptional({
    example: 'google_vi_female',
    description:
      'Preset giọng đọc: google_vi_female, hoaimy_natural, hoaimy_review, namminh_warm, namminh_drama',
  })
  @IsOptional()
  @IsString()
  voice?: string;

  @ApiPropertyOptional({ example: 0, minimum: -50, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(-50)
  @Max(50)
  ratePercent?: number;

  @ApiPropertyOptional({ example: 0, minimum: -25, maximum: 25 })
  @IsOptional()
  @IsInt()
  @Min(-25)
  @Max(25)
  pitchHz?: number;

  @ApiPropertyOptional({
    example: true,
    description: 'Tự động dự phòng sang Google TTS miễn phí khi Edge-TTS tạm giới hạn',
  })
  @IsOptional()
  @IsBoolean()
  allowFallback?: boolean;
}

@ApiTags('Dubbing (AI TTS)')
@ApiBearerAuth('bearer')
@Controller('dubbing')
@UseGuards(AuthGuard)
export class DubbingController {
  constructor(private readonly dubbingService: DubbingService) {}

  @Get('voices')
  @ApiOperation({ summary: 'Lấy danh sách 5 giọng lồng tiếng AI tiếng Việt miễn phí' })
  listVoices() {
    return this.dubbingService.listVoices();
  }

  @Post('synthesize')
  @ApiOperation({
    summary: 'Tổng hợp 1 câu tiếng Việt thành file MP3 (ưu tiên Azure Speech F0 nếu cấu hình, tự dự phòng Edge-TTS)',
  })
  @ApiHeader({
    name: 'x-azure-speech-key',
    required: false,
    description: 'BYOK Microsoft Azure Speech API key (tùy chọn)',
  })
  @ApiHeader({
    name: 'x-azure-speech-region',
    required: false,
    description: 'Azure Speech region, VD: southeastasia (tùy chọn)',
  })
  @ApiProduces('audio/mpeg')
  async synthesize(
    @Body() dto: SynthesizeDto,
    @Headers('x-azure-speech-key') azureKey: string | undefined,
    @Headers('x-azure-speech-region') azureRegion: string | undefined,
    @Res() res: Response,
  ) {
    try {
      const result = await this.dubbingService.synthesizeText({
        text: dto.text,
        voice: dto.voice,
        ratePercent: dto.ratePercent,
        pitchHz: dto.pitchHz,
        allowFallback: dto.allowFallback,
        azureKey,
        azureRegion,
      });
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('X-Dubbing-Voice', result.voice);
      res.setHeader('X-Dubbing-Preset', result.presetId);
      res.setHeader('X-Dubbing-Provider', result.provider);
      res.send(result.buffer);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'TTS synthesis failed.';
      throw new BadRequestException(message);
    }
  }
}
