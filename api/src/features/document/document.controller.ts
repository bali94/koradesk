import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { TenantRequest } from '../../core/request.types';
import { DocumentService } from './document.service';

@Controller('documents')
@UseGuards(SessionGuard, TenantGuard)
export class DocumentController {
  constructor(private readonly service: DocumentService) {}

  @Get('folders')
  async listFolders(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.listFolders(req, query);
  }

  @Post('folders')
  async createFolder(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.createFolder(req, body);
  }

  @Patch('folders/:id')
  async updateFolder(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.updateFolder(req, id, body);
  }

  @Delete('folders/:id')
  async deleteFolder(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteFolder(req, id);
  }

  @Get('folders/:id/access')
  async getFolderAccess(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.getFolderAccess(req, id);
  }

  @Put('folders/:id/access')
  async updateFolderAccess(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.updateFolderAccess(req, id, body);
  }

  @Get('folders/:id/files')
  async listFolderFiles(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
  ) {
    return this.service.listFolderFiles(req, id, query);
  }

  @Get('folders/:id/history')
  async getFolderHistory(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
  ) {
    return this.service.getFolderHistory(req, id, query);
  }

  @Get('folders/:id/history/export')
  async exportFolderHistoryCsv(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.exportFolderHistoryCsv(req, id, res);
  }

  @Post('folders/:id/files')
  @UseInterceptors(
    FilesInterceptor('files', 20, {
      limits: {
        fileSize: 15 * 1024 * 1024,
        files: 20,
      },
    }),
  )
  async uploadFilesToFolder(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @UploadedFiles() files: any[],
    @Body() body: any,
  ) {
    return this.service.uploadFilesToFolder(req, id, files || [], body?.notes);
  }

  @Get('files/:id/download')
  async downloadFile(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.downloadFile(req, id, res);
  }

  @Delete('files/:id')
  async deleteFile(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteFile(req, id);
  }
}
