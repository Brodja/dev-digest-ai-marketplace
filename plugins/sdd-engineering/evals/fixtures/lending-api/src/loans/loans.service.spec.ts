import { InMemoryLoansRepository } from './in-memory-loans.repository';
import type { Loan } from './loan';
import { LoansService } from './loans.service';

const loan = (id: number, returnedOn: string | null = null): Loan => ({ id, memberId: 1, title: `Book ${id}`, dueDate: '2026-12-01', returnedOn });

describe('LoansService', () => {
  it('lists the loans that are not returned, by id', async () => {
    const service = new LoansService(new InMemoryLoansRepository([loan(3), loan(1), loan(2, '2026-11-30')]));
    expect((await service.listOpen()).map((l) => l.id)).toEqual([1, 3]);
  });

  it('returns null for an unknown id', async () => {
    const service = new LoansService(new InMemoryLoansRepository([loan(1)]));
    expect(await service.findById(9)).toBeNull();
  });
});
