import { spawn } from 'node:child_process'
import { join } from 'node:path'

// Register before sending the launch spec, so even a wedged launch can't hide a live child.
const homes = new Map<Promise<void>, string>()
let notify: (() => void) | undefined

export function trackWorkHome(home: string, exited: Promise<void>): void {
  homes.set(exited, home)
  notify?.()
  void exited.then(() => {
    homes.delete(exited)
    notify?.()
  })
}

/** A private pipe gives the bundled supervisor a heartbeat independent of HTTP and of Work being enabled. */
export function startMainHeartbeat(resources: string, logs: string): () => void {
  const child = spawn(join(resources, 'runtime', 'python', 'bin', 'python3.14'), [
    '-I', '-B', join(resources, 'work-runtime', 'supervisor.py'), '--watch-main', String(process.pid), logs
  ], { detached: true, stdio: ['pipe', 'ignore', 'ignore'], env: { PATH: '/usr/bin:/bin' } })
  const beat = () => {
    if (!child.stdin.destroyed && !child.stdin.writableEnded && !child.stdin.writableNeedDrain) {
      child.stdin.write(`${JSON.stringify([...homes.values()])}\n`)
    }
  }
  const timer = setInterval(beat, 3_000).unref()
  const stop = () => {
    clearInterval(timer)
    notify = undefined
    child.stdin.end()
  }
  child.stdin.on('error', stop)
  child.once('error', stop)
  child.once('close', () => {
    if (notify === beat) {console.warn('[Matrix] main_watchdog_exited')}
    stop()
  })
  notify = beat
  beat()

  return stop
}
