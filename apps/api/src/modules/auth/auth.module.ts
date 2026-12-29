import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { createMailProvider, MAIL_PROVIDER } from './mail.provider';
import { EnvOAuthVerifier, OAUTH_VERIFIER } from './oauth.provider';
import { PasswordService } from './password.service';
import { createSmsProvider, SMS_PROVIDER } from './sms.provider';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    { provide: MAIL_PROVIDER, useFactory: createMailProvider },
    { provide: SMS_PROVIDER, useFactory: createSmsProvider },
    { provide: OAUTH_VERIFIER, useClass: EnvOAuthVerifier },
  ],
  exports: [AuthService],
})
export class AuthModule {}
