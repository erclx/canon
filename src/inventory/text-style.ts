import type { SubjectReading } from '@/inventory/subjects'

/**
 * Reads how each element draws its own text, by the job the text does. It is
 * serialized to source and run in the page, so every helper sits in its body, and
 * it skips text no eye sees and text inside a drawing.
 */
export function readTextStyles(): SubjectReading[] {
  const describe = (element: Element): string => {
    const tag = element.tagName.toLowerCase()
    if (element.id) return `${tag}#${element.id}`
    const className = element.getAttribute('class')?.trim().split(/\s+/)[0]
    return className ? `${tag}.${className}` : tag
  }

  const FIELDS =
    'input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="image"], [type="hidden"], [type="submit"], [type="button"], [type="reset"]), select, textarea'
  const BUTTONS =
    'button, [role="button"], input:is([type="submit"], [type="button"], [type="reset"])'

  const carriesText = (element: Element): boolean =>
    element.matches(
      `${FIELDS}, input:is([type="submit"], [type="button"], [type="reset"])`,
    ) ||
    Array.from(element.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    )

  /** One pixel is how a page hides text from sight, on the element or on a wrapper cutting it. */
  const seen = (element: Element): boolean => {
    const { width, height } = element.getBoundingClientRect()
    if (width <= 1 || height <= 1) return false
    if (!element.checkVisibility({ visibilityProperty: true })) return false
    for (
      let parent = element.parentElement;
      parent && parent !== document.body;
      parent = parent.parentElement
    ) {
      const box = parent.getBoundingClientRect()
      const cuts = /hidden|clip/.test(getComputedStyle(parent).overflowX)
      if (cuts && box.width <= 1 && box.height <= 1) return false
    }
    return true
  }

  /** A filled or bordered link is drawn as a button, whatever its tag. */
  const drawnAsButton = (link: Element): boolean => {
    const { backgroundColor, borderTopStyle, borderTopWidth } =
      getComputedStyle(link)
    const filled =
      backgroundColor !== 'transparent' && !/[,/]\s*0\)$/.test(backgroundColor)
    return (
      filled || (borderTopStyle !== 'none' && parseFloat(borderTopWidth) > 0)
    )
  }

  /** Where a link sits, since a header inside an article heads that article alone. */
  const placeOf = (link: Element): string => {
    const region = link.closest(
      'header, footer, [role="banner"], [role="contentinfo"]',
    )
    if (!region || region.parentElement?.closest('main, article, section')) {
      return ''
    }
    return region.matches('header, [role="banner"]') ? 'header ' : 'footer '
  }

  const roleOf = (element: Element): string => {
    if (element.closest('code, kbd, samp, pre')) return 'code'
    const heading = element.closest('h1, h2, h3, h4, h5, h6')
    if (heading) return heading.tagName.toLowerCase()
    if (element.closest(BUTTONS)) return 'button'
    if (element.matches(FIELDS)) return 'field'
    const link = element.closest('a[href]')
    if (!link) return 'text'
    return drawnAsButton(link) ? 'button' : `${placeOf(link)}link`
  }

  /** An underline paints through inline children, whose own computed style never names it. */
  const underlined = (element: Element): boolean => {
    for (
      let current: Element | null = element;
      current;
      current = current.parentElement
    ) {
      const style = getComputedStyle(current)
      if (style.textDecorationLine.includes('underline')) return true
      const apart =
        style.display.startsWith('inline-') ||
        style.float !== 'none' ||
        /absolute|fixed/.test(style.position)
      if (apart) return false
    }
    return false
  }

  return Array.from(document.body.querySelectorAll('*'))
    .concat(document.body)
    .filter(
      (element) =>
        element instanceof HTMLElement &&
        !element.matches('script, style, noscript, template') &&
        carriesText(element) &&
        seen(element),
    )
    .map((element) => {
      const { fontSize, fontWeight } = getComputedStyle(element)
      const size = Math.round(parseFloat(fontSize) * 1000) / 1000
      const role = roleOf(element)
      const line = underlined(element) ? ' underline' : ''
      const look = `${size}px ${fontWeight}${line}`
      return {
        selector: describe(element),
        treatment: `${role} ${look}`,
        style: { role, size, look },
      }
    })
}
