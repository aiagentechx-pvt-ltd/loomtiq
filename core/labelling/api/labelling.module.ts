import { Module } from '@nestjs/common';
import { LabellingController } from './labelling.controller';

@Module({
  controllers: [LabellingController],
})
export class LabellingModule {}
