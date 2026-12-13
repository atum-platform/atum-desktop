/**
 * MatrixRTC Phase 1 `D3`: the human call experience. Off by default: without a
 * `CallExperienceProvider` source every export below renders nothing.
 */
export { CallExperienceProvider, useCallExperience } from './context'
export { callCopy, formatCallCopy, formatCallDuration, useCallCopy } from './copy'
export type { CallCopy, CallCopyKey, CallSettingsPane } from './copy'
export { CallHeaderControls } from './header-controls'
export { CallExperienceHost } from './host'
export { CallJoinBanner } from './join-banner'
export { CALL_CONNECT_TIMEOUT_MS, CALL_STATE_SURFACES, callNoticeContent, callTimelineContent } from './model'
export type {
  ActiveCallView,
  CallDeviceKind,
  CallExperienceSnapshot,
  CallExperienceSource,
  CallNotice,
  CallRing,
  CallRoomView,
  CallTimelineEntry
} from './model'
export { CallTimelineCard } from './timeline-card'
