import { expect, test } from 'vitest'

import { appendAtumStartParam, stripAtumStartParam } from './protocol'

const launch = `https://panel.acme-demo.example/atum/launch?code=${'l'.repeat(43)}`

test('a start_param rides only as the fragment of a clean https launch URL, query intact', () => {
  expect(appendAtumStartParam(launch, 'rep_9k2m')).toBe(`${launch}#atum_start_param=rep_9k2m`)
  expect(appendAtumStartParam(`${launch}&x=1`, 'A-z_09')).toBe(`${launch}&x=1#atum_start_param=A-z_09`)
})

test('a malformed start_param or launch URL is refused, never repaired', () => {
  for (const startParam of ['', 'has space', 'a#b', 'a&b', 'x'.repeat(65), 'é', undefined, null, 7]) {
    expect(appendAtumStartParam(launch, startParam)).toBeNull()
  }

  for (const url of [
    `${launch}#already`,
    `${launch}#`,
    'http://panel.acme-demo.example/atum/launch?code=x',
    'https://user:pass@127.0.0.1/atum/launch',
    'not a url'
  ]) {
    expect(appendAtumStartParam(url, 'ok')).toBeNull()
  }
})

test('stripAtumStartParam removes the reserved fragment parameter while keeping unrelated fragments', () => {
  expect(stripAtumStartParam('https://external.example/page#atum_start_param=rep_9k2m')).toBe(
    'https://external.example/page'
  )
  expect(stripAtumStartParam('https://external.example/page#foo=1&atum_start_param=rep_9k2m&bar=2')).toBe(
    'https://external.example/page#foo=1&bar=2'
  )
  expect(stripAtumStartParam('https://external.example/page#%61tum_start_param=rep_9k2m')).toBe(
    'https://external.example/page'
  )
  expect(stripAtumStartParam('https://external.example/page#ATUM_START_PARAM=rep_9k2m')).toBe(
    'https://external.example/page'
  )
  expect(stripAtumStartParam('https://external.example/page#section-2')).toBe(
    'https://external.example/page#section-2'
  )
  expect(stripAtumStartParam('https://external.example/page?q=1')).toBe('https://external.example/page?q=1')
})
