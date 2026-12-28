/** The part of a button `holdOn` reads, so a test can hand it a plain target. */
interface PauseButton extends EventTarget {
  dataset: DOMStringMap
  setAttribute(name: string, value: string): void
}

/**
 * Holds while a pointer or focus is on `node` or `pause` is pressed. The button
 * sits outside the window, and swaps its label between `data-pause` and `data-play`.
 */
export function holdOn(
  node: Element | null,
  pause?: PauseButton | null,
): () => boolean {
  let paused = false
  pause?.addEventListener('click', () => {
    paused = !paused
    pause.setAttribute('data-paused', String(paused))
    pause.setAttribute(
      'aria-label',
      (paused ? pause.dataset.play : pause.dataset.pause) ?? '',
    )
  })
  if (!node) return () => paused
  let pointer = false
  let focus = false
  node.addEventListener('pointerenter', () => (pointer = true))
  node.addEventListener('pointerleave', () => (pointer = false))
  node.addEventListener('focusin', () => (focus = true))
  node.addEventListener('focusout', (event) => {
    const next = (event as FocusEvent).relatedTarget
    focus = next instanceof Node && node.contains(next)
  })
  return () => paused || pointer || focus
}

export const reducedMotion = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches

export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
