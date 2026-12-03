# Disposable macOS foreground acceptance attempt

The scratch branch runs a single standard GitHub-hosted macOS job against product
revision `7188f6529cb7e040bf17d922b49a5626d4e59aa0`. The job checks its Aqua
session and input permissions, exercises the existing probe, then wraps the
exact Matrix renderer and main-process build in an offline app.asar. It uses
only reserved fixture endpoints. It records launch and link handling, window
stacking, and real Dock pointer input when the runner grants event and
accessibility permission. It records the absent notification source in the
signed-out package. The workflow and test harness stay on the scratch branch.
