import { Module } from '@nestjs/common';
import { CoreModule } from './core/core.module';
import { AuthModule } from './features/auth/auth.module';
import { BillingModule } from './features/billing/billing.module';
import { CategoryModule } from './features/category/category.module';
import { ChatModule } from './features/chat/chat.module';
import { HealthModule } from './features/health/health.module';
import { MemberModule } from './features/member/member.module';
import { MessageModule } from './features/message/message.module';
import { NotificationModule } from './features/notification/notification.module';
import { OperatorModule } from './features/operator/operator.module';
import { ProjectModule } from './features/project/project.module';
import { ReviewModule } from './features/review/review.module';
import { TicketModule } from './features/ticket/ticket.module';
import { DevModule } from './features/dev/dev.module';
import { WebsiteModule } from './features/website/website.module';
import { AccountingModule } from './features/accounting/accounting.module';
import { AuditModule } from './features/audit/audit.module';
import { DocumentModule } from './features/document/document.module';
@Module({
  imports: [
    CoreModule,
    AuthModule,
    TicketModule,
    ProjectModule,
    BillingModule,
    OperatorModule,
    CategoryModule,
    ReviewModule,
    MessageModule,
    ChatModule,
    NotificationModule,
    HealthModule,
    MemberModule,
    WebsiteModule,
    AccountingModule,
    DocumentModule,
    AuditModule,
    DevModule,
  ],
})
export class AppModule {}
