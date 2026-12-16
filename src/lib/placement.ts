import type { Box, Editor, TLShapeId } from 'tldraw'
import { Box as TLBox } from 'tldraw'

function otherBounds(editor: Editor, ignore: TLShapeId[]): Box[] {
  return editor
    .getCurrentPageShapes()
    .filter((s) => !ignore.includes(s.id))
    .map((s) => editor.getShapePageBounds(s))
    .filter((b): b is Box => !!b)
}

/**
 * Find a free spot for a new shape of the given size, preferring the right of
 * `anchor`, then below it, then further out. Never overlaps existing shapes.
 */
export function findFreeSpot(
  editor: Editor,
  anchor: Box,
  size: { w: number; h: number },
  ignore: TLShapeId[] = [],
  gap = 56,
): { x: number; y: number } {
  const others = otherBounds(editor, ignore)

  const free = (x: number, y: number) => {
    const probe = new TLBox(x - 12, y - 12, size.w + 24, size.h + 24)
    return !others.some((b) => b.collides(probe))
  }

  const candidates: { x: number; y: number }[] = []
  for (let ring = 0; ring < 6; ring++) {
    const off = ring * (size.h + gap)
    candidates.push(
      { x: anchor.maxX + gap, y: anchor.y + off },
      { x: anchor.x + off * 0, y: anchor.maxY + gap + off },
      { x: anchor.maxX + gap + ring * (size.w + gap), y: anchor.maxY + gap },
    )
  }
  return candidates.find((c) => free(c.x, c.y)) ?? { x: anchor.maxX + gap, y: anchor.maxY + gap }
}

/**
 * Where to drop a new shape: the free spot nearest the middle of the visible canvas, keeping clear of the
 * floating top bar, bottom toolbar and style panel. If the visible area is full, the nearest free spot
 * beside the middle (the caller should then scroll it into view).
 */
export function placeInView(editor: Editor, size: { w: number; h: number }): { x: number; y: number } {
  const others = otherBounds(editor, [])
  const free = (x: number, y: number) => {
    const probe = new TLBox(x - 12, y - 12, size.w + 24, size.h + 24)
    return !others.some((b) => b.collides(probe))
  }

  const vp = editor.getViewportPageBounds()
  const z = editor.getZoomLevel()
  // Safe area in page coordinates (screen margins divided by zoom).
  const safe = new TLBox(vp.x + 24 / z, vp.y + 84 / z, vp.w - (24 + 150) / z, vp.h - (84 + 116) / z)
  const c = safe.center
  const cx = c.x - size.w / 2
  const cy = c.y - size.h / 2

  if (free(cx, cy) && safe.w >= size.w && safe.h >= size.h) return { x: cx, y: cy }

  const step = 36 / z
  const spots: { x: number; y: number; d: number }[] = []
  for (let x = safe.minX; x + size.w <= safe.maxX; x += step) {
    for (let y = safe.minY; y + size.h <= safe.maxY; y += step) {
      spots.push({ x, y, d: Math.hypot(x + size.w / 2 - c.x, y + size.h / 2 - c.y) })
    }
  }
  spots.sort((p, q) => p.d - q.d)
  const hit = spots.find((p) => free(p.x, p.y))
  if (hit) return { x: hit.x, y: hit.y }
  return findFreeSpot(editor, new TLBox(cx, cy, size.w, size.h), size)
}
