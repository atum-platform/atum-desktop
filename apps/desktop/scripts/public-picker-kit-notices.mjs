import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const [source, destination] = process.argv.slice(2)
if (!source || !destination) {
  throw new Error('Usage: node public-picker-kit-notices.mjs <verified artifact notice file> <public notice file>')
}

const bytes = readFileSync(source)
const digest = createHash('sha256').update(bytes).digest('hex')
if (digest !== 'a648eef21e214eff285a7d3c177d88b01476b5beb6458cae538b6d6f54f23553') {
  throw new Error('Unexpected upstream Work picker kit notices')
}

const notices = JSON.parse(bytes)
const clsx = notices.entries.filter(entry => entry.name === 'clsx')
const copyrightContact = /^(Copyright \(c\) Luke Edwards) <[^<>\r\n]+>( \(lukeed\.com\))$/mu
if (clsx.length !== 1 || !copyrightContact.test(clsx[0].noticeText)) {
  throw new Error('Unexpected clsx copyright notice')
}

// Retain the author attribution, published website, and complete MIT terms.
clsx[0].noticeText = clsx[0].noticeText.replace(copyrightContact, '$1$2')
writeFileSync(destination, JSON.stringify(notices, null, 2) + '\n')
