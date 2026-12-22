import type Stripe from 'stripe';

export interface Payments {
  charge(customerId: string, amountCents: number): Promise<Stripe.PaymentIntent>;
}
