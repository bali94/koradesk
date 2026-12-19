import { Global, Module } from '@nestjs/common';
import { AuditLogger } from './audit-logger.service';
import { DatabaseService } from './database.service';
import { SessionGuard, TenantGuard } from './guards';
import { NotificationBus } from './notification-bus.service';
@Global()
@Module({
  providers: [DatabaseService, NotificationBus, AuditLogger, SessionGuard, TenantGuard],
  exports: [DatabaseService, NotificationBus, AuditLogger, SessionGuard, TenantGuard],
})
export class CoreModule {}
