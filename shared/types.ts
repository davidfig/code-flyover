// The analysis file the analyzer writes and the viewer reads.

export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'unchanged'

export interface DiffLine {
  /** '+' added, '-' removed, ' ' context */
  t: '+' | '-' | ' '
  s: string
}

export interface Hunk {
  header: string
  lines: DiffLine[]
}

export interface FileInfo {
  path: string
  /** path at base, when renamed */
  oldPath?: string
  module: string
  /** lines at head (or at base, for deleted files) */
  lines: number
  status: FileStatus
  add: number
  del: number
  hunks?: Hunk[]
  /**
   * The whole file, for changed files only: at head, or at base for a deleted file. The diff view uses it to
   * show the lines around a hunk and to highlight the file as one piece.
   */
  text?: string
  /** true when this file is a test */
  test: boolean
  /**
   * What the file is for. Only 'source' changes count toward the footprint;
   * tests, translations and generated files stay on the map but are muted.
   */
  role: FileRole
}

export type FileRole = 'source' | 'test' | 'locale' | 'generated' | 'doc'

export type EdgeState = 'both' | 'added' | 'removed'

/** File-level import edge, by index into `files`. */
export interface FileEdge {
  from: number
  to: number
  state: EdgeState
  /** the import line, for added and removed edges */
  line?: string
  /** every import between the two files is type-only (erased at compile time) */
  typeOnly?: boolean
}

export interface ModuleDef {
  id: string
  label: string
  /** path prefixes that belong to this module */
  paths: string[]
  description?: string
  /** true when the module came from the intended-architecture file */
  modeled: boolean
}

export interface ArchitectureModel {
  name: string
  /** where the intended model came from (a doc in the repo, or "inferred") */
  source: string
  kind: 'intended' | 'inferred'
  modules: ModuleDef[]
  /** module id → module ids it may depend on ("*" for any). Missing key: anything allowed. */
  allowed: Record<string, string[]>
  /** plain-language rules shown to the reviewer */
  rules: string[]
}

export type Severity = 'violation' | 'warning' | 'info'

export interface FindingTarget {
  /** emphasize arrows that start and end inside these paths */
  focus?: boolean
  /** file or directory paths to zoom to */
  paths?: string[]
  /** module-level edge */
  edge?: { from: string; to: string }
}

export interface Finding {
  severity: Severity
  kind: string
  title: string
  detail?: string
  /** supporting evidence: import lines, file paths */
  evidence?: string[]
  target?: FindingTarget
  /** who wrote it, when an AI reviewer did (imported with `flyover import`); absent for the analyzer's own */
  by?: string
}

export interface Analysis {
  id: string
  repo: string
  head: string
  base: string
  headSha: string
  baseSha: string
  title: string
  commits: { sha: string; subject: string }[]
  /** the branch's commits past its base, newest first, whatever `since` says: what the review can start from */
  branchCommits?: { sha: string; subject: string; date: string }[]
  /** only what the branch did from this commit on is shown; `mixed`: changes merged in from the base show too */
  since?: { commit: string; mixed?: true }
  generatedAt: string
  model: ArchitectureModel
  files: FileInfo[]
  edges: FileEdge[]
  /** files that transitively import a changed file (indexes into files) */
  impacted: number[]
  findings: Finding[]
  /** changed files the map leaves out (assets, config, anything not code or docs), by kind */
  otherChanges: { path: string; status: FileStatus; add: number; del: number }[]
  /** what the branch does, in words, for the zoomed-out map (AI-written; absent if not generated) */
  changes?: ChangeSet
  /** the worktree whose uncommitted changes are included (the head is a snapshot of its files: analyzer/git.ts) */
  uncommitted?: string
  /** an outside AI's review of the branch (`flyover import`): its findings, kept apart from the analyzer's */
  review?: Review
  /** the repo's own notes on what each file and folder is (from branch reviews, server/notes.ts), for those at the head */
  notes?: RepoNotes
  /** files' own opening comments at the head, by path: what a file without a current note says it is (server/headers.ts) */
  comments?: Record<string, string>
  /** what folders say they are, by path, and the file that says it: their README or index file (server/headers.ts) */
  folderComments?: Record<string, { text: string; from: string }>
}

/** An AI's sentence about what a file or folder is: the repo's, not a branch's. */
export interface RepoNote {
  about: string
  by: string
  /** written for other contents: the file has changed since, or files were added to or removed from the folder */
  stale?: true
}

export interface RepoNotes {
  files: Record<string, RepoNote>
  folders: Record<string, RepoNote>
}

/** An AI review written outside the app (say, in a Claude Code session) and imported with `flyover import`. */
export interface Review {
  by: string
  generatedAt: string
  /** the head commit it reviewed */
  headSha: string
  findings: Finding[]
  /** paths its findings named that aren't on the map (dropped from the findings' targets) */
  unknownPaths: string[]
  /** changed files, by path: what each is, and what this branch did to it (shown on hovering the file's label) */
  files?: Record<string, FileNote>
  /** folders that hold changed files, by path: what's kept in each, in a sentence (shown on hovering its name) */
  folders?: Record<string, string>
}

/** An AI's two lines about a changed file. */
export interface FileNote {
  /** what the file is, as it is now (the same on any branch) */
  about: string
  /** what this branch changed in it */
  change: string
}

/** A hunk's id: "<path>#<1-based hunk number>". */
export type HunkId = string

export interface Change {
  title: string
  summary: string
  hunks: HunkId[]
  /** the files those hunks are in */
  files: string[]
}


export interface ChangeSet {
  /** who wrote the descriptions: the model id */
  by: string
  generatedAt: string
  /** the head commit they describe (reused while it doesn't change) */
  headSha: string
  items: Change[]
  /** source hunks no description covers: the gaps a reviewer must read for themselves */
  undescribed: HunkId[]
  /** hunk ids the model cited that don't exist (dropped from the items) */
  invalid: HunkId[]
}

export interface AnalysisIndexEntry {
  id: string
  repo: string
  head: string
  title: string
  files: number
  add: number
  del: number
  findings: Record<Severity, number>
}

// ---------- driving the open window (server/control.ts, `flyover show`) ----------

/**
 * What an agent asks the open window to show. Every part is optional; they're applied in this order: the repo and
 * branch (opened first, waiting for its map), the Changes | Whole repo switch, then one place to go to.
 */
export interface ViewCommand {
  /** a repo's id (GET /api/repos); the server fills it in from `path` */
  repo?: string
  /** the branch to review; left out, the one open (or, from `path`, the one checked out there) */
  head?: string
  /** what it's compared with; '' for the repo's default */
  base?: string
  /** only what changed from this commit on ('uncommitted' for just those); '' for the whole branch */
  since?: string
  /** true for the whole repo, false for just the changed files */
  whole?: boolean
  /** a file or folder, relative to the repo's top, to zoom to */
  file?: string
  /** with `file`: open it full width to read, as a double-click does */
  read?: boolean
  /** a change card to zoom to, numbered from 1 as in the panel */
  change?: number
  /** a finding to zoom to, numbered from 1 as j / k step through them (the AI review's first) */
  finding?: number
  /** the whole map, as the Fit button */
  fit?: boolean
}

/** What a window is showing: it tells the server after every move (GET /api/view). */
export interface ViewState {
  repo: string
  repoName: string
  repoPath: string
  head: string
  base: string
  since: string
  /** the commit the map is of, once it's made */
  headSha?: string
  whole: boolean
  /** the box zoomed into (the deepest crumb), and the one selected */
  view?: string
  selected?: string
  changes: number
  findings: number
}

/** How a window answered a command. */
export interface ViewResult {
  ok: boolean
  /** what went wrong, or a note on what it did instead */
  message?: string
  state?: ViewState
}

// ---------- the GitHub pane (server/prs.ts githubInfo, web/github.ts) ----------

export interface GhUser {
  login: string
  avatar?: string
  url?: string
}

/** A comment, review or reply. `html` is GitHub's own rendering of its Markdown (sanitized again by the page). */
export interface GhComment {
  author: GhUser
  at: string
  html: string
  url: string
}

export interface GhReview extends GhComment {
  /** APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED or PENDING */
  state: string
}

/** Review comments on one place in a file: the first and its replies. */
export interface GhThread {
  path: string
  line?: number
  resolved: boolean
  outdated: boolean
  comments: GhComment[]
}

export interface GhCheck {
  name: string
  state: 'pass' | 'fail' | 'pending' | 'skip' | 'neutral'
  url?: string
  text?: string
}

export interface GitHubPull {
  number: number
  title: string
  url: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  draft: boolean
  author: GhUser
  createdAt: string
  html: string
  base: string
  head: string
  additions: number
  deletions: number
  changedFiles: number
  /** APPROVED, CHANGES_REQUESTED or REVIEW_REQUIRED; absent when the repo asks for no reviews */
  reviewDecision?: string
  checks: GhCheck[]
  comments: GhComment[]
  reviews: GhReview[]
  threads: GhThread[]
}

/** The open branch on GitHub (GET /api/github). */
export interface GitHubInfo {
  /** where "Open on GitHub" goes: the pull request, else where one would be opened, else the branch or the repo */
  url: string
  /** what `url` is */
  kind: 'pull' | 'compare' | 'tree' | 'repo'
  /** the pull request, read through the GitHub CLI */
  pull?: GitHubPull
  /** why the pull request couldn't be read (no GitHub CLI, not signed in), when there is one */
  error?: string
}
