import { SessionRequest } from '../../core/request.types';
import { Body, Controller, Get, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../../core/guards';
import { AuthService } from './auth.service';
@Controller('auth')
export class AuthController {
  constructor(private readonly service: AuthService) {}
  @Get('tenant-branding')
  async tenantBranding(@Query('slug') slug: string) {
    return this.service.tenantBranding(slug);
  }
  @Post('login')
  async login(
    @Body()
    body: any,
    @Req()
    req: any,
    @Res({
      passthrough: true,
    })
    res: any,
  ) {
    return this.service.login(body, res, req);
  }
  @Post('2fa/verify-login')
  async verifyLogin2fa(
    @Body() body: any,
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
  ) {
    return this.service.verifyLogin2fa(body, res, req);
  }
  @Post('2fa/setup')
  @UseGuards(SessionGuard)
  async setup2fa(@Req() req: SessionRequest) {
    return this.service.setup2fa(req);
  }
  @Post('2fa/enable')
  @UseGuards(SessionGuard)
  async enable2fa(@Req() req: SessionRequest, @Body() body: any) {
    return this.service.enable2fa(req, body);
  }
  @Post('2fa/disable')
  @UseGuards(SessionGuard)
  async disable2fa(@Req() req: SessionRequest, @Body() body: any) {
    return this.service.disable2fa(req, body);
  }
  @Post('logout')
  @UseGuards(SessionGuard)
  async logout(
    @Req()
    req: SessionRequest,
    @Res({
      passthrough: true,
    })
    res: any,
  ) {
    return this.service.logout(req, res);
  }
  @Get('me')
  @UseGuards(SessionGuard)
  me(
    @Req()
    req: SessionRequest,
  ) {
    return this.service.me(req);
  }
  @Get('organisations')
  @UseGuards(SessionGuard)
  async organisations(
    @Req()
    req: SessionRequest,
  ) {
    return this.service.organisations(req);
  }
}
