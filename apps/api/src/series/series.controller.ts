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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { CreateSeriesDto, UpdateSeriesDto } from './dto/series.dto';
import { SeriesService } from './series.service';

@ApiTags('Series')
@ApiBearerAuth('bearer')
@Controller('series')
@UseGuards(AuthGuard)
export class SeriesController {
  constructor(private readonly seriesService: SeriesService) {}

  @Post()
  @ApiOperation({ summary: 'Tạo bộ phim (Series) mới dùng chung Glossary & Xưng hô' })
  create(@Body() dto: CreateSeriesDto, @Req() req: AuthenticatedRequest) {
    return this.seriesService.create(dto, req.user?.sub);
  }

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách bộ phim của người dùng hiện tại' })
  findAll(@Req() req: AuthenticatedRequest) {
    return this.seriesService.findAll(req.user?.sub);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Xem chi tiết 1 bộ phim' })
  findOne(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.seriesService.findById(id, req.user?.sub);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật tên, thể loại, từ điển hoặc quy tắc xưng hô của bộ phim' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSeriesDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.seriesService.update(id, dto, req.user?.sub);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa 1 bộ phim' })
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.seriesService.remove(id, req.user?.sub);
  }
}
