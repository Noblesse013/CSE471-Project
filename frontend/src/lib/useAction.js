import { useState } from 'react'

// One save in an action form: `busy` while it runs, `error` if it fails, then onDone(message)
// with the message the work returned. Used with ActionPanel (components/ActionPanel.jsx).
export function useAction(onDone) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(work) {
    setBusy(true)
    setError('')
    try {
      const message = await work()
      await onDone(message)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}
