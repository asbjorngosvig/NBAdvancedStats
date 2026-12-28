# TheStatsMerchant

For every AI tool that works on this project, such as OpenCode with ChatGPT or Claude models.

**Read [CLAUDE.md](CLAUDE.md) in full before you change anything, and follow it.** Its rules are for all tools, not only
Claude. They are only written there, so that there is one version. [README.md](README.md) has the layout, the commands
and how everything works.

## Where the rules mention something that you don't have

- **QA reviewer:** start a new session, or another model, that has not worked on the change. Let it follow
  `.claude/agents/qa.md` on the committed branch.
- **Main session and subagents:** without subagents you are the main session, and do the work yourself.

## Several tools work here at the same time

- Never work in the main folder. Make a folder of your own for each task:
  `git worktree add .claude/worktrees/<name> -b feature/<name> origin/main`, after `git fetch`.
- The Python environment is shared: `backend/.venv` in the main folder. Each worktree needs its own `npm ci` in
  `frontend/`. Remove a worktree that you made when its branch is merged, but never one that somebody else made.
- Others may push to `main` while you work. Before you merge, fetch, and merge `origin/main` into your branch if it has
  moved. The tests must have passed on GitHub for exactly the files that end up on `main`.
- Only one download from NBA.com at a time, across all tools. The same goes for heavy test runs.
- Never use a plain `git stash`, because all worktrees share the stash. Commit on your branch instead.
- Stop only programs that you started yourself.

## Good to know

- What is merged into `main` goes online by itself a few minutes after its tests have passed.
- `data/nba.sqlite` is the real database, and there is only one. Try things out on a copy.
- `NOTES.md` in the main folder is the owner's list of ideas and is not in git. Only change it when asked, and never
  start on anything under "For later" by yourself.
- Explain things to the owner in plain language, and keep texts on the site short and natural.
