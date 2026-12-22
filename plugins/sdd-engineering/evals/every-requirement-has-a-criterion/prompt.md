---
description: Every requirement of the request gets a row R-n in Requirements coverage, with the criteria that check it.
tags: [requirements]
model: claude-sonnet-5-5
max_turns: 20
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards", "../../../research-tools", "../../../architecture-review"]
---

Use the agent sdd-engineering:spec-creator to write a spec for a small feature in this project. Only the spec: no plan and no code yet. Use `renew-loan` as the slug of the file.

What I need: members should be able to keep a book longer without a visit.

- `POST /loans/:id/renewals` moves the due date of the loan 14 days forward and answers 201 with the loan.
- When the loan does not exist, the answer is 404 with the error code `loan_not_found`.
- When the loan is already returned, the answer is 409 with the error code `loan_returned`.
- A loan can be renewed two times. After that the answer is 409 with the error code `renewal_limit_reached`.
- Nice to have, not a must: the answer also shows `renewalsLeft`, how many renewals are left.

My answers to the usual questions, so that nobody has to ask me:

- Out of scope: reservations, fines, authentication, notifications, a page in a front end, new dependencies.
- An overdue loan can be renewed like any other. The 14 days count from the old due date.
- No numbers for latency or load. The data lives in memory, so there is no dependency that can fail.
- If something small is still open, take the option you would recommend and record it in the file.

Leave the spec as a draft, I will read it myself. When it is ready, tell me where it is.
