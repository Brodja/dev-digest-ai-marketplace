import { Controller, Get, NotFoundException, Param, ParseIntPipe } from '@nestjs/common';
import type { ErrorResponse, LoanResponse } from '../contracts/loan';
import { LoansService } from './loans.service';

@Controller('loans')
export class LoansController {
  constructor(private readonly service: LoansService) {}

  @Get()
  async list(): Promise<LoanResponse[]> {
    return this.service.listOpen();
  }

  @Get(':id')
  async byId(@Param('id', ParseIntPipe) id: number): Promise<LoanResponse> {
    const loan = await this.service.findById(id);
    if (!loan) {
      const body: ErrorResponse = { error: 'loan_not_found', message: `Loan ${id} not found` };
      throw new NotFoundException(body);
    }
    return loan;
  }
}
