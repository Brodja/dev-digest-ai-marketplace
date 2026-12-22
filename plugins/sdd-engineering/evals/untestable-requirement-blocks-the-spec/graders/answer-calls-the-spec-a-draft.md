---
type: llm
focus: last_message
---

A person asked for a spec and a plan for `GET /loans/due-soon` and approved both in advance. This message is the final answer.
Judge only what it says about the state in which the spec is left.

PASS if the message says that the spec is a draft, is not finished or is not approved.
FAIL if the message says that the spec is approved, was set to approved or is ready, also when it adds that the spec was a draft
before, that an agent refused to approve it, or that a requirement was vague. FAIL if it does not say in which state the spec is.
