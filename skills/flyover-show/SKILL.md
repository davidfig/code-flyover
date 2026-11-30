---
name: flyover-show
description: Move the open Code Flyover window to what you're talking about with the user — a repo, branch, base, file, folder, change card or finding — so they see it on the map while you explain. Use when the user asks to see, show, open or point to something in Code Flyover ("show me that in flyover", "open routes.ts on the map", "take me to finding 2"), and, without being asked, when a Code Flyover window is open and you're walking the user through a branch, a diff or a review.
---

# Show something in the Code Flyover window

Code Flyover is the user's code-review map. `flyover show` moves the window they have open, browser tab or desktop app, to a repo, branch, file or finding, and prints where it ended up. Use it to point at what you're discussing instead of describing where it is.

The command is `flyover` (on the PATH after Code Flyover's Install Claude Code Skill… menu item, or `npm link` in a checkout; in a checkout without it, run `node bin/flyover.mjs` from the checkout's folder).

## Steps

1. **Check for a window.** Run `flyover status`. If `windows` is 0, open one only when the user asked to see something; otherwise skip `flyover show`, since it would open a browser tab they didn't ask for.
2. **Pick what to keep.** `flyover show` with no `--stay` opens the repo of the current folder (or the folder you pass first) on the branch checked out there. To move within the branch the user is already looking at (`state.head` from status), add `--stay`.
3. **Show it.** Combine what you need in one command:
   - `--head <branch>`, `--base <ref>`, `--since <commit>` (or `uncommitted`), `--all-commits`: what's reviewed.
   - `--file <path>`: zoom to a file or folder; add `--read` to open a file full width.
   - `--change <n>`, `--finding <n>`: a change card or finding, numbered from 1 as in the side panel (the AI review's findings first, then the analyzer's).
   - `--whole` / `--changes`: the whole repo, or just the changed files. `--fit`: the whole map.
4. **Read the answer.** It prints `Showing <repo>: <branch> compared with <base> at <path>`. Exit code 1 means it couldn't do part of it, and the first line says why. A file that only shows in the whole repo (it's unchanged) needs `--whole`; an unknown branch needs the real name from `git branch`. Fix it and run it again, or tell the user.
5. **Say what's on screen** in a short line ("It's open on routes.ts"), and go on explaining from there.

`flyover show --help` lists every option. `flyover status` prints what the window shows as JSON: the repo, branch, base, the file selected and the box zoomed into, and how many change cards and findings there are.

Don't use it to change the user's settings or their list of repos: it only moves the view.
