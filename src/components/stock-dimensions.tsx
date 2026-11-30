import { useFrame } from '@react-three/fiber'
import { useMemo, type RefObject } from 'react'
import { Vector3 } from 'three'
import { text } from '../i18n/zh-TW'
import type { WholeStockPreview } from '../domain/machined-stock'

export function endDimensions({ profile: { range }, cuts, rightUncutFrom }: WholeStockPreview) {
  return [
    ...(cuts.low === undefined ? [] : [{ end: 'left', from: range.low, to: cuts.low } as const]),
    { end: 'right', from: rightUncutFrom, to: range.high } as const,
  ]
}
type Dimensions = ReturnType<typeof endDimensions>
type Overlay = RefObject<SVGSVGElement | null>

export function StockDimensionLines({ dimensions, overlay }: { dimensions: Dimensions; overlay: Overlay }) {
  return <svg ref={overlay} className="stock-dimensions" aria-label={text.cuts}>
    {dimensions.map(({ end, from, to }) => <g key={end} data-end={end}>
      <path /><text textAnchor="middle" dominantBaseline="central">{text.endLengthCm(to - from)}</text>
    </g>)}
  </svg>
}

// Project the two physical endpoints through the live orbit camera. Strokes and type
// stay in screen pixels so a short or end-on interval is still legible on a phone.
export function ProjectStockDimensions({ dimensions, overlay, center, radius, hintTop }: {
  dimensions: Dimensions; overlay: Overlay; center: number; radius: number; hintTop?: number
}) {
  const point = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size: { width, height } }) => {
    const svg = overlay.current
    if (!svg) return
    camera.updateMatrixWorld()
    function project(y: number) {
      point.set(center - y, 0, 0).project(camera)
      return { x: (1 + point.x) * width / 2, y: (1 - point.y) * height / 2 }
    }
    const a = project(center), b = project(center + 1)
    const axis = Math.hypot(b.x - a.x, b.y - a.y)
    const nx = axis > 0.001 ? -(b.y - a.y) / axis : 0
    const ny = axis > 0.001 ? (b.x - a.x) / axis : 1
    const gap = radius * camera.projectionMatrix.elements[5] * height / 2 + 8
    dimensions.forEach(({ end, from, to }, index) => {
      const group = svg.children[index]
      if (!group) return
      const path = group.firstElementChild!
      const label = group.lastElementChild as SVGTextElement
      const side = end === 'left' ? 1 : -1
      const x = side * nx, y = side * ny
      const lo = project(from), hi = project(to)
      const ax = lo.x + x * gap, ay = lo.y + y * gap
      const bx = hi.x + x * gap, by = hi.y + y * gap
      const midX = (ax + bx) / 2, midY = (ay + by) / 2
      const pad = label.getComputedTextLength() / 2 + 3
      const labelX = Math.max(pad, Math.min(width - pad, midX + x * 15))
      const labelY = Math.max(10, Math.min((hintTop ?? height) - 10, midY + y * 15))
      const outside = Math.max(ax, bx) < 0 || Math.min(ax, bx) > width || Math.max(ay, by) < 0 || Math.min(ay, by) > height
      group.setAttribute('visibility', outside ? 'hidden' : 'visible')
      if (outside) return
      const dx = labelX - midX, dy = labelY - midY
      const leader = Math.max(0, 1 - 8 / (Math.hypot(dx, dy) || 1))
      path.setAttribute('d', [
        'M', ax - x * 4, ay - y * 4, 'l', x * 8, y * 8,
        'M', ax, ay, 'L', bx, by,
        'M', bx - x * 4, by - y * 4, 'l', x * 8, y * 8,
        'M', midX, midY, 'L', midX + dx * leader, midY + dy * leader,
      ].join(' '))
      label.setAttribute('x', String(labelX))
      label.setAttribute('y', String(labelY))
    })
  })
  return null
}
