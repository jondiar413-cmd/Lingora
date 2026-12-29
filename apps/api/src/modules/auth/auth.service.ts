import {
  BadRequestException, ConflictException, HttpStatus, Inject, Injectable, Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as jwt from 'jsonwebtoken';
import { getEnv } from '../../common/config/env';
import { ApiError } from '../../common/errors/api-error';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { LoginDto, OAuthLoginDto, OtpVerifyDto, RegisterDto } from './auth.dto';
import { MAIL_PROVIDER, type MailProvider } from './mail.provider';
import {
  isOAuthProvider, OAUTH_VERIFIER, type OAuthProviderName, type OAuthVerifier,
} from './oauth.provider';
import { PasswordService } from './password.service';
import { SMS_PROVIDER, type SmsProvider } from './sms.provider';
import {
  E164_REGEX, EMAIL_VERIFICATION_TTL_MS, generateOtpCode, generateRawToken, hashOtp,
  hashToken, normalizePhone, OTP_COOLDOWN_MS, OTP_MAX_ATTEMPTS, OTP_REQUESTS_PER_HOUR,
  OTP_TTL_MS, otpMatches, otpVerdict, PASSWORD_RESET_TTL_MS, sha256, tokenVerdict,
} from './token-utils';

export interface AuthTokens { accessToken: string; refreshToken: string; expiresInSeconds: number; }
interface DeviceInput { platform: 'ios' | 'android' | 'web'; name?: string; pushToken?: string; }

/** Generic response for email/OTP requests: never reveals account existence. */
const ACCEPTED = { accepted: true } as const;

/**
 * Auth design:
 * - Access token: short-lived JWT (default 15 min), carries sub/email/roles/sid.
 * - Refresh token: long-lived JWT (default 30 d) signed with a DIFFERENT
 *   secret; only its SHA-256 hash is stored (Session.refreshTokenHash).
 * - Rotation: every refresh revokes the presented session and issues a new
 *   one in the same familyId. Presenting an already-revoked token = probable
 *   theft -> the whole family is revoked and the user must log in again.
 * - Email verification / password reset: single-use expiring AuthToken rows,
 *   only the hash stored; mail goes through the MailProvider interface
 *   (dev-logger by default, which honestly does not deliver).
 * - OAuth (Google/Apple ID tokens) and phone OTP are env-configured; an
 *   unconfigured OAuth provider returns 503, never a faked sign-in.
 * TODO: Redis denylist for instant access-token revocation.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger('AuthService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    @Inject(MAIL_PROVIDER) private readonly mail: MailProvider,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    @Inject(OAUTH_VERIFIER) private readonly oauth: OAuthVerifier,
  ) {}

  async register(dto: RegisterDto): Promise<AuthTokens & { userId: string; emailVerified: boolean }> {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already registered');
    const learnerRole = await this.prisma.role.upsert({
      where: { name: 'learner' }, update: {}, create: { name: 'learner' },
    });
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash: await this.passwords.hash(dto.password),
        profile: { create: { displayName: dto.displayName, nativeLanguage: dto.nativeLanguage ?? 'fa' } },
        roles: { create: { roleId: learnerRole.id } },
      },
    });
    // Verification token is created (and mailed via the provider) at register;
    // a mail failure must not fail registration.
    await this.issueAuthToken(user.id, email, 'email_verification').catch((err: unknown) =>
      this.logger.error(`Verification mail failed for user ${user.id}: ${String(err)}`));
    return {
      userId: user.id, emailVerified: false,
      ...(await this.issueTokens(user.id, email, ['learner'], dto.device)),
    };
  }

  async login(dto: LoginDto): Promise<AuthTokens & { userId: string }> {
    const email = dto.email.toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email }, include: { roles: { include: { role: true } } },
    });
    // Same error for unknown email / OAuth-only account / bad password.
    if (!user || user.deletedAt || !user.passwordHash
      || !(await this.passwords.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.status !== 'active') throw new UnauthorizedException('Account is not active');
    const roles = user.roles.map((r) => r.role.name);
    return { userId: user.id, ...(await this.issueTokens(user.id, email, roles, dto.device)) };
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    const env = getEnv();
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as jwt.JwtPayload;
    } catch { throw new UnauthorizedException('Invalid refresh token'); }
    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: sha256(refreshToken) },
      include: { user: { include: { roles: { include: { role: true } } } } },
    });
    if (!session || session.userId !== payload.sub) throw new UnauthorizedException('Unknown session');
    if (session.revokedAt) {
      // Reuse of a rotated/revoked token: revoke the entire family.
      await this.prisma.session.updateMany({
        where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected; please log in again');
    }
    if (session.expiresAt < new Date()) throw new UnauthorizedException('Refresh token expired');
    await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    const roles = session.user.roles.map((r) => r.role.name);
    return this.issueTokens(session.userId, session.user.email, roles, undefined, session.familyId, session.deviceId ?? undefined);
  }

  async logout(userId: string, sessionId?: string, everywhere = false): Promise<{ revoked: number }> {
    const result = await this.prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(everywhere || !sessionId ? {} : { id: sessionId }) },
      data: { revokedAt: new Date() },
    });
    return { revoked: result.count };
  }

  /** Revoke every session bound to one device (lost-phone flow). */
  async revokeDevice(userId: string, deviceId: string): Promise<{ revoked: number }> {
    const result = await this.prisma.session.updateMany({
      where: { userId, deviceId, revokedAt: null }, data: { revokedAt: new Date() },
    });
    await this.prisma.device.updateMany({ where: { id: deviceId, userId }, data: { pushToken: null } });
    return { revoked: result.count };
  }

  async listSessions(userId: string, currentSessionId?: string) {
    const sessions = await this.prisma.session.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true, deviceId: true, createdAt: true, expiresAt: true, revokedAt: true,
        device: { select: { id: true, platform: true, name: true, lastSeenAt: true } },
      },
    });
    return sessions.map((s) => ({
      ...s,
      active: !s.revokedAt && s.expiresAt > new Date(),
      current: s.id === currentSessionId,
    }));
  }

  async listDevices(userId: string) {
    const devices = await this.prisma.device.findMany({
      where: { userId },
      orderBy: { lastSeenAt: 'desc' },
      select: {
        id: true, platform: true, name: true, lastSeenAt: true, createdAt: true,
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true },
        },
      },
    });
    return devices.map(({ sessions, ...d }) => ({ ...d, activeSessions: sessions.length }));
  }

  // ---------------------------------------------------------- email tokens
  async requestEmailVerification(emailRaw: string): Promise<typeof ACCEPTED> {
    const email = emailRaw.toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.deletedAt && !user.emailVerifiedAt) {
      await this.issueAuthToken(user.id, email, 'email_verification').catch((err: unknown) =>
        this.logger.error(`Verification mail failed: ${String(err)}`));
    }
    return ACCEPTED;
  }

  async confirmEmailVerification(rawToken: string): Promise<{ verified: true }> {
    const token = await this.mustConsumeToken(rawToken, 'email_verification');
    await this.prisma.$transaction([
      this.prisma.authToken.update({ where: { id: token.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: token.userId }, data: { emailVerifiedAt: new Date() } }),
    ]);
    return { verified: true };
  }

  async requestPasswordReset(emailRaw: string): Promise<typeof ACCEPTED> {
    const email = emailRaw.toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.deletedAt && user.status === 'active') {
      await this.issueAuthToken(user.id, email, 'password_reset').catch((err: unknown) =>
        this.logger.error(`Password-reset mail failed: ${String(err)}`));
    }
    return ACCEPTED;
  }

  async confirmPasswordReset(rawToken: string, newPassword: string): Promise<{ reset: true }> {
    const token = await this.mustConsumeToken(rawToken, 'password_reset');
    const passwordHash = await this.passwords.hash(newPassword);
    await this.prisma.$transaction([
      this.prisma.authToken.update({ where: { id: token.id }, data: { usedAt: new Date() } }),
      // Invalidate any other outstanding reset tokens for this user.
      this.prisma.authToken.updateMany({
        where: { userId: token.userId, purpose: 'password_reset', usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({ where: { id: token.userId }, data: { passwordHash } }),
      // A reset implies possible compromise: revoke every session.
      this.prisma.session.updateMany({
        where: { userId: token.userId, revokedAt: null }, data: { revokedAt: new Date() },
      }),
    ]);
    return { reset: true };
  }

  private async issueAuthToken(
    userId: string, email: string, purpose: 'email_verification' | 'password_reset',
  ): Promise<void> {
    const raw = generateRawToken();
    const ttl = purpose === 'email_verification' ? EMAIL_VERIFICATION_TTL_MS : PASSWORD_RESET_TTL_MS;
    // Supersede older unused tokens of the same purpose.
    await this.prisma.authToken.updateMany({
      where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() },
    });
    await this.prisma.authToken.create({
      data: { userId, purpose, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + ttl) },
    });
    const isVerify = purpose === 'email_verification';
    const result = await this.mail.send({
      to: email,
      subject: isVerify ? 'Verify your LINGORA email' : 'Reset your LINGORA password',
      text: isVerify
        ? `Welcome to LINGORA. Verify your email with this token (valid 24h):\n${raw}`
        : `Reset your LINGORA password with this token (valid 1h). If you did not request this, ignore it:\n${raw}`,
    });
    if (!result.delivered) {
      this.logger.warn(`${purpose} mail not delivered (provider=${result.provider}); token stored hashed`);
    }
  }

  private async mustConsumeToken(rawToken: string, purpose: 'email_verification' | 'password_reset') {
    const token = await this.prisma.authToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });
    if (!token || token.purpose !== purpose) {
      throw new ApiError('TOKEN_INVALID', 'Invalid token', HttpStatus.BAD_REQUEST);
    }
    const verdict = tokenVerdict(token);
    if (verdict !== 'ok') {
      throw new ApiError(
        verdict === 'used' ? 'TOKEN_USED' : 'TOKEN_EXPIRED',
        verdict === 'used' ? 'Token already used' : 'Token expired; request a new one',
        HttpStatus.BAD_REQUEST,
      );
    }
    return token;
  }

  // ----------------------------------------------------------------- OAuth
  oauthStatus(provider: string): { provider: string; configured: boolean } {
    if (!isOAuthProvider(provider)) throw new BadRequestException('Unknown OAuth provider');
    return { provider, configured: this.oauth.isConfigured(provider) };
  }

  async oauthLogin(
    providerRaw: string, dto: OAuthLoginDto,
  ): Promise<AuthTokens & { userId: string }> {
    if (!isOAuthProvider(providerRaw)) throw new BadRequestException('Unknown OAuth provider');
    const provider: OAuthProviderName = providerRaw;
    // Throws 503 OAUTH_NOT_CONFIGURED when the client id env is unset.
    const claims = await this.oauth.verify(provider, dto.idToken);

    const linked = await this.prisma.oAuthAccount.findUnique({
      where: { provider_providerUserId: { provider, providerUserId: claims.providerUserId } },
      include: { user: { include: { roles: { include: { role: true } } } } },
    });
    if (linked) {
      if (linked.user.deletedAt || linked.user.status !== 'active') {
        throw new UnauthorizedException('Account is not active');
      }
      const roles = linked.user.roles.map((r) => r.role.name);
      return {
        userId: linked.userId,
        ...(await this.issueTokens(linked.userId, linked.user.email, roles, dto.device)),
      };
    }

    // Link to an existing account only when the provider verified the email;
    // otherwise an unverified claim could hijack that account.
    let userId: string;
    let email: string | null = claims.email;
    const existing = claims.email
      ? await this.prisma.user.findUnique({
          where: { email: claims.email },
          include: { roles: { include: { role: true } } },
        })
      : null;
    if (existing && !claims.emailVerified) {
      throw new ApiError(
        'OAUTH_EMAIL_UNVERIFIED',
        'An account with this email exists; sign in with your password and link the provider instead',
        HttpStatus.CONFLICT,
      );
    }
    if (existing) {
      userId = existing.id;
      if (!existing.emailVerifiedAt) {
        await this.prisma.user.update({
          where: { id: userId }, data: { emailVerifiedAt: new Date() },
        });
      }
      const roles = existing.roles.map((r) => r.role.name);
      await this.prisma.oAuthAccount.create({
        data: { userId, provider, providerUserId: claims.providerUserId, email: claims.email },
      });
      return { userId, ...(await this.issueTokens(userId, email, roles, dto.device)) };
    }

    const learnerRole = await this.prisma.role.upsert({
      where: { name: 'learner' }, update: {}, create: { name: 'learner' },
    });
    const user = await this.prisma.user.create({
      data: {
        email: claims.email,
        emailVerifiedAt: claims.email && claims.emailVerified ? new Date() : null,
        passwordHash: null,
        profile: { create: { displayName: dto.displayName ?? claims.displayName ?? 'Learner' } },
        roles: { create: { roleId: learnerRole.id } },
        oauthAccounts: {
          create: { provider, providerUserId: claims.providerUserId, email: claims.email },
        },
      },
    });
    email = user.email;
    return { userId: user.id, ...(await this.issueTokens(user.id, email, ['learner'], dto.device)) };
  }

  // ------------------------------------------------------------------- OTP
  async requestOtp(phoneRaw: string): Promise<typeof ACCEPTED & { expiresInSeconds: number }> {
    const phone = normalizePhone(phoneRaw);
    if (!E164_REGEX.test(phone)) throw new BadRequestException('Phone must be in E.164 format');
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await this.prisma.otpChallenge.findMany({
      where: { phone, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (recent.length >= OTP_REQUESTS_PER_HOUR) {
      throw new ApiError('OTP_RATE_LIMITED', 'Too many codes requested; try again later',
        HttpStatus.TOO_MANY_REQUESTS);
    }
    if (recent[0] && Date.now() - recent[0].createdAt.getTime() < OTP_COOLDOWN_MS) {
      throw new ApiError('OTP_RATE_LIMITED', 'Please wait before requesting another code',
        HttpStatus.TOO_MANY_REQUESTS);
    }
    const code = generateOtpCode();
    const existingUser = await this.prisma.user.findUnique({
      where: { phone }, select: { id: true },
    });
    await this.prisma.otpChallenge.create({
      data: {
        phone, userId: existingUser?.id ?? null, codeHash: hashOtp(phone, code),
        maxAttempts: OTP_MAX_ATTEMPTS, expiresAt: new Date(Date.now() + OTP_TTL_MS),
      },
    });
    const result = await this.sms.sendOtp(phone, code);
    if (!result.delivered) {
      this.logger.warn(`OTP SMS not delivered (provider=${result.provider}); challenge stored hashed`);
    }
    return { ...ACCEPTED, expiresInSeconds: Math.floor(OTP_TTL_MS / 1000) };
  }

  async verifyOtp(dto: OtpVerifyDto): Promise<AuthTokens & { userId: string }> {
    const phone = normalizePhone(dto.phone);
    if (!E164_REGEX.test(phone)) throw new BadRequestException('Phone must be in E.164 format');
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { phone, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!challenge) throw new UnauthorizedException('Invalid or expired code');
    const verdict = otpVerdict(challenge);
    if (verdict !== 'ok') {
      throw new ApiError(
        verdict === 'locked' ? 'OTP_LOCKED' : 'OTP_EXPIRED',
        verdict === 'locked'
          ? 'Too many incorrect attempts; request a new code'
          : 'Code expired; request a new one',
        verdict === 'locked' ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.UNAUTHORIZED,
      );
    }
    if (!otpMatches(phone, dto.code, challenge.codeHash)) {
      // Increment first: the row is the source of truth for locking.
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id }, data: { attempts: { increment: 1 } },
      });
      throw new ApiError('OTP_INVALID', 'Invalid code', HttpStatus.UNAUTHORIZED);
    }
    await this.prisma.otpChallenge.update({
      where: { id: challenge.id }, data: { consumedAt: new Date() },
    });

    const existing = await this.prisma.user.findUnique({
      where: { phone }, include: { roles: { include: { role: true } } },
    });
    if (existing) {
      if (existing.deletedAt || existing.status !== 'active') {
        throw new UnauthorizedException('Account is not active');
      }
      if (!existing.phoneVerifiedAt) {
        await this.prisma.user.update({
          where: { id: existing.id }, data: { phoneVerifiedAt: new Date() },
        });
      }
      const roles = existing.roles.map((r) => r.role.name);
      return {
        userId: existing.id,
        ...(await this.issueTokens(existing.id, existing.email, roles, dto.device)),
      };
    }
    const learnerRole = await this.prisma.role.upsert({
      where: { name: 'learner' }, update: {}, create: { name: 'learner' },
    });
    const user = await this.prisma.user.create({
      data: {
        phone, phoneVerifiedAt: new Date(), email: null, passwordHash: null,
        profile: { create: { displayName: dto.displayName ?? 'Learner' } },
        roles: { create: { roleId: learnerRole.id } },
      },
    });
    return { userId: user.id, ...(await this.issueTokens(user.id, null, ['learner'], dto.device)) };
  }

  private async issueTokens(
    userId: string, email: string | null, roles: string[],
    device?: DeviceInput, familyId: string = randomUUID(), existingDeviceId?: string,
  ): Promise<AuthTokens> {
    const env = getEnv();
    let deviceId = existingDeviceId;
    if (device) {
      const row = await this.prisma.device.create({
        data: { userId, platform: device.platform, name: device.name, pushToken: device.pushToken },
      });
      deviceId = row.id;
    }
    const session = await this.prisma.session.create({
      data: {
        userId, deviceId, familyId, refreshTokenHash: 'pending',
        expiresAt: new Date(Date.now() + env.JWT_REFRESH_TTL_SECONDS * 1000),
      },
    });
    const refreshToken = jwt.sign(
      { email: email ?? '', sid: session.id, fam: familyId }, env.JWT_REFRESH_SECRET,
      { subject: userId, expiresIn: env.JWT_REFRESH_TTL_SECONDS },
    );
    await this.prisma.session.update({
      where: { id: session.id }, data: { refreshTokenHash: sha256(refreshToken) },
    });
    const accessToken = jwt.sign(
      { email: email ?? '', roles, sid: session.id }, env.JWT_ACCESS_SECRET,
      { subject: userId, expiresIn: env.JWT_ACCESS_TTL_SECONDS },
    );
    return { accessToken, refreshToken, expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS };
  }
}
