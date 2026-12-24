import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { CreateSeriesDto, UpdateSeriesDto } from './dto/series.dto';
import { SeriesService } from './series.service';

@Controller('series')
@UseGuards(AuthGuard)
export class SeriesController {
  constructor(private readonly seriesService: SeriesService) {}

  @Post()
  create(@Body() dto: CreateSeriesDto, @Req() req: AuthenticatedRequest) {
    return this.seriesService.create(dto, req.user?.sub);
  }

  @Get()
  findAll(@Req() req: AuthenticatedRequest) {
    return this.seriesService.findAll(req.user?.sub);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.seriesService.findById(id, req.user?.sub);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSeriesDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.seriesService.update(id, dto, req.user?.sub);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.seriesService.remove(id, req.user?.sub);
  }
}
