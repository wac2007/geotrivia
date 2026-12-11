import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { GameService, INPUTS, MODES } from './game.service.js';

// Hand-rolled checks: four small payloads don't justify class-validator + class-transformer.
function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (!allowed.includes(value as T)) throw new BadRequestException(`${field} must be one of: ${allowed.join(', ')}`);
  return value as T;
}

function text(value: unknown, field: string, max: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > max) throw new BadRequestException(`${field} must be 1-${max} characters`);
  return trimmed;
}

@Controller()
export class GameController {
  constructor(private readonly games: GameService) {}

  @Get('health')
  health() {
    return { ok: true };
  }

  @Post('players')
  player(@Body() body: { name?: unknown }) {
    return this.games.upsertPlayer(text(body?.name, 'name', 24));
  }

  @Post('games')
  start(@Body() body: { playerId?: unknown; mode?: unknown; input?: unknown }) {
    if (!Number.isInteger(body?.playerId)) throw new BadRequestException('playerId must be an integer');
    return this.games.startGame(body.playerId as number, oneOf(body.mode, MODES, 'mode'), oneOf(body.input, INPUTS, 'input'));
  }

  @Post('games/:id/next')
  @HttpCode(200)
  next(@Param('id', ParseIntPipe) id: number) {
    return this.games.nextQuestion(id);
  }

  @Post('games/:id/answer')
  @HttpCode(200)
  answer(@Param('id', ParseIntPipe) id: number, @Body() body: { answer?: unknown }) {
    return this.games.answer(id, text(body?.answer, 'answer', 100));
  }

  @Get('leaderboard')
  leaderboard(@Query('mode') mode?: string) {
    return this.games.leaderboard(mode ? oneOf(mode, MODES, 'mode') : undefined);
  }
}
