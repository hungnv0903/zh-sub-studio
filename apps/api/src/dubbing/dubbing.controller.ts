import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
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
  @IsString()
  @IsNotEmpty()
  text!: string;

  @IsOptional()
  @IsString()
  voice?: string;

  @IsOptional()
  @IsInt()
  @Min(-50)
  @Max(50)
  ratePercent?: number;

  @IsOptional()
  @IsInt()
  @Min(-25)
  @Max(25)
  pitchHz?: number;

  @IsOptional()
  @IsBoolean()
  allowFallback?: boolean;
}

@Controller('dubbing')
@UseGuards(AuthGuard)
export class DubbingController {
  constructor(private readonly dubbingService: DubbingService) {}

  @Get('voices')
  listVoices() {
    return this.dubbingService.listVoices();
  }

  @Post('synthesize')
  async synthesize(@Body() dto: SynthesizeDto, @Res() res: Response) {
    try {
      const result = await this.dubbingService.synthesizeText({
        text: dto.text,
        voice: dto.voice,
        ratePercent: dto.ratePercent,
        pitchHz: dto.pitchHz,
        allowFallback: dto.allowFallback,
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
