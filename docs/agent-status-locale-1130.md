# Agent working text and account language

The Working renderer already uses the reader’s current language for a typed
`tool_activity` event. Both the timeline and the agent desk use the same copy.
The regression sends the same event with a Vietnamese fallback body to two
readers and checks that they see “Running a task…” and “Đang chạy tác vụ…”.
An event without a recognized descriptor still uses its supplied body.

The roster read now also reports the language confirmed by Matrix sync, using
the language-source distinction from the localized status draft. A saved
account choice is explicit. A supported system language is reported once sync
has confirmed the account has no choice. Startup and a later choice use the
same roster read. Reports sent by concurrent roster callers are ordered, and
an acknowledgement for an older choice cannot settle a newer choice.
The server’s acknowledgement remains scoped to the current sign-in. A missing
acknowledgement leaves a later roster read able to retry.

The desktop working-line, display-preference, SDK conversation, account and
domain tests cover the renderer, confirmed account data and roster request.
