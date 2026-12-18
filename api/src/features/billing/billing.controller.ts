import { SessionRequest } from '../../core/request.types';
import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../../core/guards';
import { BillingService } from './billing.service';
@Controller('billing')
@UseGuards(SessionGuard)
export class BillingController {
  constructor(private readonly service: BillingService) {}
  @Get()
  async get(
    @Req()
    req: SessionRequest,
  ) {
    return this.service.get(req);
  }
}
