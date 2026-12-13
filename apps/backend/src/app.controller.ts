import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/decorators/public.decorator.js';

@Controller()
export class AppController {
  @Get()
  @Public()
  getHello(): { status: string; message: string } {
    return { status: 'ok', message: 'Chatting Application API is running' };
  }

  @Get('health')
  @Public()
  health(): { status: string } {
    return { status: 'healthy' };
  }
}
