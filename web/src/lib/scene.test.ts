import { describe, expect, it } from 'vitest'

import { escapeHtml, holdOn } from './scene'

describe('holdOn with a pause button', () => {
  const pauseButton = () =>
    Object.assign(new EventTarget(), {
      dataset: { pause: 'Pause the animation', play: 'Play the animation' },
      attributes: {} as Record<string, string>,
      setAttribute(name: string, value: string) {
        this.attributes[name] = value
      },
    })

  it('should hold while paused and let go once played again', () => {
    const button = pauseButton()
    const held = holdOn(new EventTarget() as Element, button)

    button.dispatchEvent(new Event('click'))
    const whilePaused = held()
    button.dispatchEvent(new Event('click'))

    expect(whilePaused).toBe(true)
    expect(held()).toBe(false)
  })

  it('should stay paused after the pointer enters and leaves the window', () => {
    const win = new EventTarget() as Element
    const button = pauseButton()
    const held = holdOn(win, button)

    button.dispatchEvent(new Event('click'))
    win.dispatchEvent(new Event('pointerenter'))
    win.dispatchEvent(new Event('pointerleave'))

    expect(held()).toBe(true)
  })

  it('should name the action the button takes next', () => {
    const button = pauseButton()
    holdOn(new EventTarget() as Element, button)

    button.dispatchEvent(new Event('click'))

    expect(button.attributes['aria-label']).toBe('Play the animation')
    expect(button.attributes['data-paused']).toBe('true')
  })
})

describe('escapeHtml', () => {
  it('should escape the characters that open markup', () => {
    expect(escapeHtml('<a> & b')).toBe('&lt;a> &amp; b')
  })
})
