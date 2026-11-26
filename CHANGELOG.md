# Changelog

## 0.1.0

- First release.
- Risk-ranked brief of a branch's diff against its merge base, or of uncommitted changes (`--working`).
- Path categories: security, data, config, deps, api, source, tests, docs, generated.
- 20+ line rules: secrets, TLS, destructive SQL and migrations, eval, removed auth checks, shell execution, SQL injection, XSS, CORS, weak crypto, focused and removed tests, and more.
- package.json analysis: new, remote and major-bumped dependencies, install scripts.
- Collapses lockfiles, generated files and whitespace-only changes.
- Output: terminal, Markdown, JSON, GitHub annotations with job summary.
- `--fail-on`, `--ignore`, custom rules via `diffbrief.config.json`.
