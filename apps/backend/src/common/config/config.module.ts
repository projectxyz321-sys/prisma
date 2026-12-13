import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { join } from 'node:path';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        '.env',
        join(import.meta.dirname, '../../../.env'),
        join(import.meta.dirname, '../../../../../.env'),
      ],
    }),
  ],
})
export class ConfigModuleWrapper {}
