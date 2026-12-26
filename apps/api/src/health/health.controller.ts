import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({ summary: 'Kiểm tra trạng thái hoạt động của API' })
  getHealth() {
    return {
      status: 'ok',
      service: 'zh-sub-studio-api',
      framework: 'nestjs',
      timestamp: new Date().toISOString(),
    };
  }
}
