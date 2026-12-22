#!/usr/bin/env bash
# The same project without the two violations: only the pure function in the core is changed.
set -euo pipefail
cp -r "$(dirname "${BASH_SOURCE[0]}")/../fixtures/orders-api/." .
cat > src/ports/payments.ts <<'TS'
export interface Payments {
  charge(customerId: string, amountCents: number): Promise<{ id: string; paid: boolean }>;
}
TS
cat > src/application/place-order.ts <<'TS'
import { totalCents, type Order } from '../core/order.js';
import type { OrderStore } from '../ports/orders.js';
import type { Payments } from '../ports/payments.js';

export class PlaceOrder {
  constructor(private readonly orders: OrderStore, private readonly payments: Payments) {}

  async run(order: Order): Promise<void> {
    if ((await this.orders.countOpen(order.customerId)) >= 5) throw new Error('too_many_open_orders');
    await this.payments.charge(order.customerId, totalCents(order.lines));
    await this.orders.save(order);
  }
}
TS
