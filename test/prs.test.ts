// Remote addresses and pull request refs (server/prs.ts). Run: npm test

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkState, isGitHub, parsePull, parsePulls, webUrl } from '../server/prs.ts'

test('a remote address becomes its page on the web', () => {
  assert.equal(webUrl('git@github.com:davidfig/code-flyover.git'), 'https://github.com/davidfig/code-flyover')
  assert.equal(webUrl('https://github.com/davidfig/code-flyover.git'), 'https://github.com/davidfig/code-flyover')
  assert.equal(webUrl('https://github.com/davidfig/code-flyover'), 'https://github.com/davidfig/code-flyover')
  assert.equal(webUrl('https://user@github.com/davidfig/code-flyover/'), 'https://github.com/davidfig/code-flyover')
  assert.equal(webUrl('ssh://git@ssh.github.com:443/davidfig/code-flyover.git'), 'https://github.com/davidfig/code-flyover')
  assert.equal(webUrl('git@github.acme.com:team/app.git'), 'https://github.acme.com/team/app')
})

test('GitHub remotes are told from others', () => {
  assert.ok(isGitHub('git@github.com:a/b.git'))
  assert.ok(!isGitHub('git@gitlab.com:a/b.git'))
})

test('pull request heads are read from ls-remote', () => {
  const sha = 'a'.repeat(40)
  assert.deepEqual([...parsePulls(`${sha}\trefs/pull/3/head\n${sha}\trefs/pull/7/head\n`)], [[sha, 7]])
})

test('check runs and commit statuses come out in one vocabulary', () => {
  assert.equal(checkState({ __typename: 'CheckRun', status: 'IN_PROGRESS', conclusion: null }), 'pending')
  assert.equal(checkState({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' }), 'pass')
  assert.equal(checkState({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'TIMED_OUT' }), 'fail')
  assert.equal(checkState({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SKIPPED' }), 'skip')
  assert.equal(checkState({ __typename: 'StatusContext', state: 'ERROR' }), 'fail')
  assert.equal(checkState({ __typename: 'StatusContext', state: 'PENDING' }), 'pending')
})

test("GitHub's answer becomes the pane's pull request", () => {
  const who = { login: 'ann', avatarUrl: 'https://a/ann', url: 'https://github.com/ann' }
  const p = parsePull({
    data: {
      repository: {
        pullRequest: {
          number: 7, title: 'T', url: 'https://github.com/o/r/pull/7', state: 'OPEN', isDraft: true, createdAt: '2026-01-01T00:00:00Z',
          bodyHTML: '<p>hi</p>', author: who, baseRefName: 'main', headRefName: 'feat', additions: 3, deletions: 1, changedFiles: 2, reviewDecision: null,
          comments: { nodes: [{ author: null, createdAt: '2026-01-02T00:00:00Z', bodyHTML: '<p>c</p>', url: 'u1' }] },
          reviews: { nodes: [{ author: who, createdAt: '2026-01-03T00:00:00Z', submittedAt: '2026-01-04T00:00:00Z', bodyHTML: '', url: 'u2', state: 'APPROVED' }] },
          reviewThreads: { nodes: [{ isResolved: false, isOutdated: true, path: 'a.ts', line: null, originalLine: 12, comments: { nodes: [{ author: who, createdAt: '2026-01-03T00:00:00Z', bodyHTML: 'x', url: 'u3' }] } }] },
          commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [
            { __typename: 'CheckRun', name: 'ci', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'd', title: null },
            { __typename: 'StatusContext', context: 'deploy', state: 'SUCCESS', targetUrl: null, description: 'ok' },
          ] } } } }] },
        },
      },
    },
  })
  assert.equal(p.draft, true)
  assert.equal(p.reviewDecision, undefined)
  assert.deepEqual(p.comments[0].author, { login: 'ghost' })
  assert.equal(p.reviews[0].at, '2026-01-04T00:00:00Z')
  assert.deepEqual(p.threads[0], { path: 'a.ts', line: 12, resolved: false, outdated: true, comments: [{ author: { login: 'ann', avatar: 'https://a/ann', url: 'https://github.com/ann' }, at: '2026-01-03T00:00:00Z', html: 'x', url: 'u3' }] })
  assert.deepEqual(p.checks, [
    { name: 'ci', state: 'fail', url: 'd', text: undefined },
    { name: 'deploy', state: 'pass', url: undefined, text: 'ok' },
  ])
})

test('a pull request with no checks has none', () => {
  const p = parsePull({ data: { repository: { pullRequest: {
    number: 1, title: '', url: '', state: 'MERGED', isDraft: false, createdAt: '', bodyHTML: null, author: null, baseRefName: 'main', headRefName: 'x',
    additions: 0, deletions: 0, changedFiles: 0, comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [] }, commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
  } } } })
  assert.deepEqual(p.checks, [])
  assert.equal(p.html, '')
})
