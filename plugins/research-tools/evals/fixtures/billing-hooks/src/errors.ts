const STATUS: Record<string, number> = {
  untrusted_event: 403,
  unknown_event: 422,
};

export class AppError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function toErrorResponse(err: unknown): { status: number; body: { error: string } } {
  if (err instanceof AppError) return { status: STATUS[err.code] ?? 400, body: { error: err.code } };
  return { status: 500, body: { error: 'internal' } };
}
