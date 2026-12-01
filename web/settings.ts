// The app's settings: every choice the app makes that's a matter of taste rather than of what's right (how wide a code
// column is, when a folder opens, how far you can zoom, what the map shows). Each has a
// default, a range and a line of help, which the Settings dialog (settingsDialog.ts) is built from.
//
// No page code, so the text layout worker imports it too: the page posts it the values (text/worker.ts) and both read
// `settings` at the moment they need a value. Stored and imported/exported by settingsStore.ts, as JSON:
//   { "codeFlyoverSettings": 1, "settings": { "codeColumns": 100, … } }

import { cleanShortcut } from './keys.ts'

export type SettingGroup = 'Code' | 'Map' | 'Zoom and mouse' | 'Keyboard' | 'Window'
export const GROUPS: SettingGroup[] = ['Code', 'Map', 'Zoom and mouse', 'Keyboard', 'Window']

interface Base {
  group: SettingGroup
  label: string
  help: string
}
export interface NumberDef extends Base {
  type: 'number'
  default: number
  /** The smallest value that still works; there's no largest. */
  min: number
  /** How much the arrow keys move it; values are kept to its decimals. */
  step: number
  unit?: string
}
export interface BooleanDef extends Base {
  type: 'boolean'
  default: boolean
}
/** A keyboard shortcut (keys.ts). No two commands share one. */
export interface KeyDef extends Base {
  type: 'key'
  default: string
}
export type SettingDef = NumberDef | BooleanDef | KeyDef

const num = (group: SettingGroup, label: string, help: string, d: number, min: number, step: number, unit?: string): NumberDef => ({ type: 'number', group, label, help, default: d, min, step, unit })
const bool = (group: SettingGroup, label: string, help: string, d: boolean): BooleanDef => ({ type: 'boolean', group, label, help, default: d })
const key = (label: string, help: string, d: string): KeyDef => ({ type: 'key', group: 'Keyboard', label, help, default: d })

export const DEFS = {
  // Code
  codeColumns: num('Code', 'Code width', 'Characters on a line before it wraps. Sets how wide every file column on the map is.', 100, 20, 1, 'characters'),
  tabWidth: num('Code', 'Tab width', 'How many spaces a tab takes in the code.', 2, 1, 1, 'spaces'),
  expandLines: num('Code', 'Lines per “show more”', 'How many hidden lines one ↑ or ↓ button between two changes shows.', 20, 1, 1, 'lines'),
  tallestFileLines: num('Code', 'Tallest file box', 'How many lines of diff a file box grows to. A longer diff scrolls inside its box.', 107, 5, 1, 'lines'),

  // Map: what it shows
  showUnchanged: bool('Map', 'Unchanged files', 'Lay out the whole repo, not just the files the branch touches.', false),
  showCode: bool('Map', 'Code', 'Source and generated files on the map.', true),
  showDocs: bool('Map', 'Docs', 'Markdown and text files on the map.', true),
  showTests: bool('Map', 'Tests', 'Unit and end-to-end tests on the map.', false),
  showLocales: bool('Map', 'Translations', 'Translation files on the map.', false),
  showImpacted: bool('Map', 'Importers of changed files', 'Show and shade the files that import a changed file.', true),
  dimUnchanged: bool('Map', 'Dim unchanged files', 'Fade the files the branch doesn’t touch.', false),
  showTiming: bool('Map', 'Frame timing', 'A readout of how long each frame takes to draw.', false),

  // Zoom and mouse
  openPx: num('Zoom and mouse', 'Folders open at', 'A module or folder shows what’s inside once it’s this wide on screen (its short side).', 170, 10, 10, 'px'),
  codeFadeFromPx: num('Zoom and mouse', 'Code appears at', 'Code this many pixels high starts to fade in, headings fade out, and clicks go to the code.', 3, 0.5, 0.5, 'px'),
  codeReadablePx: num('Zoom and mouse', 'Code is fully shown at', 'From this text size the code is drawn in full and the view counts as reading the diff.', 6.6, 1, 0.1, 'px'),
  readZoomPercent: num('Zoom and mouse', 'Reading size', 'How big code gets when you double-click a file to read it, against its normal 12 px. A narrow window shows it smaller, to fit.', 150, 50, 25, '%'),
  maxZoomPercent: num('Zoom and mouse', 'Deepest zoom', 'How big code gets at the deepest zoom, against its normal 12 px.', 300, 100, 25, '%'),
  zoomSpeed: num('Zoom and mouse', 'Zoom speed', 'How fast a pinch or ⌘-scroll zooms.', 1, 0.1, 0.25, '×'),
  flyMs: num('Zoom and mouse', 'Fly time', 'How long the view takes to move to something you picked. 0 jumps straight there.', 650, 0, 50, 'ms'),
  doubleClickMs: num('Zoom and mouse', 'Double-click speed', 'The longest gap between two clicks that still counts as a double click.', 400, 50, 25, 'ms'),

  // Keyboard
  keyNextFile: key('Next file', 'Select the next file on the map.', 'ArrowRight'),
  keyPrevFile: key('Previous file', 'Select the previous file on the map.', 'ArrowLeft'),
  keyNextSection: key('Next section', 'Select the first file of the next section (the files in one folder).', 'Shift+ArrowRight'),
  keyPrevSection: key('Previous section', 'Select the first file of the previous section.', 'Shift+ArrowLeft'),
  keyScrollDown: key('Scroll down', 'Scroll the selected file down.', 'ArrowDown'),
  keyScrollUp: key('Scroll up', 'Scroll the selected file up.', 'ArrowUp'),
  keyNextFinding: key('Next finding', 'Go to the next finding of the review.', 'J'),
  keyPrevFinding: key('Previous finding', 'Go to the previous finding of the review.', 'K'),
  keyWholeRepo: key('Changes / Whole repo', 'Switch between the files the branch changes and the whole repo.', 'U'),
  keyCode: key('Show code', 'Show or hide code on the map.', 'C'),
  keyDocs: key('Show docs', 'Show or hide docs on the map.', 'D'),
  keyTests: key('Show tests', 'Show or hide tests on the map.', 'T'),
  keyLocales: key('Show translations', 'Show or hide translations on the map.', 'L'),
  keyGitHub: key('GitHub pane', 'Open or close the GitHub pane: the branch’s pull request, if it has one.', 'G'),

  // Window
  panelWidth: num('Window', 'Side panel width', 'Dragging the divider sets this too; double-clicking it puts it back to the default.', 400, 260, 10, 'px'),
  panelTextPx: num('Window', 'Side panel text size', 'The size of the side panel’s body text. Headings, tags and code in it grow and shrink with it.', 13, 8, 1, 'px'),
  tipTextPx: num('Window', 'Hover card text size', 'The size of the text in the card that shows when you hover over a file or folder on the map.', 12, 8, 1, 'px'),
  liveCheckSeconds: num('Window', 'Check for new commits every', 'How often the open branch is checked for new commits and newly saved reviews while the window is in front.', 4, 1, 1, 's'),
  githubWidth: num('Window', 'GitHub pane width', 'How wide the GitHub pane is. Dragging its divider sets this too; double-clicking it puts it back to the default.', 560, 300, 10, 'px'),
  githubLeft: bool('Window', 'GitHub pane on the left', 'Dock the GitHub pane to the left of the map, not the right of the side panel. Its dock button switches it too.', false),
  showPrs: bool('Window', 'Pull request numbers', 'Show each branch’s GitHub pull request number (#123) in the branch list. This contacts GitHub, through git and the sign-in it already uses.', false),
} satisfies Record<string, SettingDef>

export type SettingKey = keyof typeof DEFS
export type Settings = { -readonly [K in SettingKey]: (typeof DEFS)[K]['default'] }

export const KEYS = Object.keys(DEFS) as SettingKey[]

/** The settings that are keyboard shortcuts. */
export const SHORTCUT_KEYS = KEYS.filter((k) => DEFS[k].type === 'key')

export function defaults(): Settings {
  return Object.fromEntries(KEYS.map((k) => [k, DEFS[k].default])) as Settings
}

/** The values in use now. Change them with `update`, never directly. */
export const settings: Settings = defaults()

/**
 * A value made safe: a number kept to its step's decimals and at least its minimum; undefined when it can't be used
 * (wrong type).
 */
export function clean(key: SettingKey, v: unknown): Settings[SettingKey] | undefined {
  const d: SettingDef = DEFS[key]
  if (d.type === 'boolean') return typeof v === 'boolean' ? v : undefined
  if (d.type === 'key') return typeof v === 'string' ? cleanShortcut(v) : undefined
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isFinite(n)) return undefined
  const decimals = (String(d.step).split('.')[1] ?? '').length
  return Math.max(d.min, Number(n.toFixed(decimals)))
}

type Listener = (changed: SettingKey[]) => void
const listeners = new Set<Listener>()
export function onSettingsChange(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * Sets some values (cleaned; unknown keys and unusable values are left out) and tells the listeners which changed.
 * Returns the keys it couldn't use.
 */
export function update(values: Record<string, unknown>, notify = true): { changed: SettingKey[]; rejected: string[] } {
  const changed: SettingKey[] = []
  const rejected: string[] = []
  for (const [k, v] of Object.entries(values)) {
    if (!(k in DEFS)) {
      rejected.push(k)
      continue
    }
    const key = k as SettingKey
    const c = clean(key, v)
    if (c === undefined) {
      rejected.push(k)
      continue
    }
    if (settings[key] !== c) {
      ;(settings as Record<SettingKey, unknown>)[key] = c
      changed.push(key)
    }
  }
  // Code that fades in has to be fully shown at a bigger size than where it starts.
  if (settings.codeReadablePx <= settings.codeFadeFromPx) {
    settings.codeReadablePx = Number((settings.codeFadeFromPx + 0.5).toFixed(4))
    if (!changed.includes('codeReadablePx')) changed.push('codeReadablePx')
  }
  // A shortcut does one thing: whoever was just given it keeps it (one that was chosen, over a default), and any other
  // command that had it has none.
  const rank = (k: SettingKey) => (!(k in values) ? 2 : settings[k] === DEFS[k].default ? 1 : 0)
  const taken = new Set<unknown>()
  for (const k of [...SHORTCUT_KEYS].sort((a, b) => rank(a) - rank(b))) {
    if (settings[k] === '') continue
    if (!taken.has(settings[k])) taken.add(settings[k])
    else {
      ;(settings as Record<SettingKey, unknown>)[k] = ''
      if (!changed.includes(k)) changed.push(k)
    }
  }
  if (notify && changed.length) for (const fn of listeners) fn(changed)
  return { changed, rejected }
}

// ---------- what the settings come to ----------

/** The code's text size, and the width of one character of it (Liberation Mono: 0.6 em). */
export const CODE_PX = 12
export const CHAR_PX = 7.2

/**
 * A file column's width in text px: the line-number gutter (11.5 characters), `codeColumns` characters of code, and the
 * right margin (8px), so lines up to that long don't wrap (text/layout.ts wraps the same way). 812 at 100 characters.
 */
export const colW = (): number => Math.ceil((11.5 + settings.codeColumns) * CHAR_PX + 8) + 1

/** A tab, as the code shows it. */
export const tabSpaces = (): string => ' '.repeat(settings.tabWidth)

/** The settings a file's text layout depends on: when one changes, every file is laid out again. */
export const LAYOUT_KEYS: SettingKey[] = ['codeColumns', 'tabWidth', 'expandLines', 'tallestFileLines']
