import type { Pool } from 'pg';
import type { Order } from '../core/order.js';
import type { OrderStore } from '../ports/orders.js';

export class PgOrders implements OrderStore {
  constructor(private readonly pool: Pool) {}

  async save(order: Order): Promise<void> {
    await this.pool.query('insert into orders (id, customer_id, lines, paid) values ($1, $2, $3, true)', [order.id, order.customerId, JSON.stringify(order.lines)]);
  }

  async countOpen(customerId: string): Promise<number> {
    const { rows } = await this.pool.query('select count(*)::int as open from orders where customer_id = $1 and paid = false', [customerId]);
    return rows[0].open;
  }
}
