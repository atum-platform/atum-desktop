import { type ComponentProps, useCallback, useState } from 'react'

import { type AppPageTab, type AppPanelPages, closePageTab, openPageTab, reconcilePageTabs } from './page-tabs'
import { AppBotPanel } from './panel'

/**
 * Test-only: the panel under a bare tab strip, holding its page tabs as the workbench does (the same
 * `page-tabs` rules, one state update for the tabs and the selection). `workbench.test.tsx` covers the
 * real strip.
 */
export function AppPanelHost(props: Omit<ComponentProps<typeof AppBotPanel>, 'pages'>) {
  const [state, setState] = useState<{ tabs: readonly AppPageTab[]; active: string | null; homeSerial: number }>({
    tabs: [],
    active: null,
    homeSerial: 0
  })

  const open = useCallback<AppPanelPages['open']>(
    (route, purpose) => setState(current => ({ ...current, tabs: openPageTab(current.tabs, route, purpose), active: route.id })),
    []
  )

  const reconcile = useCallback<AppPanelPages['reconcile']>(
    offer =>
      setState(current => {
        const tabs = reconcilePageTabs(current.tabs, offer)

        return tabs === current.tabs
          ? current
          : { ...current, tabs, active: tabs.some(tab => tab.route.id === current.active) ? current.active : null }
      }),
    []
  )

  return (
    <div data-atum-workspace>
      <div role="tablist">
        <button
          aria-selected={state.active === null}
          data-test-root-tab
          onClick={() => setState(current => ({ ...current, active: null, homeSerial: current.homeSerial + 1 }))}
          role="tab"
          type="button"
        />
        {state.tabs.map(({ purpose, route }) => (
          <span key={route.id}>
            <button
              aria-selected={state.active === route.id}
              data-purpose={purpose}
              data-test-page-tab={route.id}
              onClick={() => setState(current => ({ ...current, active: route.id }))}
              role="tab"
              type="button"
            />
            <button
              data-test-close-tab={route.id}
              onClick={() =>
                setState(current => {
                  const { next, tabs } = closePageTab(current.tabs, route.id)

                  return { ...current, tabs, active: current.active === route.id ? next : current.active }
                })
              }
              type="button"
            />
          </span>
        ))}
      </div>
      <AppBotPanel {...props} pages={{ ...state, open, reconcile }} />
    </div>
  )
}

const find = (selector: string) => {
  const node = document.querySelector<HTMLElement>(selector)

  if (!node) {
    throw new Error(`nothing matches ${selector}`)
  }

  return node
}

export const rootTab = () => find('[data-test-root-tab]')
export const pageTab = (routeId: string) => find(`[data-test-page-tab="${routeId}"]`)
export const closeTab = (routeId: string) => find(`[data-test-close-tab="${routeId}"]`)
export const openTabs = () => [...document.querySelectorAll<HTMLElement>('[data-test-page-tab]')].map(tab => tab.dataset.testPageTab!)
export const selectedTab = () =>
  document.querySelector<HTMLElement>('[data-atum-workspace] [role="tab"][aria-selected="true"]')?.dataset.testPageTab ?? null
