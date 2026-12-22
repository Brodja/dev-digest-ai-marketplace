import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const LoanResponse = z.object({
  id: z.number().int().positive(),
  memberId: z.number().int().positive(),
  title: z.string(),
  dueDate: isoDate,
  returnedOn: isoDate.nullable(),
});
export type LoanResponse = z.infer<typeof LoanResponse>;

export const ErrorResponse = z.object({ error: z.string(), message: z.string() });
export type ErrorResponse = z.infer<typeof ErrorResponse>;
