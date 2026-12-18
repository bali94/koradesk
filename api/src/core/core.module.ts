import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { SessionGuard, TenantGuard } from './guards';
import { NotificationBus } from './notification-bus.service';
@Global()
@Module({
  providers: [DatabaseService, NotificationBus, SessionGuard, TenantGuard],
  exports: [DatabaseService, NotificationBus, SessionGuard, TenantGuard],
})
export class CoreModule {}
