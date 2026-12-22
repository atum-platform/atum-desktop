Synthetic public fixtures for `atum.panel-context/1`. Every ID is invented.

Copied byte for byte from the platform pack `spec/bot-api/v1.7/fixtures/` (pack digest
`37771e45935ff4c6004b6627c4a53b67ff41414634eadbd38bb7ff8f174039b1`):

- `guest.context.json`: what an app page posts. `matrix.event.json`: the `m.room.message` content
  this app sends for it, before encryption. Both describe one report open beside a report bot's chat.
- `matrix.route-only.json` (`route-only.matrix.json` there): the same key with no page script.
- `reject-*.json`: one fault each, dropped whole. `reject-label-long-run.json` is `reject-label-token.json`
  there: this repository ignores that file name.

`reject/` holds this repository's own extra faults; `kind` names the reader (`guest` or `matrix`).

The pack was still in review when these were copied. If its published bytes differ, copy them again.
