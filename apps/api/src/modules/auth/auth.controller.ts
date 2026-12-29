import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AUTH_RATE_LIMIT } from '../../common/rate-limit/rate-limit.config';
import {
  emailRequestSchema, loginSchema, oauthLoginSchema, otpRequestSchema, otpVerifySchema,
  passwordResetConfirmSchema, refreshSchema, registerSchema, verifyEmailConfirmSchema,
  type EmailRequestDto, type LoginDto, type OAuthLoginDto, type OtpRequestDto,
  type OtpVerifyDto, type PasswordResetConfirmDto, type RefreshDto, type RegisterDto,
  type VerifyEmailConfirmDto,
} from './auth.dto';
import { AuthService } from './auth.service';

@ApiTags('auth')
@Controller('auth')
@Throttle({ default: { ttl: AUTH_RATE_LIMIT.ttlMs, limit: AUTH_RATE_LIMIT.limit } })
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body(new ZodValidationPipe(registerSchema)) dto: RegisterDto) { return this.auth.register(dto); }

  @Post('login')
  login(@Body(new ZodValidationPipe(loginSchema)) dto: LoginDto) { return this.auth.login(dto); }

  @Post('refresh')
  refresh(@Body(new ZodValidationPipe(refreshSchema)) dto: RefreshDto) { return this.auth.refresh(dto.refreshToken); }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('logout')
  logout(@CurrentUser() user: AuthenticatedUser) { return this.auth.logout(user.id, user.sessionId); }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('logout-all')
  logoutAll(@CurrentUser() user: AuthenticatedUser) { return this.auth.logout(user.id, undefined, true); }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  sessions(@CurrentUser() user: AuthenticatedUser) { return this.auth.listSessions(user.id, user.sessionId); }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('devices')
  devices(@CurrentUser() user: AuthenticatedUser) { return this.auth.listDevices(user.id); }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete('devices/:deviceId/sessions')
  revokeDevice(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.auth.revokeDevice(user.id, deviceId);
  }

  /** Generic { accepted: true } whether or not the email exists. */
  @Post('verify-email/request')
  verifyEmailRequest(@Body(new ZodValidationPipe(emailRequestSchema)) dto: EmailRequestDto) {
    return this.auth.requestEmailVerification(dto.email);
  }

  @Post('verify-email/confirm')
  verifyEmailConfirm(@Body(new ZodValidationPipe(verifyEmailConfirmSchema)) dto: VerifyEmailConfirmDto) {
    return this.auth.confirmEmailVerification(dto.token);
  }

  /** Generic { accepted: true } whether or not the email exists. */
  @Post('password-reset/request')
  passwordResetRequest(@Body(new ZodValidationPipe(emailRequestSchema)) dto: EmailRequestDto) {
    return this.auth.requestPasswordReset(dto.email);
  }

  @Post('password-reset/confirm')
  passwordResetConfirm(
    @Body(new ZodValidationPipe(passwordResetConfirmSchema)) dto: PasswordResetConfirmDto,
  ) {
    return this.auth.confirmPasswordReset(dto.token, dto.newPassword);
  }

  @Get('oauth/:provider/status')
  oauthStatus(@Param('provider') provider: string) { return this.auth.oauthStatus(provider); }

  /** 503 OAUTH_NOT_CONFIGURED when the provider's client id env is unset. */
  @Post('oauth/:provider')
  oauthLogin(
    @Param('provider') provider: string,
    @Body(new ZodValidationPipe(oauthLoginSchema)) dto: OAuthLoginDto,
  ) {
    return this.auth.oauthLogin(provider, dto);
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('otp/request')
  otpRequest(@Body(new ZodValidationPipe(otpRequestSchema)) dto: OtpRequestDto) {
    return this.auth.requestOtp(dto.phone);
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('otp/verify')
  otpVerify(@Body(new ZodValidationPipe(otpVerifySchema)) dto: OtpVerifyDto) {
    return this.auth.verifyOtp(dto);
  }
}
