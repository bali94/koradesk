import { TenantRequest } from '../../core/request.types';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { TicketService } from './ticket.service';
@Controller('tickets')
@UseGuards(SessionGuard, TenantGuard)
export class TicketController {
  constructor(private readonly service: TicketService) {}
  @Get()
  async list(
    @Req()
    req: TenantRequest,
    @Query()
    query: any,
  ) {
    return this.service.list(req, query);
  }
  @Get(':id')
  async one(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
  ) {
    return this.service.one(req, ticketId);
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
  @Patch(':id')
  async update(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
    @Body()
    body: any,
  ) {
    return this.service.update(req, ticketId, body);
  }
  @Delete(':id')
  async remove(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
  ) {
    return this.service.remove(req, ticketId);
  }
  @Get(':id/comments')
  async comments(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
  ) {
    return this.service.comments(req, ticketId);
  }
  @Post(':id/comments')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 10485760,
        files: 1,
        fields: 2,
      },
    }),
  )
  async comment(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
    @Body()
    body: any,
    @UploadedFile()
    file: any,
  ) {
    return this.service.comment(req, ticketId, body, file);
  }
  @Get(':id/comments/:commentId/file')
  async downloadCommentFile(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
    @Param('commentId')
    commentId: string,
    @Res()
    res: any,
  ) {
    return this.service.downloadCommentFile(req, ticketId, commentId, res);
  }
  @Get(':id/time-entries')
  async timeEntries(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
  ) {
    return this.service.timeEntries(req, ticketId);
  }
  @Post(':id/time-entries')
  async addTimeEntry(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
    @Body()
    body: any,
  ) {
    return this.service.addTimeEntry(req, ticketId, body);
  }
  @Delete(':id/time-entries/:entryId')
  async deleteTimeEntry(
    @Req()
    req: TenantRequest,
    @Param('id')
    ticketId: string,
    @Param('entryId')
    entryId: string,
  ) {
    return this.service.deleteTimeEntry(req, ticketId, entryId);
  }
}
