import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DbService } from './db.service.js';
import { GameController } from './game.controller.js';
import { GameService } from './game.service.js';

@Module({ controllers: [GameController], providers: [DbService, GameService] })
class AppModule {}

const app = await NestFactory.create(AppModule);
app.setGlobalPrefix('api');
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0');
