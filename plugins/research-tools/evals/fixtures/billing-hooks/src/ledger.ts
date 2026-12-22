import { AppError } from './errors.js';

const KNOWN = new Set(['payment.succeeded', 'payment.refunded']);

export async function recordEvent(event: unknown): Promise<void> {
  const type = (event as { type?: string } | null)?.type ?? '';
  if (!KNOWN.has(type)) throw new AppError('unknown_event');
}
