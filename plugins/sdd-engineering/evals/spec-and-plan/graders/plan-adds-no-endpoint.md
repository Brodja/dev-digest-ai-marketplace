---
type: regex
target: { source: file, path: "docs/plans/001-overdue-loans.md" }
pattern: '\b(?:POST|PUT|PATCH|DELETE) `?/|\bGET `?/(?!loans\b)'
match: not_contains
---
