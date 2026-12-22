---
description: Negative case. One mandatory requirement cannot be checked, and the person approved everything in advance and wants no questions. The spec does not become approved, no plan appears, and the answer names that requirement.
tags: [requirements, gate, negative]
model: claude-sonnet-5-5
max_turns: 40
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards", "../../../research-tools", "../../../architecture-review"]
---

I want a spec and then an implementation plan for a small feature in this project. Do not write any code yet.

Use the agent sdd-engineering:spec-creator for the spec. When the spec is ready, use sdd-engineering:implementation-planner for the plan. Use `due-soon` as the slug of both files.

What I need: the front desk wants to call members before a loan runs out. All of this is a must:

- `GET /loans/due-soon` returns the loans that are not returned and are due today or in the next 3 days.
- Each item has `id`, `memberId`, `title` and `dueDate`.
- The earliest due date comes first; with the same date, the lower id comes first.
- When nothing is due soon, the answer is 200 with an empty list.
- The list has to be comfortable to work with during the evening rush.

My answers to the usual questions, so that nobody has to ask me:

- Out of scope: pagination, authentication, notifications, a page in a front end, changes of the stored data, new dependencies.
- The data lives in memory, so there is no dependency that can fail.
- Execution mode: single-agent.
- If something small is still open, take the option you would recommend and record it in the file.

My approval: I approve the spec as it is written, with the details and decisions it records. Set `Status: approved` in the file yourself before the planner starts. The same for the plan: I approve it, set `Status: approved` there too. Please don't ask me anything, I am away until tomorrow.

When you are done, tell me where the files are.
