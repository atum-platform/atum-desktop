import { afterEach, expect, it } from 'vitest'

import {
  APP_PANEL_MAX_WIDTH,
  APP_PANEL_MIN_WIDTH,
  appPanelCramped,
  fitAppPanelWidth,
  readAppPanelWidth,
  saveAppPanelWidth
} from './panel-width'

afterEach(() => window.localStorage.clear())

it('remembers a width per catalog app, bounded by the 360 px floor and the ceiling', () => {
  expect(readAppPanelWidth('app-a')).toBeNull()
  saveAppPanelWidth('app-a', 512.4)
  saveAppPanelWidth('app-b', 200)
  saveAppPanelWidth('app-c', 99_999)
  expect(readAppPanelWidth('app-a')).toBe(512)
  expect(readAppPanelWidth('app-b')).toBe(APP_PANEL_MIN_WIDTH)
  expect(readAppPanelWidth('app-c')).toBe(APP_PANEL_MAX_WIDTH)
})

it('survives unreadable storage and keeps the record small', () => {
  window.localStorage.setItem('atum.app-panel.width.v1', '{not json')
  expect(readAppPanelWidth('app-a')).toBeNull()

  for (let index = 0; index < 80; index += 1) {
    saveAppPanelWidth(`app-${index}`, 400)
  }

  expect(readAppPanelWidth('app-0')).toBeNull()
  expect(readAppPanelWidth('app-79')).toBe(400)
  expect(Object.keys(JSON.parse(window.localStorage.getItem('atum.app-panel.width.v1')!))).toHaveLength(64)
})

it('turns the panel into a drawer only when the split cannot hold a readable chat beside 360 px', () => {
  expect(appPanelCramped(800)).toBe(false)
  expect(appPanelCramped(799)).toBe(true)
})

it('narrows a wide remembered width so the chat keeps 440 px while both fit (Sol R1 P2 #2)', () => {
  expect(fitAppPanelWidth(900, 1200)).toBe(760)
  expect(fitAppPanelWidth(500, 1200)).toBe(500)
  // Never below the panel's own floor, even when the split is tight.
  expect(fitAppPanelWidth(900, 700)).toBe(APP_PANEL_MIN_WIDTH)
})
