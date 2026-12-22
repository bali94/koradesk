import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
function checkSameOrigin(reqOrigin: string, hostHeader?: string, forwardedHost?: string): boolean {
  if (!reqOrigin) return false;
  try {
    const originUrl = new URL(reqOrigin);
    const originHost = originUrl.host.toLowerCase();
    const originHostname = originUrl.hostname.toLowerCase();

    const candidates = [forwardedHost, hostHeader]
      .filter((h): h is string => Boolean(h))
      .map((h) => h.toLowerCase().trim().replace(/\/$/, ''));

    for (const cand of candidates) {
      if (cand === originHost) return true;
      const candHostname = cand.split(':')[0];
      if (candHostname === originHostname) return true;
    }

    if (
      (originHostname === 'localhost' || originHostname === '127.0.0.1') &&
      candidates.some((c) => c.includes('localhost') || c.includes('127.0.0.1'))
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function getClientIp(req: any): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.ip || 'unknown';
}

export function isAllowedCorsOrigin(
  requestOrigin: string | undefined,
  allowedOrigins: string[],
): boolean {
  if (!requestOrigin) return true;
  const clean = requestOrigin.replace(/\/$/, '').toLowerCase();
  const normalizedAllowed = allowedOrigins.map((o) => o.toLowerCase());
  if (normalizedAllowed.includes('*') || normalizedAllowed.includes(clean)) {
    return true;
  }
  try {
    const parsed = new URL(clean);
    if (
      parsed.hostname === 'koradesk.net' ||
      parsed.hostname === 'www.koradesk.net' ||
      parsed.hostname.endsWith('.koradesk.net')
    ) {
      return parsed.protocol === 'https:';
    }
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function bootstrap() {
  if (!process.env.DATABASE_URL && !process.env.PGHOST)
    throw new Error('DATABASE_URL or PGHOST is required');
  const app = await NestFactory.create(AppModule);
  try {
    app.getHttpAdapter().getInstance().disable('x-powered-by');
  } catch {
    // ignore if non-express adapter
  }
  app.setGlobalPrefix('api');
  const allowedOrigins = (process.env.WEB_ORIGIN ?? 'http://localhost:8080')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  const attempts = new Map<
    string,
    {
      count: number;
      until: number;
    }
  >();
  const rateLimit = (key: string, maxRequests: number, windowMs: number): boolean => {
    const now = Date.now();
    if (attempts.size > 5000) {
      for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
    }
    const existing = attempts.get(key);
    const counter =
      existing && existing.until > now
        ? existing
        : {
            count: 0,
            until: now + windowMs,
          };
    counter.count++;
    attempts.set(key, counter);
    return counter.count <= maxRequests;
  };

  app.use((req: any, res: any, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const reqOrigin = req.headers.origin ? req.headers.origin.replace(/\/$/, '') : '';
    const isSameOrigin = checkSameOrigin(
      reqOrigin,
      req.headers.host,
      req.headers['x-forwarded-host'] as string | undefined,
    );
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.headers.origin &&
      !isSameOrigin &&
      !isAllowedCorsOrigin(reqOrigin, allowedOrigins)
    )
      return res.status(403).json({
        message: 'Origine refusée',
      });
    const clientIp = getClientIp(req);
    if (req.path === '/api/auth/login') {
      if (!rateLimit(`login:${clientIp}`, 30, 60_000)) {
        return res.status(429).json({
          message: 'Trop de tentatives, réessayez dans une minute',
        });
      }
    }
    if (
      req.method === 'POST' &&
      /^\/api\/website\/public\/[^/]+\/contact$/.test(req.path)
    ) {
      if (!rateLimit(`contact:${clientIp}`, 5, 10 * 60_000)) {
        return res.status(429).json({
          message: 'Trop de demandes envoyées. Veuillez réessayer dans quelques minutes.',
        });
      }
    }
    next();
  });
  app.enableCors({
    origin: (requestOrigin: any, callback: any) => {
      callback(null, isAllowedCorsOrigin(requestOrigin, allowedOrigins));
    },
    credentials: true,
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Organisation-Id'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  });
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? '127.0.0.1');
}
