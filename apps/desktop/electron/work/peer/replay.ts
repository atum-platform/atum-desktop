import { z } from 'zod'

import { readJson, writeFileDurably } from '../session/files'

/** Far above one owner's Macs within a 95-second window. A full ledger refuses instead of forgetting an ID. */
const MAX_REPLAY_ENTRIES = 1024
/** The longest an accepted assertion can stay valid: its 95 s cap plus both clock skews. */
const REPLAY_WINDOW_MS = 110_000

const state = z.strictObject({
  version: z.literal(1),
  used: z.record(z.string().min(1).max(256), z.number().int().positive())
})

/**
 * One-use admission for assertion IDs, kept on disk so restarting the app does not make a spent assertion good again.
 * An ID counts as used only once it is stored, so a ledger that cannot be written admits nothing.
 */
export class PeerReplayLedger {
  private used?: Map<string, number>
  private fencedUntil = 0

  constructor(private readonly file?: string) {}

  private load(now: number): Map<string, number> {
    if (this.used) {return this.used}

    this.used = new Map()

    if (!this.file) {return this.used}

    try {
      const value = readJson(this.file)

      if (value !== undefined) {this.used = new Map(Object.entries(state.parse(value).used))}
    } catch {
      // What was used is unknown: wait until nothing issued before now can still be accepted.
      this.fencedUntil = now + REPLAY_WINDOW_MS
    }

    return this.used
  }

  claim(id: string, until: number, now: number): boolean {
    const used = this.load(now)

    if (now < this.fencedUntil) {return false}

    for (const [entry, expires] of used) {
      if (expires < now) {used.delete(entry)}
    }

    if (used.has(id) || used.size >= MAX_REPLAY_ENTRIES) {return false}
    used.set(id, until)

    if (!this.file) {return true}

    try {
      writeFileDurably(this.file, JSON.stringify({ version: 1, used: Object.fromEntries(used) }))

      return true
    } catch {
      return false
    }
  }
}
