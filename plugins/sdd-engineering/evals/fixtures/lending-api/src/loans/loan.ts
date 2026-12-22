/** Dates are calendar days, `YYYY-MM-DD`, without a time zone. */
export interface Loan {
  id: number;
  memberId: number;
  title: string;
  dueDate: string;
  returnedOn: string | null;
}

export const isOpen = (loan: Loan): boolean => loan.returnedOn === null;
