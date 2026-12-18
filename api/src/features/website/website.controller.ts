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
import { Public, SessionGuard, TenantGuard } from '../../core/guards';
import { TenantRequest } from '../../core/request.types';
import { WebsiteService } from './website.service';

@Controller('website')
@UseGuards(SessionGuard, TenantGuard)
export class WebsiteController {
  constructor(private readonly service: WebsiteService) {}

  @Get()
  async get(@Req() req: TenantRequest, @Query() query: any) {
    return this.service.get(req, query);
  }

  @Patch()
  async update(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.update(req, body);
  }

  @Post('media')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 10485760,
        files: 1,
      },
    }),
  )
  async uploadMedia(@Req() req: TenantRequest, @UploadedFile() file: any) {
    return this.service.uploadMedia(req, file);
  }

  @Public()
  @Get('media/:id')
  async getMedia(@Param('id') id: string, @Req() req: any, @Res() res: any) {
    return this.service.getMedia(id, req, res);
  }

  @Post('posts')
  async createPost(@Req() req: TenantRequest, @Body() body: any) {
    return this.service.createPost(req, body);
  }

  @Delete('posts/:id')
  async deletePost(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.service.deletePost(req, id);
  }

  @Public()
  @Get('public/:slug')
  async getPublic(@Param('slug') slug: string) {
    return this.service.getPublic(slug);
  }

  @Public()
  @Post('public/:slug/contact')
  async submitContact(@Param('slug') slug: string, @Body() body: any) {
    return this.service.submitContact(slug, body);
  }
}
