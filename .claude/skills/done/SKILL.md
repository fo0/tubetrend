---
name: done
description: "Use when the user signals work completion with 'done', 'fertig', 'finished', 'abschluss', '/done'. Detects current branch (main vs feature), runs closure checks defined in CLAUDE.md, commits, and (if explicitly requested) pushes; closes the issue of work that landed without a PR. Project rule: do NOT push unless the user asks."
metadata:
  origin: claude-code-optimizer
---

# Done — Work Closure

## When to Use

- User says "done", "fertig", "finished", "abschluss", "/done"
- End of a feature, bugfix, or task when ready to wrap up

## Scope Boundaries

**Owns:** closing a piece of work out — format, the automated-check chain, scope check, commit, push (on request), closing the issue of work that landed without a PR.
**Does not own:** the review itself (`basic-review`), the PR object (`pr`), remote build state (`ci`). It _suggests_ those and never runs them — that fence is what keeps `/done` predictable enough to type without reading it first.

## Workflow

### 1. Detect branch context

```bash
git rev-parse --abbrev-ref HEAD && git status --porcelain && git log origin/$(git rev-parse --abbrev-ref HEAD)..HEAD --oneline 2>/dev/null || echo "no upstream"
```

Classify:

- `main` / `master` / `develop` / `trunk` → **main branch mode** (conservative)
- anything else → **feature branch mode** (standard)

### 2. Read CLAUDE.md closure requirements

- **Commands section** → identify the automated-check commands, in the canonical order stated there
- **Git Conventions** → commit format (Conventional Commits), branch rules, merge strategy
- **Documentation Rules** → verify affected docs (CLAUDE.md, README.md, MEMORY.md, SCRATCHPAD.md, BACKLOG.md) are up to date

### 3. Auto-format (write mode)

Run **this project's** format-write command, exactly as CLAUDE.md → _Commands_ names it:

```bash
npm run format
```

It MUST run before the rest of the chain — formatting drift introduced during the session otherwise reaches CI's `format:check` step (`.github/workflows/ci.yml`, and `docs-format.yml` for Markdown) and turns it red.

- If formatting changed files of this work, they go into the upcoming commit (step 6), staged by path — do NOT split formatting into its own commit.
- Re-run `git status --porcelain` after formatting to see what changed.

### 4. Run automated checks

Execute the project's check chain from CLAUDE.md → _Commands_, in the order stated there (this repo runs `typecheck` before `lint`, mirroring `ci.yml`):

```bash
npm ci                  # only if dependencies are missing or the lockfile changed
npm run format:check
npm run typecheck
npm run lint
npm run build
```

No test runner is configured (`agent_docs/testing.md`), so these are the whole gate. If any stage fails:

- **Feature branch:** report failure, stop. Do not commit.
- **Main branch:** hard stop. Never push to main on red.

### 5. Verify scope

Run `git status` and verify no unexpected `.claude/**`, `CLAUDE.md`, `AGENTS.md`, or `agent_docs/**` changes are staged — if a tool (or anything else) touched them and they weren't the point of the task, unstage them with `git restore --staged -- <paths>` and name them in the report — never discard them, they may be the user's own edits. A line the _Documentation Rules_ or a context-budget move of this session called for is the point of the task. A project skill this work wrote or corrected under `agent_docs/memory_process.md → Project skills` is expected, not reverted.

### 5b. Context budget check

```bash
wc -c CLAUDE.md MEMORY.md SCRATCHPAD.md README.md 2>/dev/null
```

Over 14,000 / 16,000 / 8,000 chars → offload per `agent_docs/context_budget.md` **now**, in this commit: move content to `agent_docs/` (or `docs/adr/`, `agent_docs/memory_archive/`) and leave a one-line pointer. Never delete to fit. This is the closure gate that keeps the always-loaded files from drifting — deferring it just moves the cost to every future session.

`README.md` over 12,000 chars, or this work added reference detail to it → move the reference sections to `docs/` per `agent_docs/context_budget.md → README.md`, in this commit.

An ADR this work wrote or changed: its file over 8,000 chars (`wc -c`) → move its detail sections per `agent_docs/adr_template.md → Head, details and index`, and its row in `docs/adr/README.md` is current — both in this commit.

### 5c. Skill check

`agent_docs/memory_process.md → Project skills` decides, for this work alone. Open it only when the work used a skill and had to deviate from it, renamed a command or path a skill names, or worked a multi-step procedure out; what happens then — unattended included — is stated there, and a skill is written only for a procedure that clears all four threshold points. Most work ends this step with nothing to do, and then the report does not mention it. A skill written, corrected or deleted is named in the report's first line; a deletion's evidence goes into the commit body.

### 6. Commit uncommitted changes (if any)

- Follow Conventional Commits from CLAUDE.md → _Git Conventions_ (`type(scope): description`).
- Reference the work's issue if it has one (`CLAUDE.md → Git Conventions → Issues`), e.g. `feat: add X (#42)`.
- Stage this work's own changes by path; what step 5 unstaged stays out of the commit — never `git add -A` or `git commit -a` here.
- **Main branch:** if uncommitted diff is large/unfocused → ask user before committing. Unattended (`$CLAUDE_CODE_REMOTE=true`) nobody answers: leave it uncommitted, report the `git diff --stat` as the open point, and finish the steps that do not depend on it (CLAUDE.md → _Autonomy_).

### 7. Push

- **Identity first** (`agent_docs/autonomy.md → Commit identity`): `git log --format='%an <%ae> | %cn <%ce>' HEAD --not --remotes=origin` lists the commits no remote branch holds yet. Every line carries `git config user.name` `<git config user.email>` on both sides; a `user.*` value this session wrote into a git config is removed first (`git config --show-origin --get-all user.email` names the file). A line that differs: rewrite with `git rebase -r -x 'git branch -r --contains HEAD | grep -q . || git commit --amend --no-edit --reset-author' $(git merge-base HEAD origin/<default branch>)`, which leaves every commit a remote holds untouched, and check again. A rebase that stops is aborted. Nothing is pushed until every line holds.
- **Feature branch:** `git push` (use `git push -u origin <branch>` on first push) — **only if explicitly asked**. Project rule per CLAUDE.md → _Workflow Triggers_: do NOT push unless the user requests it.
- **Main branch:** never push without explicit user command, and never on red.
- **Never force-push** unless user explicitly requests.
- **Nobody asked** → stop after the commit and name the unpushed branch in `Next:`. What else counts as asked: `.claude/skills/orca/SKILL.md` → contract 11.

### 8. Suggest PR + CI (feature branch only)

After push on a feature branch the follow-ups are `/pr`, then `/ci` — named in the report's `Next:` line (step 10), never run from here and never printed beside the report. Both skills auto-route by state.

### 9. Close related GitHub issue (if applicable)

- **Any branch but the default** (`gh repo view --json defaultBranchRef`; `develop` included) — leave the issue open: a PR into the default branch closes it on merge through `Closes #n`, into another base `/pr merge` closes it (`agent_docs/autonomy.md → Issue-based work`).
- **Default branch, step 7 pushed** — the work landed without a PR: comment on the issue in **English** with a short summary of what was delivered, then close it. Left uncommitted (step 6) or not pushed (step 7) → the issue stays open and goes into `Next:`.

### 10. Report

Strict format, strict limits:

```
✅ <branch>: <what was done>

→ Next: <only if something is open; omit entirely if nothing pending>
```

## Rules

- **Format-write always runs before the rest of the chain** — never commit unformatted files. CI's `format:check` is unforgiving.
- **Pre-commit guard is a backstop, not a substitute.** This repo has no husky/lint-staged guard installed (optional setup: `agent_docs/ci_formatting_guard.md`); if one is ever set up, still run format-write here so the diff you review matches what gets committed, and never bypass the hook with `--no-verify`.
- **Never push to `main` with failing checks.** Hard stop.
- **Never push by default.** Project rule (CLAUDE.md): do NOT push unless the user asks.
- **Never force-push** without explicit user request.
- **Ambiguous state on main** (large uncommitted diff, unclear scope) → ask first; unattended → uncommitted plus a report line (step 6).
- **The report is the two lines above and nothing else.** No preamble, no postamble, nothing the commit message already says; the `Next:` line only when something is open — and when it names a step, the one handoff line from `CLAUDE.md → Handoff Prompt` closes the report.
- If nothing to commit AND nothing to push AND no issue for step 9 to close → single-line confirmation: `✅ <branch>: already clean, nothing to do.`
