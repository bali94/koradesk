import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { validId } from '../../policy';
const scrypt = promisify(scryptCallback);
export type Context = {
  userId: string;
  organisationId: string;
  role: string;
};
export function text(value: unknown, max = 2000) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new BadRequestException('Invalid text');
  return value.trim();
}
export function id(value: unknown) {
  if (!validId(value)) throw new BadRequestException('Invalid identifier');
  return value;
}
export function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + ((await scrypt(password, salt, 64)) as Buffer).toString('hex');
}
export async function passwordMatches(password: string, stored: string) {
  const [salt, digest] = stored.split(':');
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(digest, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
export function staff(c: Context) {
  if (!['admin', 'manager', 'member'].includes(c.role)) throw new ForbiddenException();
}
export function manager(c: Context) {
  if (!['admin', 'manager'].includes(c.role)) throw new ForbiddenException();
}
