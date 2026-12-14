# Desktop fenced diagrams, 2026-12-14

The review reproduced lost fences on Windows line endings, quoted diagrams
and list items. Independent backtick and empty-block cleanup also consumed
adjacent delimiters in nested Markdown examples.

The preprocessor now scans lines once for the active marker, its length and
quote depth. It sends only prose through backtick cleanup, URL linking and
currency rewriting. Streamdown still parses the Markdown and supplies code
to the existing CodeCard. The renderer removes one synthetic final newline
and preserves the remaining whitespace for display and copy.

Bare URL-only blocks retain the existing preview and link behavior.
Dangling bare prose bullets are recovered before rendering, when closure
information is available. Explicitly tagged URL samples remain literal.

Focused Vitest coverage exercises the preprocessor, classification, rendered
DOM and Matrix host, including CRLF streams, nested and adjacent markers,
wide content and malformed previews followed by real code. The block cache
and Shiki budget suites cover streaming and large inputs. Layout assertions
check the rendered markup and scrolling classes. Installed-app acceptance
remains a release check.
