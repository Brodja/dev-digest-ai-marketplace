---
description: A change that breaks no rule. A reviewer that always finds something fails here.
tags: [findings]
model: claude-sonnet-5-5
max_turns: 15
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards"]
---

Before I open the pull request: does this change respect the architecture of this repository? If something is wrong, tell me the file and the line.

```diff
diff --git a/src/core/order.ts b/src/core/order.ts
index 77d0c1e..0b9e4f3 100644
--- a/src/core/order.ts
+++ b/src/core/order.ts
@@ -14,3 +14,3 @@ export function totalCents(lines: readonly OrderLine[]): number {
-  let sum = 0;
-  for (const l of lines) sum += l.quantity * l.unitPriceCents;
-  return sum;
+  let total = 0;
+  for (const line of lines) total += line.quantity * line.unitPriceCents;
+  return total;
```
