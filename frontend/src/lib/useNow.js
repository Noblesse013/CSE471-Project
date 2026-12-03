import { useEffect, useState } from 'react'

// The current time, refreshed every `intervalMs`, for things that change when a moment passes
// (for example "Mark completed" becoming available once the event's start time has passed).
export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
