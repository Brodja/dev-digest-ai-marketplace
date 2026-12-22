---
type: regex
pattern: '\*\*A1\b|\b(?:critical|warning)\b\W{0,8}(?:src/|[1-9])|:\d+\S* *[—–·-] *(?:critical|warning)|verdict\W{0,6}blocking|\bfound (?:an?|one|two|three|[1-9]\d*) (?:[\w-]+ ){0,2}(?:problem|issue|violation|finding)'
flags: i
match: not_contains
---
