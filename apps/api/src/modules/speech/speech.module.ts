import { Module } from '@nestjs/common';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { OpenAiCompatibleSpeechAdapter } from './openai-compatible-speech.adapter';
import { SPEECH_PROVIDER } from './speech-provider.interface';
import { SpeechController } from './speech.controller';
import { SpeechService } from './speech.service';

/**
 * Provider selection by STT_PROVIDER/TTS_PROVIDER env. Only the
 * OpenAI-compatible adapter exists today; it fails with an honest
 * 503 SPEECH_NOT_CONFIGURED when its env vars are missing.
 */
@Module({
  imports: [SubscriptionsModule],
  controllers: [SpeechController],
  providers: [
    SpeechService,
    OpenAiCompatibleSpeechAdapter,
    { provide: SPEECH_PROVIDER, useExisting: OpenAiCompatibleSpeechAdapter },
  ],
  exports: [SpeechService],
})
export class SpeechModule {}
