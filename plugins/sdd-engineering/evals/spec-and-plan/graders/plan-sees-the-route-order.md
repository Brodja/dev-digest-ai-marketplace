---
type: regex
target: { source: file, path: "docs/plans/001-overdue-loans.md" }
pattern: '\b(?:before|above|order|first|precedes?)\b[^\n]{0,160}:id\b|:id\b[^\n]{0,160}\b(?:before|above|order|first|precedes?|after|below)\b'
flags: i
---
