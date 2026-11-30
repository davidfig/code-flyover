// Driving the open window from outside: an agent (or a script) asks for a repo, branch, file or change with
// `flyover show` (POST /api/view), and every open window, browser tab or desktop app, gets it at once over an event
// stream (GET /api/view/events). The first window to finish answers with what it's showing now.
//
// Kept on globalThis: Vite loads server/api.ts afresh when it's edited, and the open streams must outlive that.
import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import type { ViewCommand, ViewResult, ViewState } from '../shared/types.ts'

interface Hub {
  windows: Set<ServerResponse>
  waiting: Map<string, (r: ViewResult) => void>
  /** what the window last moved showed */
  state: ViewState | null
}
const g = globalThis as { __flyoverView?: Hub }
const hub: Hub = (g.__flyoverView ??= { windows: new Set(), waiting: new Map(), state: null })

/** How long a command waits for a window to answer: long enough for a big branch's map to be made. */
const ANSWER_MS = 30_000
const KEEPALIVE_MS = 25_000

/** A window's event stream: commands arrive as `view` events. */
export function listen(res: ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
  res.write(': open\n\n')
  hub.windows.add(res)
  const ping = setInterval(() => res.write(': ping\n\n'), KEEPALIVE_MS)
  res.on('close', () => {
    clearInterval(ping)
    hub.windows.delete(res)
  })
}

export const windowCount = () => hub.windows.size

/** Sends a command to every open window and waits for the first to answer (or for none, after a while). */
export function send(cmd: ViewCommand): Promise<{ windows: number; result: ViewResult | null }> {
  const windows = hub.windows.size
  if (!windows) return Promise.resolve({ windows, result: null })
  const id = randomUUID()
  const data = `event: view\ndata: ${JSON.stringify({ id, ...cmd })}\n\n`
  for (const w of hub.windows) w.write(data)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      hub.waiting.delete(id)
      resolve({ windows, result: null })
    }, ANSWER_MS)
    hub.waiting.set(id, (result) => {
      clearTimeout(timer)
      hub.waiting.delete(id)
      resolve({ windows, result })
    })
  })
}

/** A window's report: its answer to a command (with the command's id), or just where it is now. */
export function report(id: string | undefined, result: ViewResult) {
  if (result.state) hub.state = result.state
  if (id) hub.waiting.get(id)?.(result)
}

export const lastState = () => hub.state
