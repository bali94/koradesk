import { SessionRequest } from '../../core/request.types';
import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { CreateOrganisationDto } from './create-organisation.dto';
import { SessionGuard } from '../../core/guards';
import { OperatorService } from './operator.service';
@Controller('operator')
@UseGuards(SessionGuard)
export class OperatorController {
  constructor(private readonly service: OperatorService) {}
  @Post('organisations')
  create(@Req() req: SessionRequest, @Body() body: CreateOrganisationDto) {
    return this.service.create(req, body);
  }
  @Get('organisations')
  async list(
    @Req()
    req: SessionRequest,
  ) {
    return this.service.list(req);
  }
  @Patch('organisations/:id/subscription')
  async update(
    @Req()
    req: SessionRequest,
    @Param('id')
    org: string,
    @Body()
    body: any,
  ) {
    return this.service.update(req, org, body);
  }
}
