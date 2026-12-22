import { Injectable } from '@nestjs/common';
import type { Loan } from './loan';
import type { LoansRepository } from './loans.repository';

const SEED: Loan[] = [
  { id: 1, memberId: 11, title: 'The Left Hand of Darkness', dueDate: '2026-11-02', returnedOn: null },
  { id: 2, memberId: 12, title: 'Kindred', dueDate: '2026-11-20', returnedOn: '2026-11-18' },
  { id: 3, memberId: 11, title: 'Solaris', dueDate: '2027-01-15', returnedOn: null },
];

@Injectable()
export class InMemoryLoansRepository implements LoansRepository {
  constructor(private readonly loans: Loan[] = SEED) {}

  async findAll(): Promise<Loan[]> {
    return [...this.loans].sort((a, b) => a.id - b.id);
  }

  async findById(id: number): Promise<Loan | null> {
    return this.loans.find((loan) => loan.id === id) ?? null;
  }
}
