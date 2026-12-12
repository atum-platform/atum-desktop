# Form navigation in the consumer browser

For guest form submissions, Electron's original navigation preserves the HTTP
method, body and referrer. The consumer browser validates the destination
syntax and relies on its prepared session's per-request URL/DNS checks and
pinned egress proxy to enforce network policy on all requests and redirects.

Electron 44.10.1 previously changed a synthetic POST into a GET with an empty
body when the navigation handler cancelled it and called loadURL with just the
URL. The corrected fixture received one POST with the original fields and
referrer. This can explain a repeated sign-in or consent form. No customer
credentials, sessions or identity provider traffic are used in this proof.

The outer verification command also checks the main-process fixture receipt
for exactly one POST and its expected body.
