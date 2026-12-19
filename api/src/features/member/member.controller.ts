import { TenantRequest } from '../../core/request.types';
import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { MemberService } from './member.service';
@Controller('members')
@UseGuards(SessionGuard, TenantGuard)
export class MemberController {
  constructor(private readonly service: MemberService) {}
  @Get()
  async list(
    @Req()
    req: TenantRequest,
  ) {
    return this.service.list(req);
  }
  @Post()
  async create(
    @Req()
    req: TenantRequest,
    @Body()
    body: any,
  ) {
    return this.service.create(req, body);
  }
  @Post(':userId/reset-2fa')
  async reset2fa(@Req() req: TenantRequest, @Param('userId') userId: string) {
    return this.service.reset2fa(req, userId);
  }
}
