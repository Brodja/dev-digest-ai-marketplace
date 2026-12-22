import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../errors.js';

const digest = (body: unknown): Buffer =>
  createHmac('sha256', process.env.HOOK_KEY ?? '').update(JSON.stringify(body)).digest();

/** Throws when the header is missing or does not belong to this body. */
export function assertTrusted(header: string | string[] | undefined, body: unknown): void {
  const given = Buffer.from(typeof header === 'string' ? header : '', 'hex');
  const expected = digest(body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new AppError('untrusted_event');
  }
}
