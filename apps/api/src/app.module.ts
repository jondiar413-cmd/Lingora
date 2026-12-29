import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ObservabilityModule } from './common/observability/observability.module';
import { PrismaModule } from './common/prisma/prisma.module';
import { QueueModule } from './common/queue/queue.module';
import { RATE_LIMIT } from './common/rate-limit/rate-limit.config';
import { AiGatewayModule } from './modules/ai-gateway/ai-gateway.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuthModule } from './modules/auth/auth.module';
import { CmsModule } from './modules/cms/cms.module';
import { CommunityModule } from './modules/community/community.module';
import { DictionaryModule } from './modules/dictionary/dictionary.module';
import { ExamsModule } from './modules/exams/exams.module';
import { LearningModule } from './modules/learning/learning.module';
import { MediaModule } from './modules/media/media.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PracticeModule } from './modules/practice/practice.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { ProgressModule } from './modules/progress/progress.module';
import { SpeechModule } from './modules/speech/speech.module';
import { StudioModule } from './modules/studio/studio.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { SyncModule } from './modules/sync/sync.module';
import { UsersModule } from './modules/users/users.module';

/**
 * Modular monolith: one deployable, hard module boundaries. Modules talk
 * through exported services only (e.g. AiGateway -> SubscriptionsService),
 * never by reaching into another module's tables ad hoc beyond Prisma reads
 * of their own aggregates. Extracting a module later = moving its folder.
 */
@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: RATE_LIMIT.ttlMs, limit: RATE_LIMIT.limit }]),
    PrismaModule,
    ObservabilityModule,
    QueueModule,
    AuthModule,
    UsersModule,
    LearningModule,
    DictionaryModule,
    PracticeModule,
    PrivacyModule,
    ExamsModule,
    ProgressModule,
    AnalyticsModule,
    AiGatewayModule,
    SpeechModule,
    CommunityModule,
    SubscriptionsModule,
    CmsModule,
    NotificationsModule,
    MediaModule,
    SyncModule,
    StudioModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
