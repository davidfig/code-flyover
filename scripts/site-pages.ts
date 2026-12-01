// Writes the site's subpages: site/changelog.html from CHANGELOG.md, the same file the app shows under What's New, and
// site/privacy.html and site/terms.html from their bodies in scripts/site-pages/. Each borrows the landing page's
// <style> block (site/index.html), so every page keeps the same colours and type.
//
// Run with `npm run site:pages`; `npm run deploy:site` runs it first.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { changelogHtml } from '../shared/changelog.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
const style = /<style>([\s\S]*?)<\/style>/.exec(read('site/index.html'))?.[1]
if (!style) throw new Error('site/index.html has no <style> block to borrow')

// Shared by every subpage: a single text column, with the changelog's releases and the legal pages' headings.
const own = `
.doc{max-width:760px;padding:40px 0 72px}
.doc h1{font-size:clamp(30px,5vw,44px);margin:0 0 10px;max-width:none;text-align:left}
.doc .lead{margin:0 0 24px;text-align:left}
.doc .updated{margin:0 0 18px;color:var(--muted);font-size:15px}
.doc h2{font-size:24px;letter-spacing:-.01em;margin:36px 0 8px;padding-top:28px;border-top:1px solid var(--line)}
.doc h3{font-size:18px;margin:22px 0 6px}
.doc ul{margin:6px 0;padding-left:22px}
.doc li{margin:8px 0}
.release{padding:28px 0;border-top:1px solid var(--line)}
.release h3{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;margin:0 0 8px;font-size:24px;letter-spacing:-.01em}
.release time{font-size:15px;font-weight:400;color:var(--muted)}
.release h4{margin:20px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted)}
.release p{margin:8px 0}
.release ul{margin:6px 0;padding-left:22px}
.release li{margin:6px 0}
.doc code{font:.88em var(--mono);padding:1px 5px;border-radius:5px;background:var(--panel);border:1px solid var(--line)}
`

interface Page {
  file: string
  slug: string
  title: string
  description: string
  source: string
  body: string
}

function render(p: Page): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${p.title} — Code Flyover</title>
<meta name="description" content="${p.description}">
<meta property="og:title" content="Code Flyover ${p.title.toLowerCase()}">
<meta property="og:url" content="https://codeflyover.app/${p.slug}">
<link rel="icon" href="icon.png">
<!-- Made by scripts/site-pages.ts from ${p.source}. Edit that file, not this one. -->
<style>${style}${own}</style>
</head>
<body>
<div class="wrap">
  <nav>
    <a class="brand" href="/"><img src="icon.png" alt="">Code Flyover</a>
    <a class="l" href="/#download">Download</a>
    <a class="l" href="https://github.com/davidfig/code-flyover">GitHub</a>
  </nav>
  <main class="doc">
${p.body}
  </main>
  <footer>
    <span>© 2026 David Figatner · MIT licensed</span>
    <a href="https://github.com/davidfig/code-flyover">GitHub</a>
    <a href="/changelog">Changelog</a>
    <a href="/privacy">Privacy</a>
    <a href="/terms">Terms</a>
    <span class="r">codeflyover.app</span>
  </footer>
</div>
</body>
</html>
`
}

const pages: Page[] = [
  {
    file: 'site/changelog.html',
    slug: 'changelog',
    title: 'Changelog',
    description: 'What changed in each release of Code Flyover.',
    source: 'CHANGELOG.md',
    body: `    <h1>Changelog</h1>
    <p class="lead">What changed in each release. The app shows the same list under <strong>What’s New</strong>, and updates itself when a new release is out.</p>
${changelogHtml(read('CHANGELOG.md'))}`,
  },
  {
    file: 'site/privacy.html',
    slug: 'privacy',
    title: 'Privacy policy',
    description: 'Code Flyover reads your code on your computer. There is no Code Flyover server, no analytics, and your code is never sent to us.',
    source: 'scripts/site-pages/privacy.html',
    body: read('scripts/site-pages/privacy.html').trimEnd(),
  },
  {
    file: 'site/terms.html',
    slug: 'terms',
    title: 'Terms of use',
    description: 'The terms for using Code Flyover, a free, open-source code review app.',
    source: 'scripts/site-pages/terms.html',
    body: read('scripts/site-pages/terms.html').trimEnd(),
  },
]

for (const p of pages) {
  writeFileSync(path.join(root, p.file), render(p))
  console.log(`Wrote ${p.file}`)
}
