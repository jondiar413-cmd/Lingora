import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(10).max(128),
  displayName: z.string().min(1).max(80),
  nativeLanguage: z.string().min(2).max(10).optional(),
  device: z.object({
    platform: z.enum(['ios', 'android', 'web']),
    name: z.string().max(80).optional(),
    pushToken: z.string().max(512).optional(),
  }).optional(),
});
export type RegisterDto = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
  device: registerSchema.shape.device,
});
export type LoginDto = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(20) });
export type RefreshDto = z.infer<typeof refreshSchema>;

export const emailRequestSchema = z.object({ email: z.string().email().max(254) });
export type EmailRequestDto = z.infer<typeof emailRequestSchema>;

export const verifyEmailConfirmSchema = z.object({ token: z.string().min(20).max(512) });
export type VerifyEmailConfirmDto = z.infer<typeof verifyEmailConfirmSchema>;

export const passwordResetConfirmSchema = z.object({
  token: z.string().min(20).max(512),
  newPassword: z.string().min(8).max(128),
});
export type PasswordResetConfirmDto = z.infer<typeof passwordResetConfirmSchema>;

export const oauthLoginSchema = z.object({
  idToken: z.string().min(20).max(8192),
  displayName: z.string().min(1).max(80).optional(),
  device: registerSchema.shape.device,
});
export type OAuthLoginDto = z.infer<typeof oauthLoginSchema>;

const phoneSchema = z.string().min(8).max(20)
  .regex(/^\+?[1-9][\d\s\-()]{6,18}$/, 'Phone must be in international (E.164) format');

export const otpRequestSchema = z.object({ phone: phoneSchema });
export type OtpRequestDto = z.infer<typeof otpRequestSchema>;

export const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
  displayName: z.string().min(1).max(80).optional(),
  device: registerSchema.shape.device,
});
export type OtpVerifyDto = z.infer<typeof otpVerifySchema>;
