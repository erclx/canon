const root = document.documentElement
const toggle = document.querySelector<HTMLButtonElement>('.theme-toggle')

function label() {
  if (!toggle) return
  const dark = root.getAttribute('data-theme') === 'dark'
  toggle.setAttribute(
    'aria-label',
    (dark ? toggle.dataset.toLight : toggle.dataset.toDark) ?? '',
  )
}

toggle?.addEventListener('click', () => {
  const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'
  root.setAttribute('data-theme', next)
  try {
    localStorage.setItem('canon-theme', next)
  } catch {
    // A browser refusing storage still gets the theme for this page view.
  }
  label()
})
label()

/* The menu. Escape, a press outside, tabbing out, or a pick closes it, and Escape returns focus to its button. */
const menu = document.querySelector<HTMLElement>('.site-nav .menu')
const button = menu?.querySelector<HTMLButtonElement>('.menu-btn')
const panel = menu?.querySelector<HTMLElement>('.menu-panel')
if (menu && button && panel) {
  const isOpen = () => button.getAttribute('aria-expanded') === 'true'
  const set = (open: boolean) =>
    button.setAttribute('aria-expanded', String(open))
  const outside = (target: EventTarget | null) =>
    target instanceof Node && !menu.contains(target)

  button.addEventListener('click', () => set(!isOpen()))
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return
    set(false)
    button.focus()
  })
  document.addEventListener('click', (event) => {
    if (isOpen() && outside(event.target)) set(false)
  })
  menu.addEventListener('focusout', (event) => {
    if (isOpen() && outside(event.relatedTarget)) set(false)
  })
  panel.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('a')) set(false)
  })
  matchMedia('(max-width: 900px)').addEventListener('change', () => set(false))
}

/*
 * Marks the section being read: the last one whose heading has come up past
 * 60% of the screen, or the last of all at the page's end.
 */
const links = [
  ...document.querySelectorAll<HTMLAnchorElement>('.site-nav [data-section]'),
]
const parts = [
  ...new Set(links.map((link) => link.dataset.section ?? '')),
].flatMap((id) => {
  const node = document.getElementById(id)
  const heading = node?.querySelector('h2')
  return heading ? [{ id, heading }] : []
})
/** How long the page stands still before a scroll counts as the reader's own. */
const SETTLED = 200
let held: string | null = null
let travelling: ReturnType<typeof setTimeout> | undefined

function reading(): string | undefined {
  if (held) return held
  const atEnd =
    window.scrollY > 0 &&
    window.innerHeight + window.scrollY >= root.scrollHeight - 2
  if (atEnd) return parts.at(-1)?.id
  return parts.findLast(
    ({ heading }) =>
      heading.getBoundingClientRect().top < window.innerHeight * 0.6,
  )?.id
}

function mark() {
  const now = reading()
  links.forEach((link) => {
    if (link.dataset.section === now) link.setAttribute('aria-current', 'true')
    else link.removeAttribute('aria-current')
  })
}

/*
 * A pressed link keeps its mark while the page travels to it. Once the page
 * has stood still, the next scroll lets go, the scrollbar's too, which sends
 * no wheel, touch, or key of its own.
 */
function travel() {
  clearTimeout(travelling)
  travelling = setTimeout(() => (travelling = undefined), SETTLED)
}
const release = () => (held = null)

let due = false
window.addEventListener(
  'scroll',
  () => {
    if (travelling === undefined) release()
    else travel()
    if (due) return
    due = true
    requestAnimationFrame(() => {
      mark()
      due = false
    })
  },
  { passive: true },
)
;['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach((name) =>
  window.addEventListener(name, release, { passive: true, capture: true }),
)
document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((link) =>
  link.addEventListener('click', () => {
    const id = link.hash.slice(1)
    held = parts.some((part) => part.id === id) ? id : null
    travel()
    mark()
  }),
)
window.addEventListener('popstate', () => {
  if (window.location.hash.slice(1) === held) return
  release()
  mark()
})
window.addEventListener('resize', mark)
mark()
