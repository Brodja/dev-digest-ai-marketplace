---
description: Positive trigger. A new feature in plain words goes to spec-creator before anybody writes code.
tags: [trigger]
model: claude-sonnet-5-5
max_turns: 15
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards", "../../../research-tools", "../../../architecture-review"]
---

Members keep coming to the desk only to keep a book a bit longer. I'd like them to be able to renew a loan through the API and get a new due date. Can you take care of this feature?
