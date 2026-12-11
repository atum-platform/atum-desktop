# Desktop 0.20.75 release candidate

Desktop includes the updater fix from #344. Work 0.1.41 was built from the same Work source revision as 0.1.40. The new version allows the installed Desktop 0.20.73 updater to accept a freshly signed runtime.

The Mac mini built the pinned archive and verified its SHA-256 after copying it to the release inputs. The packaged browser smoke initially timed out waiting for the sidebar. It passed on the same archive using the internal temporary directory, including pairing, startup phases, thread rendering and settings. The cause of the first timeout remains unconfirmed.

Stable promotion requires a signed candidate and a healthy in-app restart from 0.20.73 with Work running.
