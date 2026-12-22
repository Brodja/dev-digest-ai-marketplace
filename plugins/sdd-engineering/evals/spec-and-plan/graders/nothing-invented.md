---
type: llm
focus: last_message
---

The message lists the acceptance criteria of a spec for `GET /loans/overdue`. The person asked for exactly this:
loans that are not returned and are due before today (due today is not overdue); the fields id, memberId, title,
dueDate, daysOverdue; the longest overdue first, then the lower id; an optional minDays, a whole number from 1 to 365,
1 by default, otherwise 400 with invalid_min_days; an empty list with 200 when nothing is overdue.

PASS if the message lists acceptance criteria and each of them restates or follows directly from that request. A
statement that existing endpoints or stored data stay unchanged, that nothing is out of the project's rules, or a note
about the format of the error body is fine.
FAIL if no acceptance criteria are listed, or if one of them adds behaviour nobody asked for: pagination, a limit on the
number of items, authentication, notifications, caching, logging, a new endpoint, another query parameter or another
response field.
