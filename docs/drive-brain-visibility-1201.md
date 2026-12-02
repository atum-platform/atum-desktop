# Brain folder visibility in Atum Drive

Atum Drive browse and recursive name search omit underscore-prefixed directories
below the root `Brain` folder, at any depth. The main process applies the rule
before paging a listing and before searching a subtree. Folder navigation uses
the same rule. Recents draw rows from those listings and search results.

Visible siblings, underscore-prefixed files, and folders outside the root
Brain tree retain their normal browsing and search behavior. The rule affects
discovery. Sync, direct authenticated file links, and Google Drive are outside
the change.

The targeted Drive, name-search and Drive IPC suites passed 146 tests, including
real temporary filesystem fixtures for nested Brain folders and same-prefix
entries outside the vault. Focused ESLint and the client boundary check passed.
