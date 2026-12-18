import { TenantRequest } from '../../core/request.types';
import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { NotificationService } from './notification.service';
@Controller('notifications')
@UseGuards(SessionGuard, TenantGuard)
export class NotificationController {
  constructor(private readonly service: NotificationService) {}
  @Get()
  list(
    @Req()
    req: TenantRequest,
  ) {
    return this.service.list(req);
  }
  @Post('read')
  async read(
    @Req()
    req: TenantRequest,
    @Body()
    b: any,
  ) {
    return this.service.read(req, b);
  }
  @Get('stream')
  async stream(
    @Req()
    req: TenantRequest,
    @Res()
    res: any,
  ) {
    return this.service.stream(req, res);
  }
}
