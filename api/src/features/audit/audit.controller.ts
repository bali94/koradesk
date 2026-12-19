import { Controller, Get, Query, Req, Res, UseGuards } from '@nestjs/common';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { TenantRequest } from '../../core/request.types';
import { AuditService } from './audit.service';

@Controller('audit')
@UseGuards(SessionGuard, TenantGuard)
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Get()
  async list(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.list(req, query);
  }

  @Get('export')
  async exportCsv(@Req() req: TenantRequest, @Query() query: any, @Res() res: any) {
    return this.service.exportCsv(req, query, res);
  }
}
