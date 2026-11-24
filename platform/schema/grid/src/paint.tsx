import { useLayoutEffect, useRef, type HTMLAttributes, type TdHTMLAttributes, type ThHTMLAttributes } from 'react'

/**
 * Geometry is applied with the CSSOM after mount. Server markup
 * must not contain style attributes.
 */
export interface Geometry {
  width?: number
  height?: number
  left?: number
  paddingTop?: number
  paddingBottom?: number
}

const CSS: Record<keyof Geometry, 'width' | 'height' | 'left' | 'paddingTop' | 'paddingBottom'> = {
  width: 'width',
  height: 'height',
  left: 'left',
  paddingTop: 'paddingTop',
  paddingBottom: 'paddingBottom',
}

function applyGeometry(node: HTMLElement, geometry: Geometry) {
  for (const key of Object.keys(geometry) as (keyof Geometry)[]) {
    const value = geometry[key]
    node.style[CSS[key]] = value === undefined ? '' : `${value}px`
  }
}

function geometrySignature(geometry: Geometry): string {
  return (Object.keys(geometry) as (keyof Geometry)[]).map((key) => `${key}:${geometry[key] ?? ''}`).join('|')
}

function useGeometry<T extends HTMLElement>(geometry: Geometry) {
  const ref = useRef<T>(null)
  const boxRef = useRef(geometry)
  boxRef.current = geometry
  const signature = geometrySignature(geometry)
  useLayoutEffect(() => {
    if (ref.current) applyGeometry(ref.current, boxRef.current)
  }, [signature])
  return ref
}

export function PaintTh({ geometry, children, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { geometry: Geometry }) {
  const ref = useGeometry<HTMLTableCellElement>(geometry)
  return (
    <th ref={ref} {...rest}>
      {children}
    </th>
  )
}

export function PaintTd({ geometry, children, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { geometry: Geometry }) {
  const ref = useGeometry<HTMLTableCellElement>(geometry)
  return (
    <td ref={ref} {...rest}>
      {children}
    </td>
  )
}

export function PaintUl({
  geometry,
  children,
  ...rest
}: HTMLAttributes<HTMLUListElement> & { geometry: Geometry }) {
  const ref = useGeometry<HTMLUListElement>(geometry)
  return (
    <ul ref={ref} {...rest}>
      {children}
    </ul>
  )
}

export function PaintBar({ percent, className }: { percent: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (ref.current) ref.current.style.width = `${Math.round(percent)}%`
  }, [percent])
  return <span ref={ref} className={className} />
}
