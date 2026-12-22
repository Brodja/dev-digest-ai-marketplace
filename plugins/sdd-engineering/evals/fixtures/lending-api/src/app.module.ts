import { Module } from '@nestjs/common';
import { CLOCK } from './loans/clock';
import { InMemoryLoansRepository } from './loans/in-memory-loans.repository';
import { LoansController } from './loans/loans.controller';
import { LOANS_REPOSITORY } from './loans/loans.repository';
import { LoansService } from './loans/loans.service';
import { SystemClock } from './loans/system-clock';

@Module({
  controllers: [LoansController],
  providers: [
    LoansService,
    { provide: LOANS_REPOSITORY, useClass: InMemoryLoansRepository },
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class AppModule {}
