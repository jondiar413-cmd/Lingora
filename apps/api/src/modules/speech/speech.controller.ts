import {
  ArgumentsHost, Body, Catch, Controller, ExceptionFilter, HttpException,
  HttpStatus, Post, UploadedFile, UseFilters, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AI_RATE_LIMIT } from '../../common/rate-limit/rate-limit.config';
import type { UploadedAudioFile } from './speech-provider.interface';
import {
  MAX_AUDIO_BYTES, speechAssessSchema, speechSynthesizeSchema, SpeechService,
  type SpeechAssessDto, type SpeechSynthesizeDto,
} from './speech.service';

/** Multer errors (e.g. LIMIT_FILE_SIZE) as the standard error envelope. */
@Catch()
export class MulterExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse();
    const err = exception as { name?: string; code?: string };
    if (err?.name === 'MulterError') {
      const tooLarge = err.code === 'LIMIT_FILE_SIZE';
      res.status(tooLarge ? HttpStatus.PAYLOAD_TOO_LARGE : HttpStatus.BAD_REQUEST).json({
        error: {
          code: tooLarge ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR',
          message: tooLarge ? 'Audio file exceeds the 10MB limit' : 'Audio upload failed',
        },
      });
      return;
    }
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const shaped = typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>) : {};
      res.status(exception.getStatus()).json({
        error: {
          code: typeof shaped.code === 'string' ? shaped.code : 'HTTP_ERROR',
          message: typeof shaped.message === 'string' ? shaped.message
            : typeof body === 'string' ? body : 'Unexpected error',
          ...(shaped.details !== undefined ? { details: shaped.details } : {}),
        },
      });
      return;
    }
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' },
    });
  }
}

const aiThrottle = Throttle({
  default: { ttl: AI_RATE_LIMIT.ttlMs, limit: AI_RATE_LIMIT.limit },
});

@ApiTags('speech')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('speech')
export class SpeechController {
  constructor(private readonly speech: SpeechService) {}

  @Post('assess')
  assess(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(speechAssessSchema)) dto: SpeechAssessDto,
  ) {
    return this.speech.assess(user.id, dto);
  }

  @aiThrottle
  @Post('transcribe')
  @ApiConsumes('multipart/form-data')
  @UseFilters(MulterExceptionFilter)
  @UseInterceptors(FileInterceptor('audio', { limits: { fileSize: MAX_AUDIO_BYTES } }))
  transcribe(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: UploadedAudioFile | undefined,
    @Body() body: Record<string, string | undefined>,
  ) {
    const durationMs = body?.durationMs ? Number(body.durationMs) : undefined;
    return this.speech.transcribe(user.id, file, {
      targetText: body?.targetText || undefined,
      language: body?.language || undefined,
      durationMs: durationMs && Number.isFinite(durationMs) && durationMs > 0
        ? Math.round(durationMs) : undefined,
    });
  }

  @aiThrottle
  @Post('synthesize')
  synthesize(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(speechSynthesizeSchema)) dto: SpeechSynthesizeDto,
  ) {
    return this.speech.synthesize(user.id, dto);
  }
}
