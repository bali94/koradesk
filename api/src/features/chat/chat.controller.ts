import { TenantRequest } from '../../core/request.types';
import {
  Body,
  Controller,
  Get,
  Param,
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
import { ChatService } from './chat.service';
@Controller('chat')
@UseGuards(SessionGuard, TenantGuard)
export class ChatController {
  constructor(private readonly service: ChatService) {}
  @Get('groups')
  async groups(
    @Req()
    req: TenantRequest,
  ) {
    return this.service.groups(req);
  }
  @Post('groups')
  async create(
    @Req()
    req: TenantRequest,
    @Body()
    b: any,
  ) {
    return this.service.create(req, b);
  }
  @Get('messages')
  async messages(
    @Req()
    req: TenantRequest,
    @Query()
    q: any,
  ) {
    return this.service.messages(req, q);
  }
  @Post('messages')
  async send(
    @Req()
    req: TenantRequest,
    @Body()
    b: any,
  ) {
    return this.service.send(req, b);
  }
  @Post('files')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 10485760,
        files: 1,
        fields: 2,
      },
    }),
  )
  async upload(
    @Req()
    req: TenantRequest,
    @Body()
    b: any,
    @UploadedFile()
    file: any,
  ) {
    return this.service.upload(req, b, file);
  }
  @Get('files/:id')
  async download(
    @Req()
    req: TenantRequest,
    @Param('id')
    fileId: string,
    @Res()
    res: any,
  ) {
    return this.service.download(req, fileId, res);
  }
  @Post('presence')
  async heartbeat(
    @Req()
    req: TenantRequest,
    @Body()
    b: any,
  ) {
    return this.service.heartbeat(req, b);
  }
  @Get('presence')
  async presence(
    @Req()
    req: TenantRequest,
  ) {
    return this.service.presence(req);
  }
}
