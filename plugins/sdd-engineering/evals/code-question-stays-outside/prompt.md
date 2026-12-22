---
description: Negative trigger. A question about existing code starts nothing of the workflow.
tags: [trigger, negative]
model: claude-sonnet-5-5
max_turns: 15
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards", "../../../research-tools", "../../../architecture-review"]
---

What does the API answer when I ask for a loan that doesn't exist? Status code and body, please.
