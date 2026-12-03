import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const [source, destination] = process.argv.slice(2)
if (!source || !destination) {
  throw new Error('Usage: node brand-picker-kit.mjs <verified upstream picker-kit.js> <Desktop picker-kit.js>')
}

const bytes = readFileSync(source)
if (createHash('sha256').update(bytes).digest('hex') !== 'acc65e1e354a68bb86ab34936073b7488ef1c2c166fd52a60ad5ecaf04c3e780') {
  throw new Error('Unexpected upstream Work picker kit bundle')
}

// Match exact user-facing literals in the verified bundle. The picker imports shared
// provider descriptors and contracts, so their labels survive the Work library build.
// Use the Work brand map's Device support replacement and its T3 Code → Atum rule.
// The Codex path is a form placeholder, not a real directory or runtime default.
const copy = [
  [
    "Device support needs npm, which is not on the T3 server's PATH. Install npm (it comes with Node.js from nodejs.org), restart T3 Code, then retry.",
    "Device support needs npm, which is not on the Atum server's PATH. Install npm (it comes with Node.js from nodejs.org), restart Atum, then retry."
  ],
  [
    'Leave blank to let T3 Code spawn the server when needed.',
    'Leave blank to let Atum spawn the server when needed.'
  ],
  ['~/.codex-t3/personal', 'Path to a separate Codex profile']
]

let code = bytes.toString('utf8')
for (const [from, to] of copy) {
  const literal = JSON.stringify(from)
  if (code.split(literal).length !== 2) {
    throw new Error(`Unexpected Work picker brand token count for: ${from}`)
  }
  code = code.replace(literal, () => JSON.stringify(to))
}

writeFileSync(destination, code)
