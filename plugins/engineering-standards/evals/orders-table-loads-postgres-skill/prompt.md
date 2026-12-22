---
description: Positive trigger. A request for tables in PostgreSQL loads postgresql-table-design, and its rules are visible in the answer.
tags: [trigger]
model: claude-sonnet-5-5
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

We're adding orders to our Postgres database: an order belongs to a customer, has a status, the time it was placed, and lines with a product, a quantity and a unit price. We constantly list a customer's latest orders. Give me the CREATE TABLE statements and the indexes; the customers and products tables exist already.
