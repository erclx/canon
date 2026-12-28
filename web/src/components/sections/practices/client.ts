import { reducedMotion } from '../../../lib/scene'

/* One stop in the tab order. The arrows, Home, and End move and pick at once. */
const tabs = [
  ...document.querySelectorAll<HTMLButtonElement>('#practices [role="tab"]'),
]
const panels = [
  ...document.querySelectorAll<HTMLElement>('#practices [role="tabpanel"]'),
]

function pick(index: number, focus = false) {
  const tab = tabs[index]
  if (!tab) return
  tabs.forEach((other, at) => {
    other.setAttribute('aria-selected', String(at === index))
    other.tabIndex = at === index ? 0 : -1
  })
  panels.forEach((panel, at) => {
    panel.inert = at !== index
    panel.classList.toggle('enter', at === index)
  })
  if (focus) tab.focus({ preventScroll: true })
  // On a phone the row scrolls, so the picked tab is brought to its middle.
  const row = tab.parentElement
  row?.scrollTo({
    left:
      tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2,
    behavior: reducedMotion() ? 'auto' : 'smooth',
  })
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => pick(index))
  tab.addEventListener('keydown', (event) => {
    const last = tabs.length - 1
    const to = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    pick(to, true)
  })
})
