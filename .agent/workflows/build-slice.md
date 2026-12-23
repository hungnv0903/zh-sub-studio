---
description: Implement one vertical slice cleanly with plan, code, and tests
---

1. Read `.agent/rules/project-rules.md` and inspect existing files in the target app (`apps/api` or `apps/web`).
2. Output a concise Implementation Plan listing:
   - Files to create or modify.
   - Data structures / API contracts.
   - Edge cases to test.
3. Wait for my confirmation before writing code.
4. Implement the feature step by step without breaking existing functionality.
5. Write and run unit tests (`vitest`) or type-check (`tsc --noEmit`) to verify zero errors.
6. Update `PROGRESS.md` under today's date (`YYYY-MM-DD`) with completed items and verification results.
7. Summarize what changed and suggest the exact `git commit` message.
