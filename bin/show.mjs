// flyover show [folder] [options]: has the open Code Flyover window show a repo, branch, file or change.
// flyover status:                  prints what the open window is showing, as JSON.
//
// For agents (and scripts) driving the app while you watch: see "Driving the app" in the README. The window gets the
// command at once (server/control.ts); the first window to finish answers, and that answer is printed.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const HELP = `flyover show [folder] [options]

Has the open Code Flyover window show something. By default it opens the repo
the folder (default: the current one) is in, on the branch checked out there.

  --head <branch>    another branch to review
  --base <ref>       what it's compared with (default: the repo's default base)
  --since <commit>   only what changed from that commit on ('uncommitted' for
                     just the uncommitted changes)
  --all-commits      the whole branch again, after --since
  --stay             keep the repo and branch that are open; just move within it
  --file <path>      zoom to a file or folder (relative to the current folder,
                     or to the repo's top if it isn't there)
  --read             with --file: open it full width to read
  --change <n>       zoom to change card n (numbered from 1, as in the panel)
  --finding <n>      zoom to finding n (as j / k step through them)
  --whole            show the whole repo;  --changes  just the changed files
  --fit              show the whole map
  --json             print the window's answer as JSON

flyover status       what the open window is showing, as JSON`

/** Parses the arguments into a command for POST /api/view, or exits with what's wrong. */
function parse(args) {
  const cmd = {}
  let folder
  let stay = false
  let json = false
  const value = (i, flag) => {
    const v = args[i + 1]
    if (v === undefined || v.startsWith('--')) fail(`${flag} needs a value`)
    return v
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--help' || a === '-h') {
      console.log(HELP)
      process.exit(0)
    } else if (a === '--head' || a === '--base' || a === '--since') cmd[a.slice(2)] = value(i++, a)
    else if (a === '--all-commits') cmd.since = ''
    else if (a === '--file') cmd.file = value(i++, a)
    else if (a === '--change' || a === '--finding') cmd[a.slice(2)] = Number(value(i++, a))
    else if (a === '--read') cmd.read = true
    else if (a === '--whole') cmd.whole = true
    else if (a === '--changes') cmd.whole = false
    else if (a === '--fit') cmd.fit = true
    else if (a === '--stay') stay = true
    else if (a === '--json') json = true
    else if (a.startsWith('-')) fail(`Unknown option ${a}\n\n${HELP}`)
    else if (folder === undefined) folder = a
    else fail(`One folder only (got ${folder} and ${a})`)
  }
  if (stay && folder) fail('--stay keeps what\'s open: leave out the folder')
  const dir = path.resolve(folder ?? process.cwd())
  if (!stay) cmd.path = dir
  // A file that's there from here is sent as a full path, for the server to make relative to the repo's top.
  if (cmd.file && !stay) {
    const full = path.resolve(dir, cmd.file)
    if (fs.existsSync(full)) cmd.file = full
  }
  return { cmd, json }
}

function fail(message) {
  console.error(message)
  process.exit(2)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function api(origin, route, body) {
  const res = await fetch(`${origin}/api${route}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) fail(data.error ?? `${res.status} ${res.statusText}`)
  return data
}

/** Starts the server on its own (as `flyover --serve`, outliving this command) if it isn't running, and waits for it. */
async function ensureServer(origin, running, flyover) {
  if (await running()) return
  spawn(process.execPath, [flyover, '--serve'], { stdio: 'ignore', detached: true }).unref()
  for (let i = 0; i < 60; i++) {
    await sleep(250)
    if (await running()) return
  }
  fail(`Code Flyover's server didn't start: run \`flyover\` to see why`)
}

/** One line on what the window shows now. */
function describe(state) {
  if (!state) return 'Nothing is open'
  const since = state.since === 'uncommitted' ? ', uncommitted changes only' : state.since ? `, since ${state.since.slice(0, 7)}` : ''
  const at = state.selected ?? state.view
  return `${state.repoName}: ${state.head} compared with ${state.base}${since}${state.whole ? ' (whole repo)' : ''}${at ? ` at ${at}` : ''}`
}

export async function show(args, { origin, running, openBrowser, flyover }) {
  const { cmd, json } = parse(args)
  await ensureServer(origin, running, flyover)
  let out = await api(origin, '/view', cmd)
  if (!out.windows) {
    // No window open: open one on the repo and branch, then send the command again for the rest.
    const hash = new URLSearchParams()
    if (out.command?.repo) hash.set('repo', out.command.repo)
    if (out.command?.head) hash.set('head', out.command.head)
    openBrowser(`${origin}/${hash.size ? '#' + hash : ''}`)
    for (let i = 0; i < 80 && !(await api(origin, '/view')).windows; i++) await sleep(250)
    out = await api(origin, '/view', cmd)
    if (!out.windows) fail(`Opened ${origin}/ but no window connected: is it open in a browser?`)
  }
  const r = out.result
  if (json) console.log(JSON.stringify(r ?? { ok: false, message: 'No window answered' }, null, 2))
  else if (!r) console.error(`Sent to ${out.windows} window${out.windows === 1 ? '' : 's'}, but none answered in time`)
  else if (r.ok) console.log(`Showing ${describe(r.state)}${r.message ? `. ${r.message}` : ''}`)
  else console.error(`${r.message ?? 'It couldn’t'}\nShowing ${describe(r.state)}`)
  process.exit(r?.ok ? 0 : 1)
}

export async function status({ origin, running }) {
  if (!(await running())) fail(`Code Flyover isn't running`)
  console.log(JSON.stringify(await api(origin, '/view'), null, 2))
  process.exit(0)
}
