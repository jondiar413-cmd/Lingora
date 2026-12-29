import {
  Body, Controller, Get, Headers, Post, Req, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BILLING_RATE_LIMIT } from '../../common/rate-limit/rate-limit.config';
import {
  SubscriptionsService, checkoutSchema, restoreSchema, verifyPurchaseSchema,
  type CheckoutDto, type RestoreDto, type VerifyPurchaseDto,
} from './subscriptions.service';

const billingThrottle = Throttle({
  default: { ttl: BILLING_RATE_LIMIT.ttlMs, limit: BILLING_RATE_LIMIT.limit },
});

@ApiTags('subscriptions')
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('plans') plans() { return this.subscriptions.plans(); }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me') me(@CurrentUser() user: AuthenticatedUser) { return this.subscriptions.me(user.id); }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('transactions') transactions(@CurrentUser() user: AuthenticatedUser) {
    return this.subscriptions.transactions(user.id);
  }

  @billingThrottle
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('verify')
  verify(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(verifyPurchaseSchema)) dto: VerifyPurchaseDto) {
    return this.subscriptions.verifyPurchase(user.id, dto);
  }

  @billingThrottle
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('restore')
  restore(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(restoreSchema)) dto: RestoreDto) {
    return this.subscriptions.restore(user.id, dto);
  }

  @billingThrottle
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('checkout')
  checkout(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(checkoutSchema)) dto: CheckoutDto) {
    return this.subscriptions.checkout(user.id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('cancel') cancel(@CurrentUser() user: AuthenticatedUser) {
    return this.subscriptions.cancel(user.id);
  }

  // Provider webhooks: no user JWT; authenticity comes from the provider
  // signature/token, verified in the service. Stripe needs the raw body
  // (NestFactory rawBody:true in main.ts).
  @Post('webhooks/stripe')
  stripeWebhook(@Req() req: { rawBody?: Buffer },
    @Headers('stripe-signature') signature: string | undefined) {
    return this.subscriptions.handleStripeWebhook(req.rawBody, signature);
  }

  @Post('webhooks/apple')
  appleWebhook(@Body() body: { signedPayload?: string }) {
    return this.subscriptions.handleAppleWebhook(body ?? {});
  }

  @Post('webhooks/google')
  googleWebhook(@Body() body: Record<string, unknown>,
    @Headers('x-rtdn-verification-token') token: string | undefined) {
    return this.subscriptions.handleGoogleWebhook(body ?? {}, token);
  }
}
