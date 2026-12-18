import { SessionRequest } from '../../core/request.types';
import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../../core/guards';
import { AuthService } from './auth.service';
@Controller('auth')
export class AuthController {
  constructor(private readonly service: AuthService) {}
  @Post('login')
  async login(
    @Body()
    body: any,
    @Res({
      passthrough: true,
    })
    res: any,
  ) {
    return this.service.login(body, res);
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
