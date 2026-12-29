import { Module } from '@nestjs/common';
import { getEnv } from '../../common/config/env';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { AI_PROVIDER } from './ai-provider.interface';
import { AiGatewayController } from './ai-gateway.controller';
import { AiGatewayService } from './ai-gateway.service';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';

/**
 * Provider selection by AI_PROVIDER env. Only the OpenAI-compatible adapter
 * exists today; add Anthropic/Gemini/local adapters here (see the interface
 * file) — callers never change. Unknown values fall back to the
 * OpenAI-compatible adapter, which itself fails clearly when unconfigured.
 */
@Module({
  imports: [SubscriptionsModule],
  controllers: [AiGatewayController],
  providers: [
    AiGatewayService,
    OpenAiCompatibleAdapter,
    {
      provide: AI_PROVIDER,
      useFactory: (openAiCompatible: OpenAiCompatibleAdapter) => {
        switch (getEnv().AI_PROVIDER) {
          case 'openai-compatible':
          default:
            return openAiCompatible;
        }
      },
      inject: [OpenAiCompatibleAdapter],
    },
  ],
  exports: [AiGatewayService],
})
export class AiGatewayModule {}
