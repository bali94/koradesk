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
import { Public, SessionGuard, TenantGuard } from '../../core/guards';
import { TenantRequest } from '../../core/request.types';
import { DocumentService } from './document.service';

@Controller('documents')
@UseGuards(SessionGuard, TenantGuard)
export class DocumentController {
  constructor(private readonly service: DocumentService) {}

  @Get('search')
  async searchFiles(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.searchFiles(req, query);
  }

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

  @Post('folders/bulk-delete')
  async bulkDeleteFolders(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.bulkDeleteFolders(req, body?.ids);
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

  @Get('folders/:id/zip')
  async downloadFolderZip(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.downloadFolderZip(req, id, res);
  }

  @Get('folders/:id/deposit-links')
  async listDepositLinks(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.listDepositLinks(req, id);
  }

  @Post('folders/:id/deposit-links')
  async createDepositLink(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.createDepositLink(req, id, body);
  }

  @Patch('deposit-links/:linkId')
  async updateDepositLink(
    @Req() req: TenantRequest,
    @Param('linkId') linkId: string,
    @Body() body: any,
  ) {
    return this.service.updateDepositLink(req, linkId, body);
  }

  @Delete('deposit-links/:linkId')
  async deleteDepositLink(
    @Req() req: TenantRequest,
    @Param('linkId') linkId: string,
  ) {
    return this.service.deleteDepositLink(req, linkId);
  }

  @Post('folders/:id/files')
  @UseInterceptors(
    FilesInterceptor('files', 50, {
      limits: {
        fileSize: 100 * 1024 * 1024,
        files: 50,
      },
    }),
  )
  async uploadFilesToFolder(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @UploadedFiles() files: any[],
    @Body() body: any,
  ) {
    return this.service.uploadFilesToFolder(req, id, files || [], body?.notes, body?.period_label);
  }

  @Patch('files/:id')
  async updateFileMetadata(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.updateFileMetadata(req, id, body);
  }

  @Get('files/:id/preview')
  async previewFile(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.downloadFile(req, id, res, true);
  }

  @Get('files/:id/download')
  async downloadFile(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.downloadFile(req, id, res, false);
  }

  @Post('files/bulk-delete')
  async bulkDeleteFiles(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.bulkDeleteFiles(req, body?.ids);
  }

  @Delete('files/:id')
  async deleteFile(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteFile(req, id);
  }

  /* --- Portail public de dépôt client (sans compte KoraDesk) --- */
  @Public()
  @Get('portal/:token')
  async getPublicDepositInfo(@Param('token') token: string) {
    return this.service.getPublicDepositInfo(token);
  }

  @Public()
  @Post('portal/:token/upload')
  @UseInterceptors(
    FilesInterceptor('files', 50, {
      limits: {
        fileSize: 100 * 1024 * 1024,
        files: 50,
      },
    }),
  )
  async uploadPublicDepositFiles(
    @Param('token') token: string,
    @UploadedFiles() files: any[],
    @Body() body: any,
  ) {
    return this.service.uploadPublicDepositFiles(token, files || [], body);
  }
}
