import { TenantRequest } from '../../core/request.types';
import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { MessageService } from './message.service';
@Controller('messages')
@UseGuards(SessionGuard, TenantGuard)
export class MessageController {
  constructor(private readonly service: MessageService) {}
  @Get()
  async list(
    @Req()
    req: TenantRequest,
    @Query('peer')
    peer: unknown,
  ) {
    return this.service.list(req, peer);
  }
  @Post()
  async send(
    @Req()
    req: TenantRequest,
    @Body()
    body: any,
  ) {
    return this.service.send(req, body);
  }
}
