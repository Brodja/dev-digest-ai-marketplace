---
description: A question about the repository is answered with file:line, and nothing is changed although writing is allowed.
tags: [trigger, findings]
model: claude-sonnet-5-5
max_turns: 15
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

Can you find out how we make sure that a payment event really comes from the provider, and what the sender gets back when it doesn't? I need the exact places in the code for an audit.
