import { reducedMotion } from '../../../lib/scene'

/*
 * The list reads the button through `holdOn`, which stops its rows. This stops
 * the glyphs with them, and drops the button where nothing moves by itself.
 */
const view = document.querySelector<HTMLElement>('#agents .view')
const pause = view?.querySelector<HTMLButtonElement>('.pz')

if (pause && reducedMotion()) pause.hidden = true
pause?.addEventListener('click', () =>
  view?.classList.toggle('still', pause.dataset.paused === 'true'),
)
