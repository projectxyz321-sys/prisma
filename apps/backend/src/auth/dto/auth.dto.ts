import { IsEmail, IsString, Length, Matches, IsOptional, IsBoolean, IsInt, Min, Max } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SendOtpDto {
  @ApiProperty({ example: 'user@example.com' })
  @IsEmail()
  email: string;
}

export class VerifyOtpDto {
  @ApiProperty({ example: 'user@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  @Matches(/^\d{6}$/, { message: 'OTP must be 6 digits' })
  otp: string;

  @ApiProperty({ required: false, example: true })
  @IsOptional()
  @IsBoolean()
  is18Plus?: boolean;

  @ApiProperty({ required: false, example: 1995 })
  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(new Date().getFullYear())
  birthYear?: number;
}

export class GoogleAuthDto {
  @ApiProperty({ example: 'google-id-token' })
  @IsString()
  idToken: string;

  @ApiProperty({ required: false, example: true })
  @IsOptional()
  @IsBoolean()
  is18Plus?: boolean;

  @ApiProperty({ required: false, example: 1995 })
  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(new Date().getFullYear())
  birthYear?: number;
}

export class RefreshTokenDto {
  @ApiProperty({ example: 'refresh-token' })
  @IsString()
  refreshToken: string;
}

export class DeviceInfoDto {
  @ApiProperty({ required: false })
  deviceId?: string;

  @ApiProperty({ required: false })
  deviceInfo?: string;
}
