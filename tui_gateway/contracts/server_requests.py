"""Server→client requests: the backend asks the renderer a question (``server_requests.send``).

Every entry is one request method: the ``params`` the frame carries (``session_id`` is added by
the transport and declared on the shared base) and the ``result`` the client answers with. The
``request.cancel`` event that withdraws an open request lives here too.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field, model_validator

from tools.tour_presets import TourPreset

from .base import JsonValue, Params, Payload, Result, WireEnum
from .registry import event, server_request


class ServerRequestParams(Params):
    """Every request frame's params start with the session the question belongs to."""

    session_id: str


class ValueResult(Result):
    """The answer to any one-string prompt (sudo, secret, vault prompts, desktop bridges):
    ``''`` means skipped / declined."""

    value: str


# ── clarify ───────────────────────────────────────────────────────────────────────────────────


class ClarifyQuestion(Params):
    qid: str
    question: str
    choices: list[str] | None = None
    multi_select: bool = False


class ClarifyRequestParams(ServerRequestParams):
    """``answers`` rides only on a reconnect replay (locks the server already accepted; null = skipped)."""

    questions: list[ClarifyQuestion]
    answers: dict[str, str | None] | None = None
    # A plugin command's ``ctx.ask_choice``: the ``ask_owner`` its ``slash.exec`` carried, so the viewer
    # that ran it answers it on the command's waiter, not in the turn's clarify (absent: the turn's own).
    owner: str | None = None


class ClarifyResult(Result):
    """``{answers}`` for the whole set (early locks go through the ``clarify.lock`` RPC); a response
    without ``answers`` is cancel-all. ``outcome`` (optional): how the viewer's own panel ended, as
    main's classic CLI reports it (``timed_out`` keeps the answers locked before its deadline)."""

    answers: dict[str, str | None] | None = None
    outcome: Literal["submitted", "timed_out", "cancelled"] | None = None


server_request("clarify", params=ClarifyRequestParams, result=ClarifyResult,
               doc="The clarify tool: ask the user 1-5 questions.")



# ── setup_beat (first-run onboarding) ─────────────────────────────────────────────────────────


class SetupBeat(WireEnum):
    name = "name"
    theme = "theme"
    layout = "layout"
    connectors = "connectors"
    plugins = "plugins"
    tour = "tour"
    build = "build"


class SetupOption(Params):
    id: str
    label: str


class SetupNameCard(Params):
    suggested: str | None = None  # the OS account's name: shown on the card, never sent to the model


class SetupThemeCard(Params):
    picker: str


class SetupOptionsCard(Params):
    options: list[SetupOption]


class SetupConnectorsCard(Params):
    suggested: list[str]


class SetupPluginsCard(Params):
    plugins: list[str]


class SetupBeatRequestParams(ServerRequestParams):
    """``card`` is the beat's data (``agent/onboarding_flow.py::BEATS``): name, theme, connectors and
    plugins have their own shape; layout, tour and build carry ``options``. ``tool_call_id`` is the
    setup_beat call the card belongs to: only that transcript row draws it."""

    beat: SetupBeat
    question: str | None = None
    tool_call_id: str | None = None
    card: SetupNameCard | SetupThemeCard | SetupOptionsCard | SetupConnectorsCard | SetupPluginsCard


class SetupNameAnswer(Result):
    name: str


class SetupThemeAnswer(Result):
    accent: str | None = None
    mode: str | None = None


class SetupLayoutAnswer(Result):
    layout: str


class SetupConnectorsAnswer(Result):
    connected: list[str]
    newly_connected: list[str] = Field(default_factory=list)


class SetupPluginsAnswer(Result):
    installed: list[str]
    label: str | None = None  # what the card showed, for the transcript; never recorded


class SetupTourAnswer(Result):
    tour: str
    label: str | None = None


class SetupBuildAnswer(Result):
    build: str
    label: str | None = None


class SetupBeatResult(Result):
    """``answer`` holds the shown beat's picks; ids must be one of the card's options (the backend
    rejects any other answer). ``said`` is composer text typed while the name card waited: the name.
    ``wrote_instead``: the user sent a message instead of answering; the backend ends the turn and the
    client sends that message as the next one. A response with none of these, or none within 300 s,
    closes the card unanswered."""

    answer: (SetupNameAnswer | SetupThemeAnswer | SetupLayoutAnswer | SetupConnectorsAnswer | SetupPluginsAnswer
             | SetupTourAnswer | SetupBuildAnswer | None) = None
    said: str | None = None
    wrote_instead: bool = False


server_request("setup_beat", params=SetupBeatRequestParams, result=SetupBeatResult,
               doc="The onboarding chat's card for one beat; blocks setup_beat until answered (300 s).")


# ── approval ──────────────────────────────────────────────────────────────────────────────────


class ApprovalChoice(WireEnum):
    once = "once"
    session = "session"
    always = "always"
    deny = "deny"


class ApprovalKind(WireEnum):
    command = "command"
    access = "access"
    network = "network"


class ApprovalAccessLevel(WireEnum):
    read = "read"
    read_write = "read_write"


class ApprovalRequestParams(ServerRequestParams):
    """``tui_gateway/server.py::_approval_request_payload`` — the command is redacted server-side.

    ``kind`` selects the card; absent means ``command``. A sandbox asks for a folder with
    ``access`` (``path``, and ``access`` read or read_write) and for a site with ``network``
    (``host``, and an optional display ``label``). ``risk`` is one short line shown under the
    folder or site. On those two kinds ``once`` allows until the sandbox is switched off and
    ``always`` saves the rule; a ``deny`` answer may carry the user's ``reason``.

    An ``access`` request without a ``path`` and a ``network`` request without a ``host`` are
    refused: the desktop answers with an error and shows no card. A card that outlives its turn
    stays on screen only while its sender lists it in ``approval.pending``: the desktop removes
    a card that list does not name."""

    request_id: str
    command: str = ""
    description: str = ""
    choices: list[ApprovalChoice] = Field(default_factory=list)
    allow_permanent: bool | None = None
    allow_session: bool | None = None
    smart_denied: bool | None = None
    tool_name: str | None = None
    session_id_hint: str | None = Field(default=None, alias="gateway_session_id")
    kind: ApprovalKind | None = None
    path: str | None = None
    access: ApprovalAccessLevel | None = None
    host: str | None = None
    label: str | None = None
    risk: str | None = None
    # The approval queue entry carries tool-specific context the card may render; the closed set
    # of keys is owned by approval/gate.py, so it stays open here.
    model_config = Params.model_config | {"extra": "allow"}

    @model_validator(mode="after")
    def _names_its_folder_or_site(self) -> ApprovalRequestParams:
        if self.kind == ApprovalKind.access and not (self.path or "").strip():
            raise ValueError("an access request needs a path")
        if self.kind == ApprovalKind.network and not (self.host or "").strip():
            raise ValueError("a network request needs a host")
        return self


class ApprovalResult(Result):
    """``reason``: why the user denied an ``access`` or ``network`` card; command approvals ignore it."""

    choice: ApprovalChoice
    all: bool | None = None
    reason: str | None = None


server_request("approval", params=ApprovalRequestParams, result=ApprovalResult,
               doc="A dangerous command, or a sandbox's folder or site request, awaits the user's decision.")


# ── one-string prompts ────────────────────────────────────────────────────────────────────────


class EmptyRequestParams(ServerRequestParams):
    pass


class SudoRequestParams(ServerRequestParams):
    """Original command, redacted server-side before any password-injection rewrite."""

    command: str = ""


server_request("sudo", params=SudoRequestParams, result=ValueResult,
               doc="Masked sudo password for the terminal tool.")


class SecretRequestParams(ServerRequestParams):
    env_var: str
    prompt: str
    metadata: dict[str, JsonValue] | None = None


server_request("secret", params=SecretRequestParams, result=ValueResult,
               doc="Masked value for a named env var (skills / setup flows).")


class VaultUnlockRequestParams(ServerRequestParams):
    backend: str
    display_name: str


server_request("vault.unlock_prompt", params=VaultUnlockRequestParams, result=ValueResult,
               doc="Master password to unlock an external password manager for this session.")


class VaultSaveLoginRequestParams(ServerRequestParams):
    origin: str
    site: str


server_request("vault.save_login", params=VaultSaveLoginRequestParams, result=ValueResult,
               doc="Save a login for a site the agent is about to fill; the answer is JSON {identifier, password}.")


class VaultCodeRequestParams(ServerRequestParams):
    site: str | None = None
    hint: str | None = None


server_request("vault.code", params=VaultCodeRequestParams, result=ValueResult,
               doc="A one-time / 2FA code the user reads from their device.")


# ── desktop GUI bridges ───────────────────────────────────────────────────────────────────────


class ReadRangeRequestParams(ServerRequestParams):
    start: int | None = None
    count: int | None = None


server_request("terminal.read", params=ReadRangeRequestParams, result=ValueResult,
               doc="Read the visible in-app terminal buffer (JSON text answer).")
server_request("preview.read", params=ReadRangeRequestParams, result=ValueResult,
               doc="Read the in-app browser preview's text (JSON text answer).")
server_request("window.read", params=EmptyRequestParams, result=ValueResult,
               doc="Enumerate the native window below the app (JSON text answer).")


class PreviewVaultOperation(Params):
    """Internal vault transport, never arguments exposed to the model."""

    operation: Literal["open", "evaluate", "close"]
    target: str | None = None
    expression: str | None = None


class PreviewActRequestParams(ServerRequestParams):
    """``tools/drive_preview_tool.py`` and ``tools/annotate_preview_tool.py`` field sets."""

    action: str
    ref: str | None = None
    selector: str | None = None
    text: str | None = None
    key: str | None = None
    submit: bool | None = None
    full: bool | None = None
    to: str | None = None
    amount: int | None = None
    max: int | None = None
    allow_shortcut: bool | None = None
    vault: PreviewVaultOperation | None = None


server_request("preview.act", params=PreviewActRequestParams, result=ValueResult,
               doc="Click / type / scroll / annotate inside the in-app browser preview.")


class TourStep(Params):
    selector: str | None = None
    title: str | None = None
    text: str | None = None
    side: str | None = None
    model_config = Params.model_config | {"extra": "allow"}


class TourRequestParams(ServerRequestParams):
    """``tools/tour_tool.py`` field set."""

    action: str
    surface: str | None = None
    selector: str | None = None
    title: str | None = None
    text: str | None = None
    side: str | None = None
    steps: list[TourStep] | None = None
    step_index: int | None = None
    preset: TourPreset | None = None


server_request("tour", params=TourRequestParams, result=ValueResult,
               doc="Drive a guided tour highlight in the desktop renderer.")


class ThemeMode(WireEnum):
    light = "light"
    dark = "dark"
    system = "system"


class ThemePicker(WireEnum):
    accent = "accent"
    layout = "layout"


class ThemeApplyRequestParams(ServerRequestParams):
    """``tools/set_theme_tool.py`` values; accent is a swatch id, ``theme`` or ``#rrggbb``."""

    accent: str | None = None
    mode: ThemeMode | None = None
    layout: str | None = None


class ThemePickRequestParams(ServerRequestParams):
    picker: ThemePicker


class ThemeValues(Params):
    """What the renderer applied. ``accent`` is a swatch id, ``custom:#rrggbb``, or null for the theme's own."""

    accent: str | None = None
    mode: ThemeMode | None = None
    layout: str | None = None


class ThemePickResult(Result):
    """``picked`` once the user chose (already applied); ``cancelled`` when the card was dismissed. A response
    with neither is a cancel."""

    picked: ThemeValues | None = None
    said: str | None = None
    cancelled: bool | None = None


server_request("theme.apply", params=ThemeApplyRequestParams, result=ValueResult,
               doc="Apply set_theme values in the window showing the session (JSON text answer).")
server_request("theme.pick", params=ThemePickRequestParams, result=ThemePickResult,
               doc="Show an accent or layout picker card in the chat and wait for the pick.")


# ── Atum host adapters ───────────────────────────────────────────────────────
# Runtime authority stamps ``turn_id`` (and expiry where applicable). Model
# tool arguments can select only the closed operation fields below.


class AtumTurnRequestParams(ServerRequestParams):
    turn_id: str


class AtumAppsListRequestParams(AtumTurnRequestParams):
    pass


class AtumAppsOpenRequestParams(AtumTurnRequestParams):
    app_id: str


server_request("atum.apps.list", params=AtumAppsListRequestParams, result=ValueResult,
               doc="Read the account-authorized Atum app catalog (JSON text answer).")
server_request("atum.apps.open", params=AtumAppsOpenRequestParams, result=ValueResult,
               doc="Open one account-authorized Atum app (JSON text answer).")


class AtumStoreRequestParams(AtumTurnRequestParams):
    operation: str
    query: str = ""
    limit: int = 10
    kind: str | None = None
    itemId: str | None = None


server_request("atum.store", params=AtumStoreRequestParams, result=ValueResult,
               doc="Read-only Store discovery and item inspection (JSON text answer).")


class AtumAgentsRequestParams(AtumTurnRequestParams):
    operation: str
    target: str | None = None
    expectedDefinitionRevision: int | None = None
    expectedIdentityRevision: int | None = None
    displayName: str | None = None
    soul: str | None = None
    avatar: dict[str, str] | None = None


server_request("atum.agents", params=AtumAgentsRequestParams, result=ValueResult,
               doc="Identity-bound Atum agent profile management (JSON text answer).")


class AtumAgentTasksRequestParams(AtumTurnRequestParams):
    operation: str
    target: str | None = None
    taskId: str | None = None
    prompt: str | None = None
    text: str | None = None
    timeoutMinutes: int | None = None


server_request("atum.agent_tasks", params=AtumAgentTasksRequestParams, result=ValueResult,
               doc="Persistent agent task hand-offs and control (JSON text answer).")


class AtumRoutinesRequestParams(AtumTurnRequestParams):
    profile: str
    operation: str
    routineId: str | None = None
    expectedRevision: int | None = None
    title: str | None = None
    instruction: str | None = None
    schedule: dict[str, JsonValue] | None = None
    timezone: str | None = None
    enabled: bool | None = None
    notifications: bool | None = None


server_request("atum.routines", params=AtumRoutinesRequestParams, result=ValueResult,
               doc="The managed account's routine projection (JSON text answer).")


class AtumChatsRequestParams(AtumTurnRequestParams):
    op: str
    unreadOnly: bool | None = None
    sinceMs: int | None = None
    limit: int | None = None
    id: str | None = None
    before: str | None = None
    query: str | None = None


server_request("atum.chats", params=AtumChatsRequestParams, result=ValueResult,
               doc="Bounded read-only Atum chat access (JSON text answer).")


class AtumMacRequestParams(AtumTurnRequestParams):
    op: str
    days: int | None = None
    limit: int | None = None
    id: str | None = None
    browser: str | None = None
    mode: str | None = None
    precision: str | None = None


server_request("atum.mac", params=AtumMacRequestParams, result=ValueResult,
               doc="Read one consented source on the owner's live Mac (JSON text answer).")


class AtumWorkspaceFetchRequestParams(AtumTurnRequestParams):
    path: str
    destination: str | None = None


server_request("atum.workspace.fetch", params=AtumWorkspaceFetchRequestParams, result=ValueResult,
               doc="Fetch one validated workspace-relative file through the owning host.")


class AtumAdvisorySearchRequestParams(AtumTurnRequestParams):
    query: str = ""
    reference: str | None = None
    limit: int = 3


server_request("atum.advisory.search", params=AtumAdvisorySearchRequestParams, result=ValueResult,
               doc="One bounded read of the active advisor's admitted discussion history.")


class AtumAwarenessRetrieveRequestParams(AtumTurnRequestParams):
    request: dict[str, JsonValue]


server_request("atum.awareness.retrieve", params=AtumAwarenessRetrieveRequestParams, result=ValueResult,
               doc="Retrieve one authority-bound, cited awareness result for the active run.")


class AtumDeviceRequestParams(AtumTurnRequestParams):
    tool: str
    device: str | None = None
    args: dict[str, JsonValue] = Field(default_factory=dict)
    tool_call_id: str = ""
    needs: list[str] | None = None
    expires_at: int


server_request("atum.device", params=AtumDeviceRequestParams, result=ValueResult,
               doc="Route one admitted tool call to the controller's device host.")


class WordDocumentRequestParams(AtumTurnRequestParams):
    action: str
    revision: str = ""
    find: str = ""
    replacement: str = ""
    expires_at: float


server_request("word.document", params=WordDocumentRequestParams, result=ValueResult,
               doc="Read or replace text in the live turn's paired Word document.")


class CronDeliveryRequestParams(ServerRequestParams):
    platform: str
    room_id: str
    text: str
    job_id: str
    execution_id: str


server_request("cron.delivery.request", params=CronDeliveryRequestParams, result=ValueResult,
               doc="Ask the connected host app to post one cron occurrence.")


class HeartbeatHostRequestParams(ServerRequestParams):
    job_id: str


server_request("heartbeat.gate.request", params=HeartbeatHostRequestParams, result=ValueResult,
               doc="Ask the connected owner app whether one local check-in occurrence is due.")
server_request("heartbeat.off.request", params=HeartbeatHostRequestParams, result=ValueResult,
               doc="Ask the connected owner app to turn check-ins off for the account.")


class PluginRequestParams(ServerRequestParams):
    """``ctx.request_client`` (``hermes_cli/plugin_rpc.py``): a plugin's Python half asking its own
    desktop half. ``plugin`` is the sender's plugin id (the host routes on it, a plugin can only ask
    its own half); ``payload`` is the plugin's own JSON."""

    plugin: str
    name: str
    payload: JsonValue = None


class PluginRequestResult(Result):
    """``ok`` with the handler's ``value``, or ``ok: false`` with ``error`` (no handler registered,
    or the handler threw)."""

    ok: bool
    value: JsonValue = None
    error: str | None = None


server_request("plugin.request", params=PluginRequestParams, result=PluginRequestResult,
               doc="A plugin's Python half asks the desktop half of the same plugin (ctx.onRequest).")


# ── the user's computer (device bridge) ───────────────────────────────────────────────────────
# Sent ONLY to the connection that declared ``client.capabilities {device}``. Electron's main process
# is the authority: it checks the setting and the grant on every exec. Errors: 4403 refused (setting
# Off, missing/expired grant), 4404 another device (this window declines), 4500 could not run.


class DeviceRequestParams(ServerRequestParams):
    #: The ``UserDeviceDescriptor.device_id`` the backend means; any other install declines (4404).
    device_id: str
    #: The profile whose session this is (the agent the app judges the setting for). Absent from a
    #: backend that cannot attribute it: the app then applies that machine's strictest setting.
    profile: Annotated[str, Field(min_length=1, max_length=200)] | None = None


class DeviceAuthorizeRequestParams(DeviceRequestParams):
    """Ask before one tool call acts on the user's computer. ``mode: always`` answers at once with a
    ``session`` grant; ``mode: ask`` shows a consent card (Allow once / Allow for this chat / Deny)."""

    #: The model tool ("terminal", "write_file", "computer_use").
    tool: Annotated[str, Field(max_length=64)]
    #: One line naming the action ("Run a command", "Edit C:\\Users\\tek\\notes.txt").
    summary: Annotated[str, Field(max_length=500)]
    #: The full command / path / input the card shows in a scroll box, never truncated.
    detail: Annotated[str, Field(max_length=1_000_000)] | None = None
    tool_call_id: Annotated[str, Field(max_length=200)] | None = None


class DeviceAuthorizeResult(Result):
    """``grant`` to carry on each ``device.exec`` of this tool call, or ``denied``. A ``session`` grant
    covers later calls in the same chat until it expires, the app restarts or the setting changes."""

    grant: Annotated[str, Field(max_length=200)] | None = None
    scope: Literal["once", "session"] | None = None
    expires_in_s: int | None = None
    denied: bool | None = None
    reason: Annotated[str, Field(max_length=500)] | None = None


class DeviceExecRequestParams(DeviceRequestParams):
    """Run one shell script on the user's computer with the device's POSIX shell (``bash -c``; ``-l``
    when ``login``), stdin from ``stdin``, combined stdout+stderr captured."""

    exec_id: Annotated[str, Field(min_length=1, max_length=64)]
    grant: Annotated[str, Field(max_length=200)]
    command: str
    login: bool = False
    timeout_s: Annotated[int, Field(ge=1, le=86_400)] = 180
    stdin: str | None = None
    cwd: Annotated[str, Field(max_length=4096)] | None = None


class DeviceExecResult(Result):
    #: Combined stdout+stderr (UTF-8, lossy); the TAIL is kept past the app's cap and ``truncated`` set.
    output: str
    exit_code: int
    truncated: bool = False


class DeviceCancelRequestParams(DeviceRequestParams):
    exec_id: Annotated[str, Field(min_length=1, max_length=64)]


class DeviceCancelResult(Result):
    cancelled: bool


class DeviceReleaseRequestParams(DeviceRequestParams):
    grant: Annotated[str, Field(max_length=200)]


class DeviceReleaseResult(Result):
    released: bool = True


server_request("device.authorize", params=DeviceAuthorizeRequestParams, result=DeviceAuthorizeResult,
               doc="Ask (or, with Always allow, grant at once) before a tool call acts on the user's computer.")
server_request("device.exec", params=DeviceExecRequestParams, result=DeviceExecResult,
               doc="Run one shell script on the user's computer under a grant device.authorize minted.")
server_request("device.cancel", params=DeviceCancelRequestParams, result=DeviceCancelResult,
               doc="Kill a running device.exec (its whole process tree).")
server_request("device.release", params=DeviceReleaseRequestParams, result=DeviceReleaseResult,
               doc="Drop a once-grant when its tool call ends.")
# ── withdrawal ────────────────────────────────────────────────────────────────────────────────


class RequestCancelReason(WireEnum):
    timeout = "timeout"
    interrupted = "interrupted"
    shutdown = "shutdown"
    resolved = "resolved"
    session_closed = "session_closed"


class RequestCancelPayload(Payload):
    id: str
    method: str
    reason: str  # a RequestCancelReason value; callers in approval/gate may pass their own wording


event("request.cancel", RequestCancelPayload,
      doc="The backend withdrew an open server→client request; clear the matching card only.")
