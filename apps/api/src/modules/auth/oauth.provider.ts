import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { createPublicKey, type JsonWebKey } from 'crypto';
import * as jwt from 'jsonwebtoken';
import { getEnv, oauthClientId } from '../../common/config/env';
import { ApiError } from '../../common/errors/api-error';

export const OAUTH_VERIFIER = 'OAUTH_VERIFIER';
export const OAUTH_PROVIDERS = ['google', 'apple'] as const;
export type OAuthProviderName = (typeof OAUTH_PROVIDERS)[number];

export function isOAuthProvider(value: string): value is OAuthProviderName {
  return (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

export interface OAuthClaims {
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
}

export interface OAuthVerifier {
  isConfigured(provider: OAuthProviderName): boolean;
  /** Throws ApiError 503 when unconfigured, 401 when the token is invalid. */
  verify(provider: OAuthProviderName, idToken: string): Promise<OAuthClaims>;
}

/** Pure claim checks (unit-tested). Returns an error string or null. */
export function validateIdTokenClaims(
  claims: Record<string, unknown>,
  opts: { clientId: string; issuers: string[]; nowSeconds?: number },
): string | null {
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof claims.sub !== 'string' || !claims.sub) return 'missing sub';
  if (typeof claims.iss !== 'string' || !opts.issuers.includes(claims.iss)) return 'bad issuer';
  const aud = claims.aud;
  const audOk = aud === opts.clientId || (Array.isArray(aud) && aud.includes(opts.clientId));
  if (!audOk) return 'bad audience';
  if (typeof claims.exp !== 'number' || claims.exp <= now) return 'expired';
  return null;
}

function toClaims(claims: Record<string, unknown>): OAuthClaims {
  return {
    providerUserId: String(claims.sub),
    email: typeof claims.email === 'string' && claims.email ? claims.email.toLowerCase() : null,
    // Google sends boolean or "true"; Apple sends boolean or "true" too.
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    displayName: typeof claims.name === 'string' && claims.name ? claims.name : null,
  };
}

/**
 * Real ID-token verification, env-configured:
 * - Google: tokeninfo endpoint (validates signature server-side) + aud/iss/exp.
 * - Apple: RS256 signature against Apple's published JWKS + aud/iss/exp.
 * If GOOGLE_CLIENT_ID / APPLE_CLIENT_ID is unset the provider is reported
 * unconfigured and login returns 503 — sign-in is never faked.
 */
@Injectable()
export class EnvOAuthVerifier implements OAuthVerifier {
  private readonly logger = new Logger('EnvOAuthVerifier');
  private appleKeys: { kid: string; key: JsonWebKey }[] = [];
  private appleKeysFetchedAt = 0;

  isConfigured(provider: OAuthProviderName): boolean {
    return Boolean(oauthClientId(provider, getEnv()));
  }

  async verify(provider: OAuthProviderName, idToken: string): Promise<OAuthClaims> {
    const clientId = oauthClientId(provider, getEnv());
    if (!clientId) {
      throw new ApiError(
        'OAUTH_NOT_CONFIGURED',
        `${provider} sign-in is not configured on this server`,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return provider === 'google'
      ? this.verifyGoogle(idToken, clientId)
      : this.verifyApple(idToken, clientId);
  }

  private async verifyGoogle(idToken: string, clientId: string): Promise<OAuthClaims> {
    let res: Response;
    try {
      res = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      );
    } catch (err) {
      this.logger.error(`Google tokeninfo unreachable: ${String(err)}`);
      throw new ApiError('OAUTH_PROVIDER_UNAVAILABLE', 'Identity provider unreachable',
        HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (!res.ok) throw invalidToken();
    const claims = (await res.json()) as Record<string, unknown>;
    const problem = validateIdTokenClaims(claims, {
      clientId,
      issuers: ['accounts.google.com', 'https://accounts.google.com'],
    });
    if (problem) throw invalidToken();
    return toClaims(claims);
  }

  private async verifyApple(idToken: string, clientId: string): Promise<OAuthClaims> {
    const decoded = jwt.decode(idToken, { complete: true });
    const kid = decoded?.header?.kid;
    if (!decoded || typeof kid !== 'string') throw invalidToken();
    const key = await this.appleKey(kid);
    if (!key) throw invalidToken();
    let payload: jwt.JwtPayload;
    try {
      const pem = createPublicKey({ key, format: 'jwk' }).export({
        type: 'spki', format: 'pem',
      }) as string;
      payload = jwt.verify(idToken, pem, { algorithms: ['RS256'] }) as jwt.JwtPayload;
    } catch {
      throw invalidToken();
    }
    const problem = validateIdTokenClaims(payload as Record<string, unknown>, {
      clientId,
      issuers: ['https://appleid.apple.com'],
    });
    if (problem) throw invalidToken();
    return toClaims(payload as Record<string, unknown>);
  }

  private async appleKey(kid: string): Promise<JsonWebKey | null> {
    const stale = Date.now() - this.appleKeysFetchedAt > 60 * 60 * 1000;
    if (stale || !this.appleKeys.some((k) => k.kid === kid)) {
      try {
        const res = await fetch('https://appleid.apple.com/auth/keys');
        if (!res.ok) return null;
        const body = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
        this.appleKeys = (body.keys ?? [])
          .filter((k): k is JsonWebKey & { kid: string } => typeof k.kid === 'string')
          .map((k) => ({ kid: k.kid, key: k }));
        this.appleKeysFetchedAt = Date.now();
      } catch (err) {
        this.logger.error(`Apple JWKS unreachable: ${String(err)}`);
        return null;
      }
    }
    return this.appleKeys.find((k) => k.kid === kid)?.key ?? null;
  }
}

function invalidToken(): ApiError {
  return new ApiError('OAUTH_INVALID_TOKEN', 'Invalid identity token', HttpStatus.UNAUTHORIZED);
}
