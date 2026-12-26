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
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { SessionGuard, TenantGuard } from '../../core/guards';
import { TenantRequest } from '../../core/request.types';
import { AccountingService } from './accounting.service';

@Controller('accounting')
@UseGuards(SessionGuard, TenantGuard)
export class AccountingController {
  constructor(private readonly service: AccountingService) {}

  /* --- 1. Lettres de mission & Profil Cabinet --- */
  @Get('mission-letters/defaults')
  async getMissionLetterDefaults(@Req() req: TenantRequest) {
    return this.service.getMissionLetterDefaults(req);
  }

  @Patch('settings')
  async saveCabinetSettings(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.saveCabinetSettings(req, body);
  }

  @Post('logo')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 5242880,
        files: 1,
      },
    }),
  )
  async uploadCabinetLogo(@Req() req: TenantRequest, @UploadedFile() file: any) {
    return this.service.uploadCabinetLogo(req, file);
  }

  @Delete('logo')
  async removeCabinetLogo(@Req() req: TenantRequest) {
    return this.service.removeCabinetLogo(req);
  }

  @Post('media')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 5242880,
        files: 1,
      },
    }),
  )
  async uploadLetterMedia(@Req() req: TenantRequest, @UploadedFile() file: any) {
    return this.service.uploadLetterMedia(req, file);
  }

  /* --- Profils Clients (réutilisables pour Lettres de mission, FNE, Banque) --- */
  @Get('clients')
  async listClientProfiles(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.listClientProfiles(req, query);
  }

  @Post('clients')
  async createClientProfile(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.createClientProfile(req, body);
  }

  @Patch('clients/:id')
  async updateClientProfile(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.updateClientProfile(req, id, body);
  }

  @Post('clients/bulk-delete')
  async bulkDeleteClientProfiles(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.bulkDeleteClientProfiles(req, body?.ids);
  }

  @Delete('clients/:id')
  async deleteClientProfile(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteClientProfile(req, id);
  }

  @Get('mission-letters')
  async listMissionLetters(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.listMissionLetters(req, query);
  }

  @Get('mission-letters/:id')
  async getMissionLetter(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.getMissionLetter(req, id);
  }

  @Post('mission-letters')
  async createMissionLetter(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.createMissionLetter(req, body);
  }

  @Patch('mission-letters/:id')
  async updateMissionLetter(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.updateMissionLetter(req, id, body);
  }

  @Post('mission-letters/bulk-delete')
  async bulkDeleteMissionLetters(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.bulkDeleteMissionLetters(req, body?.ids);
  }

  @Delete('mission-letters/:id')
  async deleteMissionLetter(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteMissionLetter(req, id);
  }

  @Get('mission-letters/:id/docx')
  async downloadMissionLetterDocx(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.downloadMissionLetterDocx(req, id, res);
  }

  @Get('mission-letters/:id/pdf')
  async downloadMissionLetterPdf(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.downloadMissionLetterPdf(req, id, res);
  }

  @Post('mission-letters/:id/save-to-folder')
  async saveMissionLetterToFolder(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.saveMissionLetterToFolder(req, id, body);
  }

  /* --- 2. Import Massif Factures FNE --- */
  @Get('fne/batches')
  async listFneBatches(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.listFneBatches(req, query);
  }

  @Get('fne/batches/:id')
  async getFneBatch(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
  ) {
    return this.service.getFneBatch(req, id, query);
  }

  @Post('fne/import')
  @UseInterceptors(
    FilesInterceptor('files', 100, {
      limits: {
        fileSize: 104857600,
        files: 100,
      },
    }),
  )
  async importFneInvoices(
    @Req() req: TenantRequest,
    @Body() body: any,
    @UploadedFiles() files: any[],
  ) {
    return this.service.importFneInvoices(req, body, files);
  }

  @Get('fne/invoices/:id/file')
  async getFneInvoiceFile(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query('download') download: string,
    @Res() res: any,
  ) {
    return this.service.getFneInvoiceFile(req, id, res, download === '1');
  }

  @Patch('fne/invoices/:id')
  async updateFneInvoice(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.updateFneInvoice(req, id, body);
  }

  @Post('fne/batches/bulk-delete')
  async bulkDeleteFneBatches(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.bulkDeleteFneBatches(req, body?.ids);
  }

  @Delete('fne/batches/:id')
  async deleteFneBatch(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteFneBatch(req, id);
  }

  @Post('fne/invoices/bulk-delete')
  async bulkDeleteFneInvoices(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.bulkDeleteFneInvoices(req, body?.ids);
  }

  @Delete('fne/invoices/:id')
  async deleteFneInvoice(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteFneInvoice(req, id);
  }

  @Get('fne/batches/:id/analysis')
  async getFneBatchAnalysis(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
  ) {
    return this.service.getFneBatchAnalysis(req, id, query);
  }

  @Get('fne/batches/:id/analysis/pdf')
  async downloadFneBatchAnalysisPdf(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
    @Res() res: any,
  ) {
    return this.service.downloadFneBatchAnalysisPdf(req, id, query, res);
  }

  @Get('fne/batches/:id/anomalies/pdf')
  async downloadFneBatchAnomaliesPdf(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.downloadFneBatchAnomaliesPdf(req, id, res);
  }

  @Get('fne/batches/:id/export')
  async exportFneBatch(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
    @Res() res: any,
  ) {
    return this.service.exportFneBatch(req, id, query?.format || 'csv', res, query);
  }

  @Post('fne/batches/:id/save-to-folder')
  async saveFneBatchToFolder(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.saveFneBatchToFolder(req, id, body);
  }

  @Post('fne/import-from-document/:docId')
  async importFneFromDocument(
    @Req() req: TenantRequest,
    @Param('docId') docId: string,
    @Body() body: any,
  ) {
    return this.service.importFneFromDocument(req, docId, body);
  }

  @Post('fne/import-from-folder/:folderId')
  async importFneFromFolder(
    @Req() req: TenantRequest,
    @Param('folderId') folderId: string,
    @Body() body: any,
  ) {
    return this.service.importFneFromFolder(req, folderId, body);
  }

  /* --- 3. Relevés Bancaires & Rapprochement --- */
  @Get('bank/statements')
  async listBankStatements(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.listBankStatements(req, query);
  }

  @Get('bank/statements/:id')
  async getBankStatement(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
  ) {
    return this.service.getBankStatement(req, id, query);
  }

  @Get('bank/statements/:id/file')
  async getBankStatementFile(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query('download') download: string,
    @Res() res: any,
  ) {
    return this.service.getBankStatementFile(req, id, res, download === '1');
  }

  @Post('bank/import')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 15728640,
        files: 1,
      },
    }),
  )
  async importBankStatement(
    @Req() req: TenantRequest,
    @Body() body: any,
    @UploadedFile() file: any,
  ) {
    return this.service.importBankStatement(req, body, file);
  }

  @Post('bank/statements/:id/reconcile')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 10485760,
        files: 1,
      },
    }),
  )
  async reconcileBankStatement(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @UploadedFile() file: any,
  ) {
    return this.service.reconcileBankStatement(req, id, file);
  }

  @Post('bank/statements/bulk-delete')
  async bulkDeleteBankStatements(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.bulkDeleteBankStatements(req, body?.ids);
  }

  @Delete('bank/statements/:id')
  async deleteBankStatement(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteBankStatement(req, id);
  }

  @Get('bank/statements/:id/analysis')
  async getBankStatementAnalysis(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
  ) {
    return this.service.getBankStatementAnalysis(req, id, query);
  }

  @Get('bank/statements/:id/analysis/pdf')
  async downloadBankStatementAnalysisPdf(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
    @Res() res: any,
  ) {
    return this.service.downloadBankStatementAnalysisPdf(req, id, query, res);
  }

  @Get('bank/statements/:id/export')
  async exportBankStatement(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
    @Res() res: any,
  ) {
    return this.service.exportBankStatement(req, id, query?.format || 'csv', res, query);
  }

  @Post('bank/statements/:id/save-to-folder')
  async saveBankStatementToFolder(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.saveBankStatementToFolder(req, id, body);
  }

  @Post('bank/import-from-document/:docId')
  async importBankFromDocument(
    @Req() req: TenantRequest,
    @Param('docId') docId: string,
    @Body() body: any,
  ) {
    return this.service.importBankFromDocument(req, docId, body);
  }

  /* --- 4. Balances des Comptes → Sage 100 i7 & Révision SYSCOHADA --- */
  @Get('balances')
  async listBalances(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.listBalances(req, query);
  }

  @Get('balances/:id')
  async getBalance(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.getBalance(req, id);
  }

  @Get('balances/:id/file')
  async getBalanceFile(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query('download') download: string,
    @Res() res: any,
  ) {
    return this.service.getBalanceFile(req, id, res, download === '1');
  }

  @Post('balances/import')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 15728640,
        files: 1,
      },
    }),
  )
  async importBalance(
    @Req() req: TenantRequest,
    @Body() body: any,
    @UploadedFile() file: any,
  ) {
    return this.service.importBalance(req, body, file);
  }

  @Post('balances/import-from-document/:docId')
  async importBalanceFromDocument(
    @Req() req: TenantRequest,
    @Param('docId') docId: string,
    @Body() body: any,
  ) {
    return this.service.importBalanceFromDocument(req, docId, body);
  }

  @Patch('balances/:id/accounts/:index')
  async updateBalanceAccount(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Param('index') index: string,
    @Body() body: any,
  ) {
    return this.service.updateBalanceAccount(req, id, index, body);
  }

  @Post('balances/bulk-delete')
  async bulkDeleteBalances(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.bulkDeleteBalances(req, body?.ids);
  }

  @Delete('balances/:id')
  async deleteBalance(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deleteBalance(req, id);
  }

  @Get('balances/:id/analysis')
  async getBalanceAnalysis(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.getBalanceAnalysis(req, id);
  }

  @Get('balances/:id/analysis/pdf')
  async downloadBalanceAnalysisPdf(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Res() res: any,
  ) {
    return this.service.downloadBalanceAnalysisPdf(req, id, res);
  }

  @Get('balances/:id/export')
  async exportBalance(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Query() query: any,
    @Res() res: any,
  ) {
    return this.service.exportBalance(req, id, query?.format || 'sage', res, query);
  }

  @Post('balances/:id/save-to-folder')
  async saveBalanceToFolder(
    @Req() req: TenantRequest,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.service.saveBalanceToFolder(req, id, body);
  }
}
