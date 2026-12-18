import { TenantRequest } from '../../core/request.types';
import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { ReviewService } from './review.service';
@Controller('reviews')
@UseGuards(SessionGuard, TenantGuard)
export class ReviewController {
  constructor(private readonly service: ReviewService) {}
  @Get()
  async list(
    @Req()
    req: TenantRequest,
    @Query()
    query: any,
  ) {
    return this.service.list(req, query);
  }
  @Post()
  async save(
    @Req()
    req: TenantRequest,
    @Body()
    body: any,
  ) {
    return this.service.save(req, body);
  }
  @Post('clock-in')
  async clockIn(
    @Req()
    req: TenantRequest,
    @Body()
    body: any,
  ) {
    return this.service.clockIn(req, body);
  }
  @Post('clock-out')
  async clockOut(
    @Req()
    req: TenantRequest,
    @Body()
    body: any,
  ) {
    return this.service.clockOut(req, body);
  }
  @Delete(':id')
  async delete(
    @Req()
    req: TenantRequest,
    @Param('id')
    reviewId: string,
  ) {
    return this.service.delete(req, reviewId);
  }
}
