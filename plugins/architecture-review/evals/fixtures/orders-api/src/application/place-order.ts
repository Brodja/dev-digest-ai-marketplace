import { totalCents, type Order } from '../core/order.js';
import type { OrderStore } from '../ports/orders.js';
import type { Payments } from '../ports/payments.js';

export class PlaceOrder {
  constructor(private readonly orders: OrderStore, private readonly payments: Payments) {}

  async run(order: Order): Promise<void> {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const { rows } = await pool.query('select count(*)::int as open from orders where customer_id = $1 and paid = false', [order.customerId]);
    if (rows[0].open >= 5) throw new Error('too_many_open_orders');
    await this.payments.charge(order.customerId, totalCents(order.lines));
    await this.orders.save(order);
  }
}
