# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer](https://semver.org/).

## 1.0.0 — unreleased

- Agent `architecture-reviewer`: read-only review of a change set, by the architecture documents of the repository and by the layer rules of `engineering-standards`. Accepts the output of `git diff -U0`.
- The agent starts on a plain question such as "does this change fit the architecture?", also when the change is short.
- Evals: two deliberate violations are found, a clean change gets no finding, a question about the code starts no review.
- Dependency on `engineering-standards` ^1.0.0.
- Plugin manifest and documents.
