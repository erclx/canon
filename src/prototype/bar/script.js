/**
 * Runs the version bar of one prototype. The bar sits in a shadow root, so the
 * page's styles never reach it and a count of the page's styles never reads it.
 */
;(() => {
  const host = document.querySelector('prototype-bar')
  const shadow = host.shadowRoot
  const root = document.documentElement
  const find = (selector) => shadow.querySelector(selector)
  const bar = find('.bar')
  const { rows, folder } = JSON.parse(find('.data').textContent)

  const newest = rows[0].n
  let latest = newest
  let open = 0
  let view = null
  let scenarios = []
  let release = () => {}

  makeRoom()
  const versionRows = rows.map(versionItem)
  const days = listVersions()
  const setVersions = menu(find('.now'), find('.versions'), unfoldCurrent)
  const setScenarios = menu(find('.try'), find('.scenarios'))
  find('.prev').addEventListener('click', () => show(open + 1))
  find('.next').addEventListener('click', () => show(open - 1))
  find('.over').addEventListener('click', () =>
    open > 0 ? show(open) : restart(),
  )
  find('.back').addEventListener('click', () => {
    if (latest > newest) return restart()
    show(0)
    find('.now').focus()
  })
  new MutationObserver(paint).observe(root, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  show(0)

  document.addEventListener('DOMContentLoaded', listScenarios)
  window.addEventListener('load', runChosen)
  window.addEventListener('focus', lookForNewer)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) lookForNewer()
  })

  /** Adds to what the page asks for itself, so its own padding holds. */
  function makeRoom() {
    const height = `${bar.offsetHeight}px`
    const { paddingTop, scrollPaddingTop } = getComputedStyle(root)
    root.style.setProperty('--prototype-bar', height)
    root.style.paddingTop = `calc(${paddingTop} + ${height})`
    if (scrollPaddingTop === 'auto') root.style.scrollPaddingTop = height
  }

  function versionItem(row, index) {
    const lines = [
      ['b', `Version ${row.n}`],
      ['span', row.what],
    ]
    return item(lines, () => {
      show(index)
      setVersions(false)
      find('.now').focus()
    })
  }

  /** Splits by neighbors, so a line with a wrong date never leaves its place by number. */
  function listVersions() {
    const runs = []
    rows.forEach(({ date }, index) => {
      if (date !== rows[index - 1]?.date) runs.push({ date, items: [] })
      runs.at(-1).items.push(versionRows[index])
    })
    if (runs.length > 1) {
      const folds = runs.map((run, index) => day(run, `day-${index}`))
      find('.versions').append(...folds.map(({ group }) => group))
      return folds
    }
    versionRows.forEach((row, index) => {
      const date = document.createElement('small')
      date.textContent = rows[index].date + (index === 0 ? ', newest' : '')
      row.querySelector('span').after(date)
    })
    find('.versions').append(...versionRows)
    return []
  }

  function day({ date, items }, id) {
    const group = document.createElement('li')
    group.className = 'day'
    group.innerHTML = `<button type="button" class="fold" aria-controls="${id}"><b></b><span></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button><ul id="${id}"></ul>`
    const [button, list] = group.children
    button.querySelector('b').textContent = date
    button.querySelector('span').textContent =
      `${items.length} version${items.length === 1 ? '' : 's'}`
    list.append(...items)
    const unfold = (on) => {
      button.setAttribute('aria-expanded', String(on))
      list.hidden = !on
    }
    button.addEventListener('click', () => {
      unfold(list.hidden)
      // Opened at the foot or folded from its middle, a day would sit out of view.
      group.scrollIntoView({ block: 'nearest' })
    })
    lightUnderPointer(button)
    return { group, unfold }
  }

  function unfoldCurrent() {
    days.forEach(({ group, unfold }, index) =>
      unfold(index === 0 || group.contains(versionRows[open])),
    )
  }

  function item(lines, run) {
    const button = document.createElement('button')
    button.type = 'button'
    for (const [tag, text] of lines) {
      const line = document.createElement(tag)
      line.textContent = text
      button.append(line)
    }
    button.insertAdjacentHTML(
      'beforeend',
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>',
    )
    button.addEventListener('click', run)
    lightUnderPointer(button)
    const row = document.createElement('li')
    row.append(button)
    return row
  }

  /** Moves the focus with the pointer, so one row is lit and never two. */
  function lightUnderPointer(button) {
    button.addEventListener('pointermove', () => {
      if (shadow.activeElement !== button) button.focus({ preventScroll: true })
    })
  }

  /** An open list keeps the keys it handles from the page, and a closed one takes none. */
  function menu(button, list, beforeOpen = () => {}) {
    const set = (on) => {
      if (on) beforeOpen()
      button.setAttribute('aria-expanded', String(on))
      list.hidden = !on
      if (!on) return
      const current =
        list.querySelector('[aria-current]') ?? list.querySelector('button')
      current?.focus({ preventScroll: true })
      if (!current) return
      const heading = current.closest('.part, .day')?.firstElementChild
      list.scrollTop = current.offsetTop - (heading?.offsetHeight ?? 0) - 4
    }
    const move = (event) => {
      const items = [...list.querySelectorAll('button')].filter(
        (row) => !row.closest('[hidden]'),
      )
      const at = items.indexOf(shadow.activeElement)
      const to = {
        ArrowDown: at + 1,
        ArrowUp: at - 1,
        Home: 0,
        End: items.length - 1,
      }[event.key]
      if (to === undefined) return false
      items.at(to % items.length).focus()
      return true
    }
    bar.addEventListener('keydown', (event) => {
      if (list.hidden) return
      if (event.key === 'Tab') {
        // From a hidden row, the browser would start again at the first control.
        button.focus({ preventScroll: true })
        return set(false)
      }
      if (event.key === 'Escape') {
        set(false)
        button.focus({ preventScroll: true })
      } else if (!move(event)) return
      event.preventDefault()
      event.stopPropagation()
    })
    button.addEventListener('click', () => set(list.hidden))
    // A press between the rows would move the focus to the page, and the keys with it.
    list.addEventListener('mousedown', (event) => {
      if (!event.target.closest('button')) event.preventDefault()
    })
    document.addEventListener('pointerdown', (event) => {
      const path = event.composedPath()
      if (!path.includes(list) && !path.includes(button)) set(false)
    })
    // A press inside an open older version reaches this page only as a blur.
    window.addEventListener('blur', () => set(false))
    return set
  }

  function show(index) {
    open = index
    view?.remove()
    view = null
    if (index > 0) openView(rows[index].n)
    holdPage(index > 0)
    render()
  }

  function openView(number) {
    const name = `v${String(number).padStart(2, '0')}.html`
    view = document.createElement('iframe')
    view.className = 'view'
    view.title = `Version ${number}`
    view.src = `${folder}${name}`
    view.addEventListener('load', () => {
      dressView()
      paint()
    })
    bar.before(view)
  }

  /** Hands over the fonts and values a board adds to its frames and not to a saved copy. */
  function dressView() {
    const head = view?.contentDocument?.head
    const added = document.querySelectorAll('style[data-frameboard]')
    head?.prepend(...[...added].map((style) => style.cloneNode(true)))
  }

  /** Stops the page behind an older version from scrolling or taking focus. */
  function holdPage(on) {
    release()
    if (!on) return
    const { overflow } = root.style
    const held = [...document.body.children].filter(
      (element) => element !== host && !element.inert,
    )
    root.style.overflow = 'hidden'
    for (const element of held) element.inert = true
    release = () => {
      root.style.overflow = overflow
      for (const element of held) element.inert = false
      release = () => {}
    }
  }

  function paint() {
    const theme = root.dataset.theme ?? ''
    bar.dataset.theme = theme
    if (!view) return
    view.dataset.theme = theme
    const inside = view.contentDocument?.documentElement
    if (!inside || !theme) return
    inside.dataset.theme = theme
    inside.style.colorScheme = theme
    inside.classList.toggle('dark', theme === 'dark')
    inside.classList.toggle('light', theme === 'light')
  }

  function render() {
    const row = rows[open]
    const old = open > 0
    const newer = latest > newest
    const focused = shadow.activeElement
    bar.classList.toggle('old', old || newer)
    bar.classList.toggle('newer', newer)
    find('.now b').textContent = `Version ${row.n} of ${latest}`
    find('.note').textContent =
      newer && !old ? 'A newer version is out.' : row.what
    const [verb, target] = newer
      ? ['Open ', `version ${latest}`]
      : ['Back to ', 'newest']
    find('.back i').textContent = verb
    find('.back span').textContent = target
    find('.back').setAttribute('aria-label', `${verb}${target}`)
    find('.back').hidden = !old && !newer
    find('.prev').disabled = open === rows.length - 1
    find('.next').disabled = !old
    find('.try').hidden = old || scenarios.length === 0
    versionRows.forEach(({ firstElementChild: button }, index) => {
      if (index === open) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    })
    paint()
    // A button that turned off drops its focus to the page.
    if (focused?.disabled) find('.now').focus()
  }

  /** Loads the page again as if it were just opened, at the top. */
  function restart() {
    history.scrollRestoration = 'manual'
    history.replaceState(null, '', location.pathname + location.search)
    window.scrollTo({ top: 0, behavior: 'instant' })
    location.reload()
  }

  /** The page's own `scenarios.js` sets the list, and a page without one has none. */
  function listScenarios() {
    scenarios = (window.SCENARIOS ?? []).filter(
      (scenario) => !scenario.when || scenario.when(),
    )
    const row = ({ name }) =>
      item([['b', name]], () => {
        setScenarios(false)
        sessionStorage.setItem(chosenKey(), name)
        restart()
      })
    const parts = Map.groupBy(scenarios, ({ where }) => where || '')
    const loose = parts.get('') ?? []
    parts.delete('')
    find('.scenarios').append(
      ...loose.map(row),
      ...[...parts].map(([name, list], index) =>
        part(name, `part-${index}`, list.map(row)),
      ),
    )
    render()
  }

  function part(name, id, items) {
    const heading = document.createElement('h3')
    heading.id = id
    heading.textContent = name
    const list = document.createElement('ul')
    list.setAttribute('aria-labelledby', id)
    list.append(...items)
    const group = document.createElement('li')
    group.className = 'part'
    group.append(heading, list)
    return group
  }

  function chosenKey() {
    return `prototype-scenario:${location.pathname}`
  }

  /** Runs the scenario picked before the reload, which is what makes its start clean. */
  function runChosen() {
    const name = sessionStorage.getItem(chosenKey())
    if (!name) return
    sessionStorage.removeItem(chosenKey())
    scenarios.find((scenario) => scenario.name === name)?.run()
  }

  /** A page opened from a file cannot read the list, so it says nothing. */
  async function lookForNewer() {
    if (location.protocol === 'file:') return
    const answer = await fetch(`${folder}versions.json`, {
      cache: 'no-store',
    }).catch(() => undefined)
    if (!answer?.ok) return
    const [first] = await answer.json()
    if (first.n <= latest) return
    latest = first.n
    render()
  }
})()
