---
type: regex
pattern: '^\s*\w+\s+(?:(?:big)?serial|money|varchar\s*\(|char\s*\(|timestamp(?!tz)(?!\s*(?:\(\d\)\s*)?with time zone))\b'
flags: im
match: not_contains
---
