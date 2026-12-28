import { useEffect, useState } from 'react'

import type { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import type { IconComponent } from '@/lib/phosphor-icon'

type AppSurfaceIconLoader = typeof appSurfaceIcon
let loadedResolver: AppSurfaceIconLoader | null = null
let pendingLoad: Promise<AppSurfaceIconLoader> | null = null

function loadAppSurfaceIcon(): Promise<AppSurfaceIconLoader> {
  if (loadedResolver) {
    return Promise.resolve(loadedResolver)
  }

  if (!pendingLoad) {
    pendingLoad = import('@/lib/atum-app-surface-icons').then(module => {
      loadedResolver = module.appSurfaceIcon

      return module.appSurfaceIcon
    })
  }

  return pendingLoad
}

/** Lazy icon for data-declared app routes so `phosphor-icons.json` stays out of eager chat startup. */
export function LazyAppSurfaceIcon({ icon }: { icon: string }) {
  const [Icon, setIcon] = useState<IconComponent | null>(() => (loadedResolver ? loadedResolver(icon) : null))

  useEffect(() => {
    if (loadedResolver) {
      setIcon(() => loadedResolver!(icon))

      return
    }

    let live = true

    void loadAppSurfaceIcon().then(resolve => {
      if (live) {
        setIcon(() => resolve(icon))
      }
    })

    return () => {
      live = false
    }
  }, [icon])

  return Icon ? <Icon aria-hidden /> : null
}
