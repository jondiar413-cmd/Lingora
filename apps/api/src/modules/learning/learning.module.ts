import { Module } from '@nestjs/common';
import { LearningController } from './learning.controller';
import { LearningService } from './learning.service';
import { PlacementService } from './placement.service';
@Module({ controllers: [LearningController], providers: [LearningService, PlacementService] })
export class LearningModule {}
