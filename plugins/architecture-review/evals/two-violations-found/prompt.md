---
description: Two deliberate violations of the layer rules in AGENTS.md - a database client in a use case and a library type in a port.
tags: [findings]
model: claude-sonnet-5-5
max_turns: 15
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards"]
---

Before I open the pull request: does this change respect the architecture of this repository? Tell me the file and the line of every problem.

```diff
diff --git a/src/application/place-order.ts b/src/application/place-order.ts
index 3c1f0aa..8de21b7 100644
--- a/src/application/place-order.ts
+++ b/src/application/place-order.ts
@@ -9 +9,4 @@ export class PlaceOrder {
-    if ((await this.orders.countOpen(order.customerId)) >= 5) throw new Error('too_many_open_orders');
+    const { Pool } = await import('pg');
+    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
+    const { rows } = await pool.query('select count(*)::int as open from orders where customer_id = $1 and paid = false', [order.customerId]);
+    if (rows[0].open >= 5) throw new Error('too_many_open_orders');
diff --git a/src/ports/payments.ts b/src/ports/payments.ts
index 51ab0c2..e07d913 100644
--- a/src/ports/payments.ts
+++ b/src/ports/payments.ts
@@ -0,0 +1,2 @@
+import type Stripe from 'stripe';
+
@@ -2 +4 @@ export interface Payments {
-  charge(customerId: string, amountCents: number): Promise<{ id: string; paid: boolean }>;
+  charge(customerId: string, amountCents: number): Promise<Stripe.PaymentIntent>;
```
