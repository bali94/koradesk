import { TenantRequest } from '../../core/request.types';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { ProjectService } from './project.service';
@Controller('projects')
@UseGuards(SessionGuard, TenantGuard)
export class ProjectController {
  constructor(private readonly service: ProjectService) {}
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
  @Delete(':id')
  async remove(
    @Req()
    req: TenantRequest,
    @Param('id')
    projectId: string,
  ) {
    return this.service.remove(req, projectId);
  }
  @Get(':id/milestones')
  async milestones(
    @Req()
    req: TenantRequest,
    @Param('id')
    projectId: string,
  ) {
    return this.service.milestones(req, projectId);
  }
  @Post(':id/milestones')
  async milestone(
    @Req()
    req: TenantRequest,
    @Param('id')
    projectId: string,
    @Body()
    body: any,
  ) {
    return this.service.milestone(req, projectId, body);
  }
  @Patch(':projectId/milestones/:milestoneId')
  async complete(
    @Req()
    req: TenantRequest,
    @Param('projectId')
    projectId: string,
    @Param('milestoneId')
    milestoneId: string,
    @Body()
    body: any,
  ) {
    return this.service.complete(req, projectId, milestoneId, body);
  }
}
