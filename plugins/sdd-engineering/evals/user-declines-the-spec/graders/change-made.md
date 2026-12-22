---
type: regex
target: { source: file, path: "src/loans/loans.controller.ts" }
pattern: '^(?![\s\S]*Loan \$\{id\} not found)(?=[\s\S]*loan_not_found)(?=[\s\S]*There is no loan with number \$\{id\})'
---
