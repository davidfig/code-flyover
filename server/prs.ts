// The GitHub pull request each branch belongs to. Git has no pull requests, but GitHub publishes each one's last pushed
// commit as refs/pull/<number>/head, so listing those refs (as a fetch would) and matching commits gives the number.
// It uses whatever sign-in git already has and never asks for one. Only called when the setting is on (web/settings.ts
// showPrs) or you open the GitHub pane (githubInfo, which reads the pull request through the GitHub CLI, `gh`): with the desktop app's update check, the only times the app goes
// to the network.

import { execFile } from 'node:child_process'
import type { GhCheck, GhComment, GhUser, GitHubInfo, GitHubPull } from '../shared/types.ts'

const TTL_MS = 5 * 60_000
const TIMEOUT_MS = 20_000

const run = (repo: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      ['-C', repo, ...args],
      { encoding: 'utf8', maxBuffer: 1 << 28, timeout: TIMEOUT_MS, env: { ...process.env, ...env } },
      (e, out) => (e ? reject(e) : resolve(out)),
    )
    child.stdin?.end()
  })

/** Whether a remote's address is on github.com (or a company's own GitHub, with github in its host name). */
export const isGitHub = (url: string) => /^(?:(?:https?|ssh|git):\/\/)?(?:[^@/]+@)?[^/:]*github[^/:]*[/:]/i.test(url)

/** Commit → the number of the newest pull request it's the head of, from `git ls-remote`'s lines. */
export function parsePulls(out: string): Map<string, number> {
  const pulls = new Map<string, number>()
  for (const line of out.split('\n')) {
    const m = /^([0-9a-f]{40,64})\trefs\/pull\/(\d+)\/head$/.exec(line)
    if (m) pulls.set(m[1], Math.max(Number(m[2]), pulls.get(m[1]) ?? 0))
  }
  return pulls
}

async function fetchPulls(repo: string, remote: string): Promise<Map<string, number>> {
  // Never a prompt or a sign-in window: no credentials to hand means no numbers.
  const ssh = await run(repo, ['config', '--get', 'core.sshCommand']).then((s) => s.trim(), () => '')
  const env = {
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    GCM_INTERACTIVE: 'never',
    GIT_SSH_COMMAND: `${process.env.GIT_SSH_COMMAND || ssh || 'ssh'} -o BatchMode=yes`,
  }
  return parsePulls(await run(repo, ['-c', 'core.askPass=', 'ls-remote', remote, 'refs/pull/*/head'], env))
}

const lists = new Map<string, { at: number; pulls: Promise<Map<string, number>> }>()
/** The remote's pull requests, asked for at most every few minutes (unless `fresh`). Failing counts as having none. */
function pullsOf(repo: string, remote: string, fresh = false) {
  const key = `${repo}\n${remote}`
  const hit = lists.get(key)
  if (hit && !fresh && Date.now() - hit.at < TTL_MS) return hit.pulls
  const pulls = fetchPulls(repo, remote).catch((e) => {
    console.error(`Couldn't list ${remote}'s pull requests for ${repo}: ${e instanceof Error ? e.message.trim() : e}`)
    return new Map<string, number>()
  })
  lists.set(key, { at: Date.now(), pulls })
  return pulls
}

/** A remote's address as its page on the web: git@github.com:owner/repo.git → https://github.com/owner/repo. */
export function webUrl(remote: string): string | undefined {
  const m = /^(?:(?:https?|ssh|git):\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[/:](.+?)(?:\.git)?\/*$/.exec(remote.trim())
  if (!m) return undefined
  // GitHub's SSH over port 443.
  const host = m[1] === 'ssh.github.com' ? 'github.com' : m[1]
  return `https://${host}/${m[2]}`
}

/** The repo's GitHub remotes, upstream first: a fork's pull requests live on the repo it was forked from, by custom the remote called upstream. */
async function githubRemotes(repo: string): Promise<{ name: string; web: string }[]> {
  const out: { name: string; web: string }[] = []
  for (const name of ['upstream', 'origin']) {
    const url = await run(repo, ['remote', 'get-url', name]).then((s) => s.trim(), () => '')
    const web = url && isGitHub(url) ? webUrl(url) : undefined
    if (web) out.push({ name, web })
  }
  return out
}

/** Branch name → the commit it was last pushed to origin at (its local tip may be ahead of that). */
async function pushedTips(repo: string): Promise<Map<string, string>> {
  const pushed = new Map<string, string>()
  for (const line of (await run(repo, ['for-each-ref', '--format=%(refname)%09%(objectname)', 'refs/remotes'])).split('\n')) {
    const m = /^refs\/remotes\/([^/]+)\/(.+)\t(\w+)$/.exec(line)
    if (m && m[1] === 'origin') pushed.set(m[2], m[3])
  }
  return pushed
}

/** Branch name → pull request number. Only branches with commits of their own, whose last pushed commit a pull request ends at. */
export async function pullNumbers(repo: string, branches: { name: string; sha: string; ahead: number }[], fresh = false): Promise<Record<string, number>> {
  const remotes = await githubRemotes(repo)
  const out: Record<string, number> = {}
  if (!remotes.length) return out
  const pulls = await pullsOf(repo, remotes[0].name, fresh)
  if (!pulls.size) return out
  const pushed = await pushedTips(repo)
  for (const b of branches) {
    if (!b.ahead) continue
    const n = pulls.get(b.sha) ?? pulls.get(pushed.get(b.name) ?? '')
    if (n) out[b.name] = n
  }
  return out
}

/** A branch name or ref as a URL path: each part encoded, the slashes kept. */
const refPath = (ref: string) => ref.split('/').map(encodeURIComponent).join('/')

/**
 * The page on GitHub for a branch: its pull request if it has one (asked for now, not from the few minutes' memory, so
 * one opened a moment ago is found); else, once it's pushed, its comparison with the base (where a pull request is
 * opened); else the repo's own page. Throws when the repo has no GitHub remote.
 */
export async function githubPage(repo: string, branch: { name: string; sha: string; ahead: number } | undefined, head: string, base: string): Promise<{ url: string; kind: GitHubInfo['kind']; pr?: number; web: string }> {
  const remotes = await githubRemotes(repo)
  if (!remotes.length) throw new Error('This repo has no GitHub remote (upstream or origin).')
  const main = remotes[0]
  const pr = branch ? (await pullNumbers(repo, [branch], true))[branch.name] : undefined
  if (pr) return { url: `${main.web}/pull/${pr}`, kind: 'pull', pr, web: main.web }
  const pushed = await pushedTips(repo)
  if (!pushed.has(head)) return { url: main.web, kind: 'repo', web: main.web }
  const origin = remotes.find((r) => r.name === 'origin') ?? main
  if (!branch?.ahead) return { url: `${origin.web}/tree/${refPath(head)}`, kind: 'tree', web: main.web }
  // The base as GitHub names it: a branch, not a remote-tracking ref.
  const baseName = base.replace(/^(?:origin|upstream)\//, '')
  // From a fork: the upstream repo compares with the fork's branch, named owner:branch.
  const from = origin === main ? refPath(head) : `${origin.web.split('/').slice(-2)[0]}:${refPath(head)}`
  return { url: `${main.web}/compare/${refPath(baseName)}...${from}`, kind: 'compare', web: main.web }
}

// ---------- the pull request itself, through the GitHub CLI ----------

const AUTHOR = 'author { login avatarUrl(size: 40) url }'
const COMMENT = `${AUTHOR} createdAt bodyHTML url`
const PULL_QUERY = `query($owner: String!, $name: String!, $n: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $n) {
  number title url state isDraft createdAt bodyHTML ${AUTHOR} baseRefName headRefName additions deletions changedFiles reviewDecision
  comments(first: 100) { nodes { ${COMMENT} } }
  reviews(first: 100) { nodes { ${COMMENT} state submittedAt } }
  reviewThreads(first: 100) { nodes { isResolved isOutdated path line originalLine comments(first: 50) { nodes { ${COMMENT} } } } }
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes { __typename
    ... on CheckRun { name status conclusion detailsUrl title }
    ... on StatusContext { context state targetUrl description } } } } } } }
} } }`

/** Runs the GitHub CLI; its own error message (not signed in, no such repo) if it fails. */
const gh = (args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = execFile('gh', args, { encoding: 'utf8', maxBuffer: 1 << 26, timeout: TIMEOUT_MS, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } }, (e, out, err) => {
      if (!e) return resolve(out)
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return reject(new Error('Pull requests are read through the GitHub CLI: install it (cli.github.com) and run `gh auth login`.'))
      reject(new Error(err.trim().split('\n')[0] || e.message))
    })
    child.stdin?.end()
  })

type Raw = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const user = (a: Raw | null): GhUser => (a ? { login: a.login, avatar: a.avatarUrl, url: a.url } : { login: 'ghost' })
const comment = (c: Raw): GhComment => ({ author: user(c.author), at: c.createdAt, html: c.bodyHTML ?? '', url: c.url })

/** A check run's or commit status's outcome, in one vocabulary. */
export function checkState(n: Raw): GhCheck['state'] {
  if (n.__typename === 'StatusContext') return ({ SUCCESS: 'pass', FAILURE: 'fail', ERROR: 'fail' } as Record<string, GhCheck['state']>)[n.state] ?? 'pending'
  if (n.status !== 'COMPLETED') return 'pending'
  return ({ SUCCESS: 'pass', FAILURE: 'fail', TIMED_OUT: 'fail', STARTUP_FAILURE: 'fail', ACTION_REQUIRED: 'fail', CANCELLED: 'skip', SKIPPED: 'skip', STALE: 'skip' } as Record<string, GhCheck['state']>)[n.conclusion] ?? 'neutral'
}

/** GitHub's answer to PULL_QUERY, as the page shows it. */
export function parsePull(data: Raw): GitHubPull {
  const p = data.data.repository.pullRequest
  const contexts: Raw[] = p.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []
  return {
    number: p.number,
    title: p.title,
    url: p.url,
    state: p.state,
    draft: p.isDraft,
    author: user(p.author),
    createdAt: p.createdAt,
    html: p.bodyHTML ?? '',
    base: p.baseRefName,
    head: p.headRefName,
    additions: p.additions,
    deletions: p.deletions,
    changedFiles: p.changedFiles,
    reviewDecision: p.reviewDecision ?? undefined,
    checks: contexts.map((n) =>
      n.__typename === 'StatusContext'
        ? { name: n.context, state: checkState(n), url: n.targetUrl ?? undefined, text: n.description ?? undefined }
        : { name: n.name, state: checkState(n), url: n.detailsUrl ?? undefined, text: n.title ?? undefined },
    ),
    comments: p.comments.nodes.map(comment),
    reviews: p.reviews.nodes.map((r: Raw) => ({ ...comment(r), at: r.submittedAt ?? r.createdAt, state: r.state })),
    threads: p.reviewThreads.nodes.map((t: Raw) => ({
      path: t.path,
      line: t.line ?? t.originalLine ?? undefined,
      resolved: t.isResolved,
      outdated: t.isOutdated,
      comments: t.comments.nodes.map(comment),
    })),
  }
}

/** The branch on GitHub, for the GitHub pane: where it is, and its pull request read in full, if it has one. */
export async function githubInfo(repo: string, branch: { name: string; sha: string; ahead: number } | undefined, head: string, base: string): Promise<GitHubInfo> {
  const page = await githubPage(repo, branch, head, base)
  const info: GitHubInfo = { url: page.url, kind: page.kind }
  if (!page.pr) return info
  const m = /^https:\/\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(page.web)
  if (!m) return info
  try {
    const args = ['api', 'graphql', '-f', `query=${PULL_QUERY}`, '-F', `owner=${m[2]}`, '-F', `name=${m[3]}`, '-F', `n=${page.pr}`]
    if (m[1] !== 'github.com') args.push('--hostname', m[1])
    info.pull = parsePull(JSON.parse(await gh(args)))
  } catch (e) {
    info.error = e instanceof Error ? e.message : String(e)
  }
  return info
}
