import { describe, expect, it } from 'vitest'

import { runtimeConfiguration } from '../src/configuration'

const launchOrigin = 'https://web.atum.test'
const launch = {
  mode: 'launch', issuer: 'https://mas.atum.test/', baseUrl: 'https://matrix.atum.test', clientId: 'matrix-public-client',
  redirectUri: `${launchOrigin}/callback`, domain: { clientId: 'domain-public-client', apiBaseUrl: 'https://api.atum.test' },
}

describe('browser two-grant runtime configuration', () => {
  it('accepts only a launch configuration bound to this HTTPS callback and distinct public clients', () => {
    expect(runtimeConfiguration(launch, launchOrigin)).toMatchObject({ launch: true,
      matrix: { redirectUri: `${launchOrigin}/callback`, clientId: 'matrix-public-client', baseUrl: 'https://matrix.atum.test' },
      domain: { redirectUri: `${launchOrigin}/callback`, clientId: 'domain-public-client', apiBaseUrl: 'https://api.atum.test' },
    })
  })

  it.each([
    ['non-HTTPS current origin', { ...launch }, 'http://web.atum.test'],
    ['redirect with another path', { ...launch, redirectUri: `${launchOrigin}/other` }, launchOrigin],
    ['redirect with a query', { ...launch, redirectUri: `${launchOrigin}/callback?next=elsewhere` }, launchOrigin],
    ['missing domain grant', { ...launch, domain: undefined }, launchOrigin],
    ['shared Matrix/domain client id', { ...launch, domain: { ...launch.domain, clientId: launch.clientId } }, launchOrigin],
    ['non-HTTPS domain API', { ...launch, domain: { ...launch.domain, apiBaseUrl: 'http://api.atum.test' } }, launchOrigin],
    ['non-HTTPS Matrix base URL', { ...launch, baseUrl: 'http://matrix.atum.test' }, launchOrigin],
  ])('rejects launch %s', (_name, value, origin) => {
    expect(() => runtimeConfiguration(value, origin)).toThrow('configuration_required')
  })

  it('keeps the localhost proof mode independent and permits an omitted or local optional domain grant', () => {
    const origin = 'http://localhost:4317'
    const proof = { issuer: 'https://mas.localhost/', baseUrl: 'http://localhost:8008', clientId: 'matrix-proof-client', redirectUri: `${origin}/callback` }
    expect(runtimeConfiguration(proof, origin)).toMatchObject({ launch: false, matrix: proof, domain: undefined })
    expect(runtimeConfiguration({ ...proof, mode: 'proof', domain: { clientId: 'domain-proof-client', apiBaseUrl: 'http://localhost:3000' } }, origin)).toMatchObject({
      launch: false, domain: { clientId: 'domain-proof-client', apiBaseUrl: 'http://localhost:3000' },
    })
  })
})

describe('optional agent Screen route (/v1/display)', () => {
  const origin = 'http://localhost:4317'
  const proof = { issuer: 'https://mas.localhost/', baseUrl: 'http://localhost:8008', clientId: 'matrix-proof-client', redirectUri: `${origin}/callback`,
    domain: { clientId: 'domain-proof-client', apiBaseUrl: 'http://localhost:3000' } }

  it('stays absent unless configured', () => {
    expect(runtimeConfiguration(launch, launchOrigin)).not.toHaveProperty('displayUrl')
    expect(runtimeConfiguration(proof, origin)).not.toHaveProperty('displayUrl')
  })

  it('accepts a wss display URL in launch, and normalizes a device hub root like desktop', () => {
    expect(runtimeConfiguration({ ...launch, displayUrl: 'wss://devices.atum.test/v1/display' }, launchOrigin).displayUrl).toBe('wss://devices.atum.test/v1/display')
    expect(runtimeConfiguration({ ...launch, deviceHubUrl: 'wss://devices.atum.test/v1' }, launchOrigin).displayUrl).toBe('wss://devices.atum.test/v1/display')
    expect(runtimeConfiguration({ ...launch, deviceHubUrl: 'wss://devices.atum.test/v1/', displayUrl: 'wss://devices.atum.test/v1/display' }, launchOrigin).displayUrl)
      .toBe('wss://devices.atum.test/v1/display')
  })

  it('allows a loopback ws hub with a port only in proof mode', () => {
    expect(runtimeConfiguration({ ...proof, deviceHubUrl: 'ws://127.0.0.1:8787/v1' }, origin).displayUrl).toBe('ws://127.0.0.1:8787/v1/display')
    expect(runtimeConfiguration({ ...proof, displayUrl: 'ws://localhost:8787/v1/display' }, origin).displayUrl).toBe('ws://localhost:8787/v1/display')
  })

  it.each([
    ['launch ws loopback', { ...launch, displayUrl: 'ws://127.0.0.1:8787/v1/display' }, launchOrigin],
    ['proof ws remote host', { ...proof, displayUrl: 'ws://devices.atum.test/v1/display' }, origin],
    ['proof ws loopback without port', { ...proof, displayUrl: 'ws://localhost/v1/display' }, origin],
    ['https scheme', { ...launch, displayUrl: 'https://devices.atum.test/v1/display' }, launchOrigin],
    ['other path', { ...launch, displayUrl: 'wss://devices.atum.test/v1/other' }, launchOrigin],
    ['hub with display path', { ...launch, deviceHubUrl: 'wss://devices.atum.test/v1/display' }, launchOrigin],
    ['query', { ...launch, displayUrl: 'wss://devices.atum.test/v1/display?x=1' }, launchOrigin],
    ['credentials', { ...launch, displayUrl: 'wss://noreply@devices.atum.test/v1/display' }, launchOrigin],
    ['not a string', { ...launch, displayUrl: 42 }, launchOrigin],
    ['disagreeing hub and display', { ...launch, deviceHubUrl: 'wss://a.atum.test/v1', displayUrl: 'wss://b.atum.test/v1/display' }, launchOrigin],
    ['no account grant', { ...proof, domain: undefined, displayUrl: 'wss://devices.atum.test/v1/display' }, origin],
  ])('rejects %s', (_name, value, at) => {
    expect(() => runtimeConfiguration(value, at)).toThrow('configuration_required')
  })
})
