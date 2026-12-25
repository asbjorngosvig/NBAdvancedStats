# NBAdvancedStats

Public, non-commercial NBA stats site. See `README.md` for layout and commands.

## Workflow

Every task, however small:

1. Branch from an up-to-date `main`: `feature/<name>`, `fix/<name>` or `chore/<name>`.
2. Do the work, with tests, update `README.md` (see below), and commit it on the branch.
3. Have the `qa` agent (`.claude/agents/qa.md`) review the committed branch. Give it the
   task description, not a sales pitch.
4. On `CHANGES REQUESTED`, fix the blockers, commit, and have QA review again.
5. On `APPROVED`, merge into `main` with `git merge --no-ff`, run the tests, then push
   `main`. No approval, no merge. New commits after an approval need a new review.

Never force-push or commit straight to `main`.

`README.md` must be true for `main` after every merge: status line, progress checklist,
commands, options, layout and data notes. Tick an item only when it works.

The main session orchestrates. Run at most two subagents at once, and never two that
write to the same files.

## Constraints

- Stack: Python, nba_api, pandas, SQLite, FastAPI; React, TypeScript, Vite, TanStack Table,
  Recharts, Tailwind; Docker Compose.
- Only `backend/nbastats/source.py` may know about `nba_api`, so the source can be replaced.
- The server is small (about 1 GB of free memory) and shared with another project.
- Be gentle with NBA.com: one request at a time, with a pause.
- Never commit the database, secrets, server addresses or personal information.
- No team logos, player photos, ads or play-by-play pages.
