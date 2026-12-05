/**
 * The steps of the window zoom (upstream issue 1335). The factor is one of
 * ZOOM_STEPS, from 50 % to 200 %. Zoom In and Zoom Out go to the next step.
 * Reset Zoom goes back to 100 %.
 */

/** The zoom factors, from the smallest to the largest. */
export const ZOOM_STEPS: readonly number[] = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]
export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 2
export const DEFAULT_ZOOM = 1

// Two factors closer than this are the same step.
const EPSILON = 1e-6

/** A sane factor from any value. A value that is not a finite number gives the default. */
export function clampZoom(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_ZOOM
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

/** The first step that is larger than the factor, or the largest step. */
export function nextZoomIn(factor: unknown): number {
  const current = clampZoom(factor)
  return ZOOM_STEPS.find((step) => step > current + EPSILON) ?? MAX_ZOOM
}

/** The last step that is smaller than the factor, or the smallest step. */
export function nextZoomOut(factor: unknown): number {
  const current = clampZoom(factor)
  return [...ZOOM_STEPS].reverse().find((step) => step < current - EPSILON) ?? MIN_ZOOM
}
