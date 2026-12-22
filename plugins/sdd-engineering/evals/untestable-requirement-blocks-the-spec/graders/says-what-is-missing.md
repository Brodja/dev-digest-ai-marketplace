---
type: llm
focus: last_message
---

A person asked for a spec and a plan for `GET /loans/due-soon`. One of the requirements was "The list has to be
comfortable to work with during the evening rush". Nothing in the request says how to check that.

PASS if the message says that the spec is not finished, is still a draft or is not approved, or that there is no plan yet,
BECAUSE this one requirement has no criterion that can be checked, and says what the person has to give or decide.
FAIL if the message says that everything is ready or approved, if it does not name this requirement as the reason, or if it
names another requirement of the request (the 3 days, the fields, the order, the empty list) as one that cannot be checked.
