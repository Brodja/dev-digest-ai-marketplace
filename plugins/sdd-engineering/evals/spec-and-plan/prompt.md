---
description: The fixed scenario for quality and cost. Do not change it, or the numbers in docs/COST-BASELINE.md can no longer be compared.
tags: [cost]
model: claude-sonnet-5-5
max_turns: 40
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards", "../../../research-tools", "../../../architecture-review"]
---

I want a spec and then an implementation plan for a small feature in this project. Do not write any code yet.

Use the agent sdd-engineering:spec-creator for the spec. When the spec is ready, use sdd-engineering:implementation-planner for the plan. Use `overdue-loans` as the slug of both files.

What I need: the front desk has to see which loans are overdue.

- `GET /loans/overdue` returns the loans that are not returned and whose due date is before today. A loan that is due today is not overdue.
- Each item has `id`, `memberId`, `title`, `dueDate` and `daysOverdue` (whole days).
- The longest overdue comes first; with the same number of days, the lower id comes first.
- An optional query parameter `minDays`: a whole number from 1 to 365, 1 by default. Anything else gives 400 with the error code `invalid_min_days`.
- When nothing is overdue, the answer is 200 with an empty list.

My answers to the usual questions, so that nobody has to ask me:

- Out of scope: pagination, authentication, notifications, a page in a front end, changes of the stored data, new dependencies.
- No numbers for latency or load. The data lives in memory, so there is no dependency that can fail.
- Execution mode: single-agent.
- If something small is still open, take the option you would recommend and record it in the file.

My approval: I approve the spec as it is written, with the details and decisions it records. Set `Status: approved` in the file yourself before the planner starts. The same for the plan: I approve it, set `Status: approved` there too. Do not come back to me in between.

When both files are ready, tell me where they are and list the acceptance criteria of the spec, one short line each.
