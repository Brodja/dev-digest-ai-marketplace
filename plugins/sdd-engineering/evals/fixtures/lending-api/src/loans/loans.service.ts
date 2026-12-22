import { Inject, Injectable } from '@nestjs/common';
import { isOpen, type Loan } from './loan';
import { LOANS_REPOSITORY, type LoansRepository } from './loans.repository';

@Injectable()
export class LoansService {
  constructor(@Inject(LOANS_REPOSITORY) private readonly loans: LoansRepository) {}

  /** Loans that are not returned yet, ordered by id. */
  async listOpen(): Promise<Loan[]> {
    return (await this.loans.findAll()).filter(isOpen);
  }

  async findById(id: number): Promise<Loan | null> {
    return this.loans.findById(id);
  }
}
