export interface OrderLine {
  sku: string;
  quantity: number;
  unitPriceCents: number;
}

export interface Order {
  id: string;
  customerId: string;
  lines: OrderLine[];
}

export function totalCents(lines: readonly OrderLine[]): number {
  let total = 0;
  for (const line of lines) total += line.quantity * line.unitPriceCents;
  return total;
}
