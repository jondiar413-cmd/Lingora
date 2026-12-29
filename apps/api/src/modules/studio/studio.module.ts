import { Module } from '@nestjs/common';
import { AiGatewayModule } from '../ai-gateway/ai-gateway.module';
import { StudioController } from './studio.controller';
import { StudioService } from './studio.service';

@Module({
  imports: [AiGatewayModule],
  controllers: [StudioController],
  providers: [StudioService],
})
export class StudioModule {}
