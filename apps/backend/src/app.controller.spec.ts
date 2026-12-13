import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return API status', () => {
      const result = appController.getHello();
      expect(result).toEqual({ status: 'ok', message: 'Chatting Application API is running' });
    });
  });

  describe('health', () => {
    it('should return healthy status', () => {
      const result = appController.health();
      expect(result).toEqual({ status: 'healthy' });
    });
  });
});