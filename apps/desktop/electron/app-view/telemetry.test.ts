import { describe, expect, it } from 'vitest'

import {
  appViewTelemetryLogLine,
  type AppViewTelemetryRecord,
  guestWorkingSetKb,
  sanitizeAppViewTelemetry
} from './telemetry'

describe('app view privacy-safe telemetry', () => {
  it('formats closed-code main.log lines for all rungs and events', () => {
    expect(
      appViewTelemetryLogLine({
        rung: 'cold_create',
        event: 'open_complete',
        outcome: 'ready',
        manifestMs: 12.4,
        launchMs: 38.6,
        loadToPaintMs: 145.2,
        totalMs: 210,
        guestRssKb: 98_304
      })
    ).toBe(
      '[Matrix] app view event=open_complete rung=cold_create outcome=ready manifest_ms=12 launch_ms=39 load_to_paint_ms=145 total_ms=210 guest_rss_kb=98304'
    )

    expect(
      appViewTelemetryLogLine({
        rung: 'reuse_navigate',
        event: 'open_failed',
        outcome: 'not_linked',
        manifestMs: 4,
        totalMs: 22
      })
    ).toBe('[Matrix] app view event=open_failed rung=reuse_navigate outcome=not_linked manifest_ms=4 total_ms=22')

    expect(
      appViewTelemetryLogLine({
        rung: 'reload_in_place',
        event: 'crash',
        outcome: 'crashed',
        idleMs: 4_500,
        guestRssKb: 51_200
      })
    ).toBe('[Matrix] app view event=crash rung=reload_in_place outcome=crashed idle_ms=4500 guest_rss_kb=51200')

    expect(
      appViewTelemetryLogLine({
        rung: 'reuse_navigate',
        event: 'teardown',
        outcome: 'policy_mismatch',
        idleMs: 0
      })
    ).toBe('[Matrix] app view event=teardown rung=reuse_navigate outcome=policy_mismatch idle_ms=0')
  })

  it('never leaks URLs, paths, query params, tokens, slugs, or IDs in serialized output', () => {
    const poisoned = {
      rung: 'https://demo.example/launch?code=secret_token_123' as unknown as AppViewTelemetryRecord['rung'],
      event: '/api/v1/rooms/!room:example' as unknown as AppViewTelemetryRecord['event'],
      outcome: 'user_id=@alice:example view=view-999 app=alpha' as unknown as AppViewTelemetryRecord['outcome'],
      manifestMs: -50,
      launchMs: Number.NaN,
      loadToPaintMs: Number.POSITIVE_INFINITY,
      totalMs: 42,
      idleMs: 1_234,
      guestRssKb: 64_000,
      url: 'https://alpha.example/private?token=abc#atum_start_param=cta_42',
      path: '/private/document',
      query: 'code=one_time_secret',
      accountKey: 'a'.repeat(64),
      userId: '@owner:example',
      roomId: '!secret:example',
      sessionId: 'sess-12345',
      viewId: 'view-deadbeef',
      app: 'demo',
      routeId: 'billing',
      note: 'free text with sensitive info'
    } as unknown as AppViewTelemetryRecord

    const sanitized = sanitizeAppViewTelemetry(poisoned)
    const serializedJson = JSON.stringify(sanitized)
    const serializedLog = appViewTelemetryLogLine(poisoned)

    expect(sanitized).toEqual({
      rung: 'cold_create',
      event: 'teardown',
      outcome: 'load_failed',
      totalMs: 42,
      idleMs: 1_234,
      guestRssKb: 64_000
    })

    for (const output of [serializedJson, serializedLog]) {
      for (const forbidden of [
        'http',
        'https',
        'demo.example',
        'alpha.example',
        '/private',
        '/api/',
        'code=',
        'token=',
        'secret_token_123',
        'one_time_secret',
        'atum_start_param',
        'cta_42',
        'a'.repeat(16),
        '@alice',
        '@owner',
        '!room',
        '!secret',
        'sess-12345',
        'view-deadbeef',
        'view-999',
        'alpha',
        'demo',
        'billing',
        'free text'
      ]) {
        expect(output).not.toContain(forbidden)
      }
    }
  })

  it('reads guest working set KiB safely from Electron app metrics', () => {
    const metrics = [
      { pid: 1001, memory: { workingSetSize: 40_000.4 } },
      { pid: 2002, memory: { workingSetSize: 128_512.7 } },
      { pid: 3003, memory: { workingSetSize: -1 } }
    ]

    expect(guestWorkingSetKb(metrics, 2002)).toBe(128_513)
    expect(guestWorkingSetKb(metrics, 1001)).toBe(40_000)
    expect(guestWorkingSetKb(metrics, 3003)).toBeUndefined()
    expect(guestWorkingSetKb(metrics, 9999)).toBeUndefined()
    expect(guestWorkingSetKb(metrics, 0)).toBeUndefined()
    expect(guestWorkingSetKb(undefined, 2002)).toBeUndefined()
  })
})
