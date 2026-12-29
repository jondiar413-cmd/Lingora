import {
  Body, Controller, Delete, Get, HttpException, Param, Post, Query, Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AI_RATE_LIMIT } from '../../common/rate-limit/rate-limit.config';
import {
  aiChatSchema, aiFeedbackSchema, AiGatewayService, createConversationSchema,
  type AiChatDto, type AiFeedbackDto, type CreateConversationDto,
} from './ai-gateway.service';

const aiThrottle = Throttle({
  default: { ttl: AI_RATE_LIMIT.ttlMs, limit: AI_RATE_LIMIT.limit },
});

@ApiTags('ai')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiGatewayController {
  constructor(private readonly ai: AiGatewayService) {}

  @Get('status') status(@CurrentUser() user: AuthenticatedUser) {
    return this.ai.status(user.id);
  }

  @Get('tutors') tutors() { return this.ai.listTutors(); }

  @Get('scenarios') scenarios() { return this.ai.listScenarios(); }

  @Post('conversations')
  createConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createConversationSchema)) dto: CreateConversationDto,
  ) {
    return this.ai.createConversation(user.id, dto);
  }

  @Get('conversations')
  conversations(
    @CurrentUser() user: AuthenticatedUser,
    @Query('tutorId') tutorId?: string,
  ) {
    return this.ai.listConversations(user.id, tutorId);
  }

  @Get('conversations/:id')
  conversation(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.ai.getConversation(user.id, id);
  }

  @Delete('conversations/:id')
  deleteConversation(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.ai.deleteConversation(user.id, id);
  }

  @aiThrottle
  @Post('chat')
  chat(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(aiChatSchema)) dto: AiChatDto) {
    return this.ai.chat(user.id, dto);
  }

  /**
   * SSE stream: meta -> delta* -> done | error. Headers are sent lazily on
   * the first event so preparation failures (quota, not configured, ...)
   * still return their proper HTTP status with the standard error envelope.
   * If the client disconnects mid-stream we keep consuming the generator
   * (without writing) so the reply is persisted and quota counted once.
   */
  @aiThrottle
  @Post('chat/stream')
  async chatStream(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(aiChatSchema)) dto: AiChatDto,
    @Res() res: Response,
  ): Promise<void> {
    let headersSent = false;
    let clientGone = false;
    res.on('close', () => { clientGone = true; });
    const send = (event: string, data: unknown) => {
      if (clientGone || res.writableEnded) return;
      if (!headersSent) {
        headersSent = true;
        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();
      }
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    try {
      for await (const { event, data } of this.ai.streamChat(user.id, dto)) {
        send(event, data);
      }
    } catch (err) {
      const { status, code, message } = errorShape(err);
      if (!headersSent && !clientGone) {
        res.status(status).json({ error: { code, message } });
        return;
      }
      send('error', { code, message });
    }
    if (!res.writableEnded) res.end();
  }

  @aiThrottle
  @Post('feedback')
  feedback(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(aiFeedbackSchema)) dto: AiFeedbackDto) {
    return this.ai.feedback(user.id, dto);
  }
}

function errorShape(err: unknown): { status: number; code: string; message: string } {
  if (err instanceof HttpException) {
    const body = err.getResponse();
    const shaped = typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>) : {};
    return {
      status: err.getStatus(),
      code: typeof shaped.code === 'string' ? shaped.code : 'HTTP_ERROR',
      message: typeof shaped.message === 'string' ? shaped.message
        : typeof body === 'string' ? body : err.message,
    };
  }
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Unexpected error' };
}
