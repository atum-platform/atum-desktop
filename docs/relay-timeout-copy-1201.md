# Relay fallback copy: a slow Mac is not an off Mac (2026-12-01)

The owner saw a fallback line telling them their Mac was off while both Macs were on. The cloud agent's Work
call had timed out. The agent side now reports the `subscription_fallback` reason `timeout` (not `offline`) when
the Mac was on but did not answer in time. This change gives that reason its own words on the desktop.

## Reason mapping (`workRelayFallbackReason`, `apps/desktop/src/app/work/relay-view.ts`)

| Code | Before | After |
|---|---|---|
| `mac_off`, `mac_offline`, `offline` | `mac_off` | `mac_off` |
| `timeout` | `mac_off` | `mac_slow` (new) |
| `unreachable` | `mac_off` | `other` |
| anything unknown | `other` | `other` |

Decision on `unreachable`: it reaches the relay as an ambiguous receipt reason (a transport or tunnel failure),
not a presence fact, so the Mac may well be on. It reads as the neutral `other` ("{plan} couldn’t answer"),
never "off". `mac_off` is kept only for a Mac known to be offline or asleep.

## Copy

Relay copy (`relay-copy.ts`, mirrored exactly in `mobile-copy.ts` `relay.fallbackWhy`). Relay copy has English
and Vietnamese only; the phone's ja / zh-CN / zh-TW relay lines repeat the English, as desktop shows them.

- en: "your Mac didn’t answer in time"
- vi: "máy Mac của bạn chưa trả lời kịp"

The Matrix "Answered with a fallback" line and the model picker chip's fallback tip already mapped `timeout`
to `slow` ("{plan} didn’t answer in time" in all five locales); unknown reasons are dropped by the notice
parser and never render. `planUnavailable.mac_offline` stays: it is driven only by the platform's relay
presence `offline`, a known-off Mac.

## Verification

From `apps/desktop`: vitest on relay-view, relay-chrome, model-picker, subscription-fallback-line,
mobile-copy, no-meta-notice-copy and brand-copy (223 passed); `npm run typecheck`; eslint on changed files.

Follow-up: the phone app consumes `mobile-copy.ts` through the atum-app mobile export; the next export
regeneration picks up the new `relay.fallbackWhy.mac_slow` key.
