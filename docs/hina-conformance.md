# Conformance

Command, from a Hina checkout, with a scratch database:

```bash
HINA_TEST_DATABASE_URL=postgresql://…/scratch pnpm --filter @hina/conformance check <this repo>
```

Build first: `npm run build:hina` in `backend` and in `frontend`.

Last run (2026-12-23, Hina 14f0c33, Bunko 0.2.0):

```
C1   PASS ok
C2   PASS ok
C3   PASS ok
C4   PASS ok
C5   PASS ok
C6   SKIP lint rule, added with the module CI template
C7   PASS role sees only its own schema
C8   SKIP lint rule, added with the module CI template
C9   SKIP manual review
C10  SKIP host leak report, S2
C11  PASS ok
C12  PASS ok
C13  PASS alice tool/route 1/1, bob tool/route 0/0
C14  PASS rows visible to the other workspace after forged writes: 0
C15  SKIP needs a copy of real data, S3
C16  PASS disabled route 404, disabled tool 404, rows 1 -> 1
C17  PASS ok
C18  PASS ok
C19  PASS propose wrote 0 rows, description string
C20  PASS rows 0 -> 1, replayed=true
C21  PASS rows after undo 0, expected 0
C22  SKIP manual review
C23  SKIP manual review
C24  PASS ok
C25  PASS 8 tools offered, write via MCP wrote 0 rows
C26  PASS error 404 application/problem+json; charset=utf-8; unauth 401
C27  PASS health 200, module ok=true
C28  PASS served under /m/<id>; standalone (/) is proven in S3 by the standalone shell
C29  SKIP standalone shell, S3
C30  SKIP standalone auth, S3
C31  SKIP frontend, S2
C32  SKIP frontend, S2
21 passed, 0 failed, 11 skipped (manual or later sprints)
```
