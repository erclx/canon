// Astro bundles this file as a module, and the empty export tells TypeScript so.
export {}

type State = 'rest' | 'done' | 'failed'

/** How long a press shows its result, which a second press starts again. */
const HOLD = 1600

const said = document.getElementById('copy-status')

/** Copies through a selected field, for a browser or an address that refuses the clipboard. */
function copyBySelection(text: string): boolean {
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;opacity:0'
  const back = document.activeElement
  document.body.append(field)
  field.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    // A browser without the command leaves the text for the reader to select.
  }
  field.remove()
  if (back instanceof HTMLElement)
    // The press already moved focus here, so its return draws no ring.
    back.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  return ok
}

async function write(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyBySelection(text)
  }
}

document
  .querySelectorAll<HTMLButtonElement>('button[data-copy]')
  .forEach((button) => {
    let clock: ReturnType<typeof setTimeout> | undefined
    const show = (state: State) => {
      button.classList.toggle('done', state === 'done')
      button.classList.toggle('failed', state === 'failed')
      button
        .querySelectorAll<HTMLElement>('.label > [data-state]')
        .forEach((label) =>
          label.classList.toggle('on', label.dataset.state === state),
        )
    }
    button.addEventListener('click', async () => {
      const ok = await write(button.dataset.copy ?? '')
      show(ok ? 'done' : 'failed')
      if (said) {
        // Emptied first, so a repeat of the same words is read out again.
        said.textContent = ''
        requestAnimationFrame(() => {
          said.textContent =
            (ok ? button.dataset.status : button.dataset.failedStatus) ?? ''
        })
      }
      clearTimeout(clock)
      clock = setTimeout(() => {
        show('rest')
        if (said) said.textContent = ''
      }, HOLD)
    })
  })
