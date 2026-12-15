import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, Length } from 'class-validator';

export type DevicePlatform = 'android' | 'ios' | 'web';

export class RegisterDeviceDto {
  @ApiProperty({ description: 'FCM registration token (or Installation ID) for this device' })
  @IsString()
  @Length(1, 4096)
  token: string;

  @ApiProperty({ enum: ['android', 'ios', 'web'], example: 'android' })
  @IsIn(['android', 'ios', 'web'])
  platform: DevicePlatform;
}
