import { Controller, Post, Req, Res } from '@nestjs/common';
import { DevService } from './dev.service';

@Controller('dev')
export class DevController {
  constructor(private readonly devService: DevService) {}

  @Post('seed')
  async seed(
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
  ) {
    const header = req.headers?.authorization;
    const cookie = (req.headers?.cookie ?? '')
      .split(';')
      .map((s: string) => s.trim())
      .find((s: string) => s.startsWith('kora_session='))
      ?.slice(13);

    const token =
      typeof header === 'string' && /^Bearer [0-9a-f]{64}$/.test(header)
        ? header.slice(7)
        : cookie;

    return this.devService.seed(token, res);
  }
}
