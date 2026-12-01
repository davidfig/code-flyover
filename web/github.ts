// The GitHub pane: the open branch's pull request beside the map, docked on the left or the right (G, the header's
// GitHub button, View > GitHub Pane). It shows the pull request's state, checks, description and conversation (comments,
// reviews and review comments, whose file names zoom the map to that file), read by the server through the GitHub CLI
// (server/prs.ts githubInfo). Without a pull request it says so and links to where one would be opened.
//
// It's drawn by the page, not a frame: GitHub forbids being framed, and drawn here it works the same in a browser tab
// and in the desktop app, and an AI driving the page can read it. Anything else (the files, replying) is a click away on GitHub.

import type { GhCheck, GhComment, GhReview, GhThread, GhUser, GitHubInfo, GitHubPull } from '../shared/types.ts'
import { DEFS, onSettingsChange, settings, update } from './settings.ts'

export interface GitHubPane {
  readonly open: boolean
  toggle(): void
  /** The branch changed: shows the new one's pull request, if the pane is open. */
  branchChanged(): void
}

const MIN_W = 300
/** Room the map keeps however wide the pane is dragged. */
const MAP_MIN = 240
/** Coming back to the window reads the pull request again, if it's been this long. */
const STALE_MS = 30_000

const ICONS = {
  reload: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3"/>',
  dock: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6 3v10"/>',
  browser: '<path d="M9 3h4v4M13 3 7.5 8.5M11 9.5V13H3V5h3.5"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
}
const icon = (name: keyof typeof ICONS) =>
  `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// ---------- GitHub's HTML, made safe to put in the page ----------

const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'TEMPLATE', 'LINK', 'META', 'SVG', 'MATH', 'NOSCRIPT', 'BUTTON', 'TEXTAREA', 'SELECT'])
const KEEP = new Set(
  'P BR HR H1 H2 H3 H4 H5 H6 STRONG B EM I DEL S INS CODE PRE BLOCKQUOTE UL OL LI A IMG TABLE THEAD TBODY TR TH TD DETAILS SUMMARY SPAN DIV SUP SUB KBD INPUT DL DT DD MARK SMALL PICTURE SOURCE VIDEO G-EMOJI'.split(' '),
)
const ATTRS = new Set(['href', 'src', 'srcset', 'alt', 'title', 'align', 'colspan', 'rowspan', 'open', 'type', 'checked', 'width', 'height', 'controls', 'start'])
const webLink = (v: string, base: string) => {
  try {
    const u = new URL(v, base)
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' ? u.href : null
  } catch {
    return null
  }
}

/** GitHub renders comments' Markdown itself; this keeps only plain content of it (no scripts, handlers or styles), with links made absolute. */
export function cleanHtml(html: string, base: string): DocumentFragment {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const walk = (el: Element) => {
    for (const child of [...el.children]) {
      if (DROP.has(child.tagName)) {
        child.remove()
        continue
      }
      walk(child)
      if (!KEEP.has(child.tagName)) {
        child.replaceWith(...child.childNodes)
        continue
      }
      for (const a of [...child.attributes]) {
        const name = a.name.toLowerCase()
        if (!ATTRS.has(name)) child.removeAttribute(a.name)
        else if (name === 'href' || name === 'src') {
          const u = webLink(a.value, base)
          if (u) child.setAttribute(name, u)
          else child.removeAttribute(a.name)
        } else if (name === 'srcset') child.removeAttribute(a.name)
      }
      if (child.tagName === 'INPUT') {
        if (child.getAttribute('type') !== 'checkbox') child.remove()
        else child.setAttribute('disabled', '')
      }
      if (child.tagName === 'A') child.setAttribute('target', '_blank'), child.setAttribute('rel', 'noopener noreferrer')
      if (child.tagName === 'IMG') child.setAttribute('loading', 'lazy')
    }
  }
  walk(doc.body)
  const frag = document.createDocumentFragment()
  frag.append(...doc.body.childNodes)
  return frag
}

// ---------- the pieces of a pull request ----------

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
/** "3 days ago" */
export function ago(iso: string, now = Date.now()): string {
  const s = (new Date(iso).getTime() - now) / 1000
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['second', 60], ['minute', 60], ['hour', 24], ['day', 7], ['week', 4.35], ['month', 12], ['year', Infinity]]
  let v = s
  for (const [unit, n] of steps) {
    if (Math.abs(v) < n) return rtf.format(Math.round(v), unit)
    v /= n
  }
  return ''
}

const avatar = (u: GhUser) => (u.avatar ? `<img class="gh-av" src="${esc(u.avatar)}" alt="" width="20" height="20">` : '<span class="gh-av"></span>')
const who = (u: GhUser) => (u.url ? `<a href="${esc(u.url)}" target="_blank" rel="noopener noreferrer"><b>${esc(u.login)}</b></a>` : `<b>${esc(u.login)}</b>`)
const when = (c: { at: string; url: string }) => `<a class="gh-when" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" title="${esc(new Date(c.at).toLocaleString())}">${esc(ago(c.at))}</a>`

const STATE: Record<string, [string, string]> = {
  OPEN: ['Open', 'open'],
  DRAFT: ['Draft', 'draft'],
  MERGED: ['Merged', 'merged'],
  CLOSED: ['Closed', 'closed'],
}
const DECISION: Record<string, [string, string]> = {
  APPROVED: ['Approved', 'pass'],
  CHANGES_REQUESTED: ['Changes requested', 'fail'],
  REVIEW_REQUIRED: ['Review required', 'pending'],
}
const REVIEW: Record<string, string> = {
  APPROVED: 'approved these changes',
  CHANGES_REQUESTED: 'requested changes',
  COMMENTED: 'reviewed',
  DISMISSED: 'reviewed (dismissed)',
  PENDING: 'started a review',
}
const CHECK_ORDER: GhCheck['state'][] = ['fail', 'pending', 'pass', 'neutral', 'skip']
const CHECK_WORD: Record<GhCheck['state'], string> = { fail: 'failed', pending: 'running', pass: 'passed', neutral: 'neutral', skip: 'skipped' }
const CHECK_MARK: Record<GhCheck['state'], string> = { fail: '✕', pending: '●', pass: '✓', neutral: '–', skip: '–' }

/** One line saying how the checks went: "1 failed, 6 passed". */
export function checksSummary(checks: GhCheck[]): string {
  const n = new Map<GhCheck['state'], number>()
  for (const c of checks) n.set(c.state, (n.get(c.state) ?? 0) + 1)
  return CHECK_ORDER.filter((s) => n.get(s)).map((s) => `${n.get(s)} ${CHECK_WORD[s]}`).join(', ')
}

type Item = { at: string; el: HTMLElement }

export function setupGitHub(opts: {
  /** The open branch on GitHub; rejects with the reason there's none (no repo open, no GitHub remote). */
  target: () => Promise<GitHubInfo>
  /** Zooms the map to a file a review comment is on: a message if it isn't on the map. */
  showFile: (path: string) => string | undefined
  /** Opens a page in the browser (the desktop app's own way, or a new tab). */
  openUrl: (url: string) => void
  /** Tells the header's button whether the pane is open. */
  onToggle: (open: boolean) => void
  error: (message: string) => void
}): GitHubPane {
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

  const main = document.querySelector('main')!
  const splitter = document.createElement('div')
  splitter.id = 'gh-splitter'
  splitter.setAttribute('role', 'separator')
  splitter.setAttribute('aria-orientation', 'vertical')
  splitter.setAttribute('aria-label', 'Resize the GitHub pane')
  splitter.tabIndex = 0
  splitter.title = 'Drag to resize · double-click to reset'
  const pane = document.createElement('aside')
  pane.id = 'gh'
  pane.setAttribute('aria-label', 'GitHub')
  pane.innerHTML = `
    <div class="gh-bar">
      <span class="gh-title">GitHub</span>
      <button class="gh-reload" title="Read it again" aria-label="Reload">${icon('reload')}</button>
      <button class="gh-dock" aria-label="Dock on the other side">${icon('dock')}</button>
      <button class="gh-browser" title="Open on GitHub" aria-label="Open on GitHub">${icon('browser')}</button>
      <button class="gh-close" title="Close" aria-label="Close">${icon('close')}</button>
    </div>
    <div class="gh-body" tabindex="-1"></div>`
  pane.hidden = splitter.hidden = true
  main.append(splitter, pane)
  const body = pane.querySelector<HTMLElement>('.gh-body')!
  const title = pane.querySelector<HTMLElement>('.gh-title')!
  const browserBtn = pane.querySelector<HTMLButtonElement>('.gh-browser')!

  let open = false
  let info: GitHubInfo | null = null
  /** When the pane last read the pull request. */
  let readAt = 0
  let seq = 0

  // Links open in the browser, never in the app's own window.
  pane.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('a[href]') as HTMLAnchorElement | null
    if (!a || !pane.contains(a)) return
    e.preventDefault()
    opts.openUrl(a.href)
  })
  // Keys typed in the pane are the pane's (the map's j, k and arrows listen on the window), except Escape and its own shortcut.
  pane.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && !e.metaKey && !e.ctrlKey) e.stopPropagation()
  })

  // ---------- where it sits ----------

  const clamp = (w: number) => {
    const panel = document.getElementById('panel')?.offsetWidth ?? 0
    return Math.round(Math.max(MIN_W, Math.min(w, window.innerWidth - panel - MAP_MIN)))
  }
  function layout() {
    const left = settings.githubLeft
    // Flex order: [pane, divider] map | divider panel, or map | divider panel [divider, pane].
    pane.style.order = left ? '-2' : '20'
    splitter.style.order = left ? '-1' : '19'
    pane.classList.toggle('left', left)
    pane.style.width = clamp(settings.githubWidth) + 'px'
    splitter.setAttribute('aria-valuenow', String(pane.offsetWidth))
    pane.querySelector<HTMLElement>('.gh-dock')!.title = left ? 'Dock on the right' : 'Dock on the left'
    // Toasts sit in the bottom right corner: keep them clear of the pane there.
    document.documentElement.style.setProperty('--gh-right', open && !left ? `${pane.offsetWidth}px` : '0px')
  }
  onSettingsChange((changed) => {
    if (changed.includes('githubLeft') || changed.includes('githubWidth')) layout()
  })
  window.addEventListener('resize', () => open && layout())

  splitter.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    splitter.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startW = pane.offsetWidth
    const sign = settings.githubLeft ? 1 : -1
    splitter.classList.add('dragging')
    document.body.classList.add('resizing')
    const width = (ev: PointerEvent) => clamp(startW + sign * (ev.clientX - startX))
    const move = (ev: PointerEvent) => (pane.style.width = width(ev) + 'px')
    const up = (ev: PointerEvent) => {
      update({ githubWidth: width(ev) })
      splitter.classList.remove('dragging')
      document.body.classList.remove('resizing')
      splitter.removeEventListener('pointermove', move)
      splitter.removeEventListener('pointerup', up)
      splitter.removeEventListener('pointercancel', up)
    }
    splitter.addEventListener('pointermove', move)
    splitter.addEventListener('pointerup', up)
    splitter.addEventListener('pointercancel', up)
  })
  splitter.addEventListener('dblclick', () => update({ githubWidth: DEFS.githubWidth.default }))
  splitter.addEventListener('keydown', (e) => {
    const step = (e.shiftKey ? 80 : 20) * (settings.githubLeft ? 1 : -1)
    if (e.key === 'ArrowRight') update({ githubWidth: clamp(pane.offsetWidth + step) })
    else if (e.key === 'ArrowLeft') update({ githubWidth: clamp(pane.offsetWidth - step) })
    else return
    e.preventDefault()
  })

  // ---------- what it shows ----------

  const el = (tag: string, cls: string, html = '') => {
    const e = document.createElement(tag)
    e.className = cls
    e.innerHTML = html
    return e
  }
  const md = (html: string, base: string, empty = '') => {
    const d = el('div', 'gh-md')
    if (html.trim()) d.append(cleanHtml(html, base))
    else d.innerHTML = empty
    return d
  }

  function commentCard(c: GhComment, verb: string, base: string, cls = '') {
    const card = el('article', `gh-card ${cls}`)
    card.append(el('div', 'gh-card-head', `${avatar(c.author)} ${who(c.author)} ${verb} ${when(c)}`))
    if (c.html.trim()) card.append(md(c.html, base))
    return card
  }

  function threadCard(t: GhThread, base: string) {
    const card = el('article', 'gh-card gh-thread' + (t.resolved ? ' resolved' : ''))
    const head = el('div', 'gh-thread-head')
    const file = el('button', 'gh-file', esc(t.path) + (t.line ? `<span>:${t.line}</span>` : ''))
    file.title = 'Show this file on the map'
    file.onclick = () => {
      const m = opts.showFile(t.path)
      if (m) opts.error(m)
    }
    head.append(file)
    if (t.outdated) head.append(el('span', 'gh-tag', 'Outdated'))
    if (t.resolved) head.append(el('span', 'gh-tag', 'Resolved'))
    card.append(head)
    for (const [i, c] of t.comments.entries()) {
      card.append(el('div', 'gh-card-head', `${avatar(c.author)} ${who(c.author)} ${i ? 'replied' : 'commented'} ${when(c)}`), md(c.html, base))
    }
    return card
  }

  function checksBlock(checks: GhCheck[]) {
    const d = el('details', 'gh-checks') as HTMLDetailsElement
    const worst = CHECK_ORDER.find((s) => checks.some((c) => c.state === s)) ?? 'neutral'
    d.open = worst === 'fail'
    d.append(el('summary', '', `<span class="gh-mark ${worst}">${CHECK_MARK[worst]}</span> Checks: ${esc(checksSummary(checks))}`))
    const list = el('ul', '')
    for (const c of [...checks].sort((a, b) => CHECK_ORDER.indexOf(a.state) - CHECK_ORDER.indexOf(b.state))) {
      const name = c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.name)}</a>` : esc(c.name)
      list.append(el('li', '', `<span class="gh-mark ${c.state}" title="${CHECK_WORD[c.state]}">${CHECK_MARK[c.state]}</span> ${name}${c.text ? ` <span class="gh-dim">${esc(c.text)}</span>` : ''}`))
    }
    d.append(list)
    return d
  }

  function renderPull(p: GitHubPull) {
    const base = p.url
    const [label, cls] = STATE[p.state === 'OPEN' && p.draft ? 'DRAFT' : p.state] ?? [p.state, 'closed']
    const head = el('div', 'gh-head')
    head.append(el('h2', '', `${esc(p.title)} <span class="gh-dim">#${p.number}</span>`))
    const meta = el('div', 'gh-meta', `<span class="gh-state ${cls}">${label}</span> ${avatar(p.author)} ${who(p.author)} · <code>${esc(p.head)}</code> → <code>${esc(p.base)}</code>`)
    head.append(meta)
    const decision = p.reviewDecision ? DECISION[p.reviewDecision] : undefined
    head.append(
      el(
        'div',
        'gh-meta',
        `<span class="gh-add">+${p.additions}</span> <span class="gh-del">−${p.deletions}</span> · ${p.changedFiles} file${p.changedFiles === 1 ? '' : 's'} · opened ${esc(ago(p.createdAt))}` +
          (decision ? ` · <span class="gh-mark ${decision[1]}">${decision[0]}</span>` : ''),
      ),
    )
    const out: Node[] = [head]
    if (p.checks.length) out.push(checksBlock(p.checks))
    out.push(md(p.html, base, '<p class="gh-dim">No description.</p>'))

    // The conversation, oldest first, as on GitHub. A review that's only its comments on lines shows as those threads.
    const items: Item[] = [
      ...p.comments.map((c) => ({ at: c.at, el: commentCard(c, 'commented', base) })),
      ...p.reviews
        .filter((r: GhReview) => r.html.trim() || r.state !== 'COMMENTED')
        .map((r) => ({ at: r.at, el: commentCard(r, REVIEW[r.state] ?? 'reviewed', base, `review ${r.state.toLowerCase()}`) })),
      ...p.threads.filter((t) => t.comments.length).map((t) => ({ at: t.comments[0].at, el: threadCard(t, base) })),
    ].sort((a, b) => a.at.localeCompare(b.at))
    const conv = el('section', 'gh-conv')
    conv.append(el('h3', '', items.length ? `Conversation <span class="gh-dim">${items.length}</span>` : 'Conversation'))
    if (items.length) conv.append(...items.map((i) => i.el))
    else conv.append(el('p', 'gh-dim', 'No comments yet.'))
    conv.append(el('p', 'gh-foot', `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Reply or review on GitHub</a>`))
    out.push(conv)
    return out
  }

  /** No pull request (or it couldn't be read): says so, with where to go on GitHub. */
  function renderNone(i: GitHubInfo) {
    const go = (text: string) => `<p><a class="gh-go" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${text}</a></p>`
    if (i.error) return [el('div', 'gh-empty', `<p>The pull request couldn’t be read: ${esc(i.error)}</p>${go('Open it on GitHub')}`)]
    const say = {
      compare: ['This branch has no pull request yet.', 'Open a pull request on GitHub'],
      tree: ['This branch has no commits of its own to open a pull request with.', 'See the branch on GitHub'],
      repo: ['This branch isn’t on GitHub yet: push it to open a pull request.', 'See the repo on GitHub'],
      pull: ['', 'Open it on GitHub'],
    }[i.kind]
    return [el('div', 'gh-empty', `<p>${say[0]}</p>${go(say[1])}`)]
  }

  function render(nodes: Node[], keepScroll: boolean) {
    const top = body.scrollTop
    body.replaceChildren(...nodes)
    body.scrollTop = keepScroll ? top : 0
  }

  async function load() {
    const mine = ++seq
    const same = info
    if (!info) render([el('p', 'gh-empty gh-dim', 'Finding the pull request…')], false)
    pane.classList.add('loading')
    try {
      const i = await opts.target()
      if (mine !== seq) return
      const keep = !!same && same.url === i.url
      info = i
      readAt = Date.now()
      title.textContent = i.pull ? `Pull request #${i.pull.number}` : 'GitHub'
      title.title = i.url
      browserBtn.title = i.pull ? 'Open the pull request on GitHub' : 'Open on GitHub'
      render(i.pull ? renderPull(i.pull) : renderNone(i), keep)
    } catch (e) {
      if (mine !== seq) return
      info = null
      title.textContent = 'GitHub'
      render([el('p', 'gh-empty gh-dim', esc(message(e)))], false)
    } finally {
      if (mine === seq) pane.classList.remove('loading')
    }
  }

  // Coming back to the window (from GitHub, say, after replying): read it again.
  window.addEventListener('focus', () => {
    if (open && Date.now() - readAt > STALE_MS) void load()
  })

  function setOpen(o: boolean) {
    if (o === open) return
    open = o
    pane.hidden = splitter.hidden = !o
    opts.onToggle(o)
    layout()
    if (o) void load()
    else seq++
  }

  pane.querySelector<HTMLButtonElement>('.gh-reload')!.onclick = () => void load()
  browserBtn.onclick = () => (info ? opts.openUrl(info.url) : void opts.target().then((i) => opts.openUrl(i.url), (e) => opts.error(message(e))))
  pane.querySelector<HTMLButtonElement>('.gh-dock')!.onclick = () => update({ githubLeft: !settings.githubLeft })
  pane.querySelector<HTMLButtonElement>('.gh-close')!.onclick = () => setOpen(false)

  return {
    get open() {
      return open
    },
    toggle: () => setOpen(!open),
    branchChanged: () => {
      info = null
      if (open) void load()
    },
  }
}
