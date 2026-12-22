import { useEffect } from 'react'

// Calls load() now, then every `ms` while the tab is visible, so a page stays up to date.
//   reloadOnReturn: also load when the person comes back to the tab (default true)
//   paused:         skip the timed loads for now (e.g. while a form is open)
//   key:            load again whenever this changes
export function useAutoRefresh(load, ms, { reloadOnReturn = true, paused = false, key } = {}) {
  useEffect(() => {
    load()
    const visible = () => document.visibilityState === 'visible'
    const timer = setInterval(() => { if (visible() && !paused) load() }, ms)
    const onVisible = () => { if (visible()) load() }
    if (reloadOnReturn) document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      if (reloadOnReturn) document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load, ms, reloadOnReturn, paused, key])
}
