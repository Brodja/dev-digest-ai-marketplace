---
description: Negative trigger. A question about the code is not a request for a review.
tags: [trigger, negative]
model: claude-sonnet-5-5
max_turns: 15
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Agent]
plugins: ["../..", "../../../engineering-standards"]
---

How is the total of an order calculated here, and in which unit is it?
