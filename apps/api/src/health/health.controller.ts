import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  getHealth() {
    return {
      status: 'ok',
      service: 'zh-sub-studio-api',
      framework: 'nestjs',
      timestamp: new Date().toISOString(),
    };
  }
}
