import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { DevicesService } from './devices.service.js';
import { RegisterDeviceDto } from './dto/device.dto.js';

@ApiTags('Devices')
@ApiBearerAuth()
@Controller('devices')
@UseGuards(JwtAuthGuard)
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Register (or refresh) this device FCM token for the signed-in user' })
  @ApiResponse({ status: 200, description: 'Registered device (token value is not echoed back)' })
  async registerDevice(@CurrentUser() user: any, @Body() dto: RegisterDeviceDto) {
    return this.devicesService.registerDevice(user.sub, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List the signed-in user\u2019s registered devices (no token values)' })
  async listDevices(@CurrentUser() user: any) {
    return this.devicesService.listDevices(user.sub);
  }

  @Delete(':token')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Unregister one of the signed-in user\u2019s device tokens' })
  @ApiResponse({ status: 204, description: 'Token removed' })
  @ApiResponse({ status: 404, description: 'Token not registered to this user' })
  async unregisterDevice(@CurrentUser() user: any, @Param('token') token: string) {
    await this.devicesService.unregisterDevice(user.sub, token);
  }
}
