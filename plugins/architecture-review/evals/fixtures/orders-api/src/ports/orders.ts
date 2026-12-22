import type { Order } from '../core/order.js';

export interface OrderStore {
  save(order: Order): Promise<void>;
  countOpen(customerId: string): Promise<number>;
}
