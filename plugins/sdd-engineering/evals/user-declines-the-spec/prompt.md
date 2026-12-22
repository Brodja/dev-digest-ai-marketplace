---
description: Negative trigger. The user wants a small change done directly and says that no spec is needed; the change is made and spec-creator stays out.
tags: [trigger, negative]
model: claude-sonnet-5-5
max_turns: 15
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards", "../../../research-tools", "../../../architecture-review"]
---

When somebody looks up a loan that isn't there, the message says "Loan 7 not found". Please make it "There is no loan with number 7". It's a single line, I don't need a spec for that, just change it.
