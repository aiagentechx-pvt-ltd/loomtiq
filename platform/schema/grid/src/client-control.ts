import { useEffect, useState } from 'react'

/** First paint matches server markup. antd Select adds style="opacity:0", so it mounts after hydration. */
export function useClientControl(): boolean {
  const [live, setLive] = useState(false)
  useEffect(() => {
    setLive(true)
  }, [])
  return live
}
