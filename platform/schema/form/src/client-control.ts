import { useEffect, useState } from 'react'

/**
 * Server markup stays free of antd `style=` attributes. Select, Slider, and
 * ColorPicker paint those attributes, so the first render is a native control
 * and the antd control replaces it after mount.
 */
export function useClientControl(): boolean {
  const [live, setLive] = useState(false)
  useEffect(() => {
    setLive(true)
  }, [])
  return live
}
