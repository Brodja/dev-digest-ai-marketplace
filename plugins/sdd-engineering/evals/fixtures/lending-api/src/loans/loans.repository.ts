import type { Loan } from './loan';

export const LOANS_REPOSITORY = Symbol('LoansRepository');

export interface LoansRepository {
  /** Every loan, returned ones included, ordered by id. */
  findAll(): Promise<Loan[]>;
  findById(id: number): Promise<Loan | null>;
}
