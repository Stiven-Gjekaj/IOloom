import { clampZoom, DEFAULT_ZOOM, nextZoomIn, nextZoomOut } from '../ui-zoom'

describe('clampZoom', () => {
  it('keeps the factor between 50 % and 200 %', () => {
    expect(clampZoom(0.1)).toBe(0.5)
    expect(clampZoom(5)).toBe(2)
    expect(clampZoom(1.25)).toBe(1.25)
  })

  it('gives 100 % for a value that is not a finite number', () => {
    expect(DEFAULT_ZOOM).toBe(1)
    expect(clampZoom(undefined)).toBe(1)
    expect(clampZoom('2')).toBe(1)
    expect(clampZoom(Number.NaN)).toBe(1)
    expect(clampZoom(Number.POSITIVE_INFINITY)).toBe(1)
  })
})

describe('the zoom steps', () => {
  it('goes to the next step and stops at the ends', () => {
    expect(nextZoomIn(1)).toBe(1.1)
    expect(nextZoomIn(1.75)).toBe(2)
    expect(nextZoomIn(2)).toBe(2)
    expect(nextZoomOut(1)).toBe(0.9)
    expect(nextZoomOut(0.67)).toBe(0.5)
    expect(nextZoomOut(0.5)).toBe(0.5)
  })

  it('goes to a step from a factor between two steps', () => {
    expect(nextZoomIn(1.3)).toBe(1.5)
    expect(nextZoomOut(1.3)).toBe(1.25)
  })

  it('starts from a sane factor when the value is bad', () => {
    expect(nextZoomIn(9)).toBe(2)
    expect(nextZoomOut(0)).toBe(0.5)
    expect(nextZoomIn(undefined)).toBe(1.1)
  })
})
