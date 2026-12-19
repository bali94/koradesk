import { Module } from '@nestjs/common';
import { DocumentModule } from '../document/document.module';
import { AccountingController } from './accounting.controller';
import { AccountingService } from './accounting.service';

@Module({
  imports: [DocumentModule],
  controllers: [AccountingController],
  providers: [AccountingService],
})
export class AccountingModule {}
