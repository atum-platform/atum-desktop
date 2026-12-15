# `atum.company-workspace/1.12`: create-with-bot identity

Status: frozen additive create contract. Base:
`atum.company-workspace/1.11` at `6ee6f2e54551d0a49c0431953ca2b9c7b6aa50a8b16c4f861d4d6250c1825f88`. Select it with
`Atum-Company-Wire: 1.12` on `POST /api/matrix/v1/companies` only.

## Request

Extends `create.request` with an optional `bot` object:

- `displayName` (optional, 1–40 chars, personal assistant name rule)
- `handle` (optional, `@*_bot` handle placed in a single pending company hold)
- `avatarMxc` (optional, `mxc://` URI on the workspace's homeserver; HTTPS URLs rejected)

## Transaction Ordering & Non-Fatal Handle Collision

Inside one transaction: workspace → canonical bot profile row → membership → `#general` channel.
The `#general` welcome body therefore names the chosen bot immediately.

If `bot.handle` is unavailable or reserved, workspace creation still commits with the handle
unset and reports `bot.handle = null`, `bot.handleStatus = "unavailable"`.

## Compatibility

Frozen `1` and `1.1` callers omit `bot` and receive unchanged responses; their `#general`
welcome body uses the computed default bot name (`{company} Assistant` / `Trợ lý {company}`,
falling back to `Assistant` / `Trợ lý`) with no banned words. No non-create route selects `1.12`.
