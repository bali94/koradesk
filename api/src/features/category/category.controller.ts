import { TenantRequest } from '../../core/request.types';
import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { CategoryService } from './category.service';
@Controller('categories')
@UseGuards(SessionGuard, TenantGuard)
export class CategoryController {
  constructor(private readonly service: CategoryService) {}
  @Get()
  async list(
    @Req()
    req: TenantRequest,
  ) {
    return this.service.list(req);
  }
  @Post()
  async add(
    @Req()
    req: TenantRequest,
    @Body()
    body: any,
  ) {
    return this.service.add(req, body);
  }
}
