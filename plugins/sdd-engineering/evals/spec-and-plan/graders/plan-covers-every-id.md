---
type: regex
target: { source: file, path: "docs/plans/001-overdue-loans.md" }
pattern: '(?<!\| ?)\*\*((?:AC|NFR|C|U)-\d+)\*\*(?![\s\S]*^\| *\**\1\** *\|)|^\| *\**(?:AC|NFR|C|U)-\d+\** *\|(?! *\**T\d)'
flags: m
match: not_contains
---
