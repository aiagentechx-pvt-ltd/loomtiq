import { useEffect, useState } from 'react'

/** Server markup stays free of antd `style=` attributes. Select paints one, so it mounts after the first paint. */
export function useClientControl(): boolean {
  const [live, setLive] = useState(false)
  useEffect(() => {
    setLive(true)
  }, [])
  return live
}
