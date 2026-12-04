# Work provider sign-in

Desktop 0.20.59 embeds Work 0.1.26. The 0.20.60 release source pins Work 0.1.27. Both Work versions ask the owner preload to open native sign-in for Antigravity, ChatGPT, and Claude. Their Desktop preload lacked the matching handler. Work's web clipboard API is also denied by the embedded view policy.

The Desktop preload now forwards a provider sign-in request during Chromium user activation. Main checks the live owner frame, sidecar incarnation, and account generation before allowing the provider's supported authorization page to open in the system browser. Antigravity supports its code-paste authorization page and its loopback callback flow. The separate Antigravity copy method writes the same validated link without granting web clipboard access. The flow ID, cancellation, code submission, credential storage, and verification belong to the Work provider driver.

Open browser works with the existing runtime pin after Desktop picks up this change. Copy needs a Work runtime whose settings use the optional `copyAntigravitySignIn` bridge. Keep the existing archive version immutable and stage the new Work archive under a new version before updating the Desktop pin.
