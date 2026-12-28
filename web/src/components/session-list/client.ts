import type { Change, Role, Seat } from '../../content/sessions'
import { holdOn, reducedMotion } from '../../lib/scene'

interface Live {
  n: string
  aw?: string
  wk: string
  dn: string
  age: number
  key: string
  role: Role
  slug: string
  /** The status line a working session has stepped to. */
  li: number
}
interface Data {
  changes: Change[]
  lines: Record<Role, { wk: string[]; dn: string }>
  pinned: { name: string; line: string; age: string }
  completed: number
  opening: {
    review: Seat[]
    awaiting: Seat[]
    working: Seat[]
    done: Seat[]
    next: string
  }
  firstPullRequest: number
  flow: string[]
  skills: { name: string; line: string }[]
  noMatch: string
  shellHint: string
  /** What the hints say after a shell command or a skill, and after a typed task. */
  nothingRuns: string
  started: string
}
type Kind = 'pin' | 'rv' | 'aw' | 'wk' | 'dn'
interface Row extends HTMLDivElement {
  kind?: Kind
  line?: string
}

/** Words a typed task drops on its way to a session name. */
const SMALL_WORDS = new Set(
  'a an the to for of and my our please in on'.split(' '),
)

const source = document.getElementById('av-data')
const list = document.getElementById('av-list')
const counts = document.getElementById('av-counts')
const ask = document.getElementById('av-ask')
const menu = document.getElementById('av-menu')

if (
  source &&
  list &&
  counts &&
  ask instanceof HTMLInputElement &&
  menu &&
  source.textContent
) {
  const data = JSON.parse(source.textContent) as Data
  /* A phone sets each row on two lines, so the list there is taller and its rows fewer. */
  const narrow = matchMedia('(max-width: 640px)')
  const size = () =>
    narrow.matches
      ? { row: 48, head: 24, gap: 10, height: 500 }
      : { row: 22, head: 22, gap: 20, height: 380 }
  const esc = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

  let cursor = 0
  let tick = 0
  let done = data.completed
  const state = {
    pin: data.pinned.line,
    rv: [] as Live[],
    aw: [] as Live[],
    wk: [] as Live[],
    dn: [] as Live[],
  }
  const rows = new Map<string, Row>()
  const heads = new Map<string, HTMLDivElement>()

  let serial = 0
  const changeOf = (slug: string) => data.changes.find((c) => c.slug === slug)
  /** A session of `role` on the change `slug`, its status line stepped to `li`. */
  function make(role: Role, slug: string, li = 0, age = 0): Live {
    const lines = data.lines[role]
    const asks = role === 'planner' ? changeOf(slug)?.asks : undefined
    return {
      n: `${role}-${slug}`,
      ...(asks ? { aw: asks } : {}),
      wk: lines.wk[Math.min(li, lines.wk.length - 1)] ?? '',
      dn: lines.dn,
      age,
      key: `${role}-${slug}#${serial++}`,
      role,
      slug,
      li,
    }
  }
  const seat = (s: Seat) => make(s.role, s.slug, s.line, s.age)
  state.rv.push(...data.opening.review.map(seat))
  state.aw.push(...data.opening.awaiting.map(seat))
  state.wk.push(...data.opening.working.map(seat))
  state.dn.push(...data.opening.done.map(seat))
  cursor = Math.max(
    0,
    data.changes.findIndex((c) => c.slug === data.opening.next),
  )

  function head(id: string, text: string) {
    let node = heads.get(id)
    if (!node) {
      node = document.createElement('div')
      node.className = 'g'
      node.textContent = text
      list?.appendChild(node)
      heads.set(id, node)
    }
    return node
  }
  const glyph = (kind: Kind) =>
    kind === 'aw'
      ? '<span class="s wt">◆</span>'
      : kind === 'wk'
        ? '<span class="s sp"></span>'
        : kind === 'pin'
          ? '<span class="s">✶</span>'
          : '<span class="s dn">∙</span>'
  const age = (minutes: number) =>
    minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`
  /** The pull request label a row ready for review carries, in place of its age. */
  const pullRequest = (name: string) =>
    `#${data.firstPullRequest + data.changes.findIndex((c) => name.endsWith(`-${c.slug}`))}`

  function row(
    key: string,
    kind: Kind,
    name: string,
    line: string,
    minutes: number,
    old = false,
  ): Row {
    const id = `${key}:${kind}`
    const when =
      kind === 'pin'
        ? data.pinned.age
        : kind === 'rv'
          ? pullRequest(name)
          : age(minutes)
    const html = `<span>${glyph(kind)}</span><span class="n">${esc(name)}</span><span class="d">${esc(line)}</span><span class="t${kind === 'rv' ? ' pr' : ''}">${when}</span>`
    let node = rows.get(id)
    if (!node) {
      node = document.createElement('div') as Row
      node.className = `r enter arriving${kind === 'pin' ? ' pin' : ''}`
      node.innerHTML = html
      list?.appendChild(node)
      rows.set(id, node)
      const born = node
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          born.classList.remove('enter')
          setTimeout(() => born.classList.remove('arriving'), 1200)
        }),
      )
    } else if (node.kind !== kind || node.line !== line) {
      node.innerHTML = html
      node.classList.remove('flash')
      void node.offsetWidth
      node.classList.add('flash')
    } else {
      const t = node.querySelector('.t')
      if (t) t.textContent = when
    }
    node.kind = kind
    node.line = line
    if (old) {
      const s = node.querySelector('.s')
      if (s) {
        s.className = 's old'
        s.textContent = '·'
      }
    }
    return node
  }

  function layout() {
    const { row: ROW, head: HEAD, gap: GAP, height: HEIGHT } = size()
    let y = 0
    const seen = new Set<string>()
    const place = (node: HTMLElement, id: string) => {
      node.style.top = `${y}px`
      seen.add(id)
      y += ROW
    }
    const showHead = (id: string, text: string, show: boolean) => {
      const node = head(id, text)
      const was = node.style.opacity !== '0'
      if (show) {
        node.style.transition = was
          ? ''
          : 'top 0s, opacity var(--duration-fade) var(--ease-standard) 300ms'
        node.style.top = `${y}px`
        node.style.opacity = '1'
        y += HEAD
      } else {
        node.style.opacity = '0'
      }
    }
    showHead('pin', 'Pinned', true)
    place(row('pin', 'pin', data.pinned.name, state.pin, 0), 'pin:pin')
    y += GAP
    showHead('aw', 'Needs input', state.aw.length > 0)
    state.aw.forEach((s) =>
      place(row(s.key, 'aw', s.n, s.aw ?? '', s.age), `${s.key}:aw`),
    )
    if (state.aw.length) y += GAP
    showHead('wk', 'Working', true)
    state.wk.forEach((s) =>
      place(row(s.key, 'wk', s.n, s.wk, s.age), `${s.key}:wk`),
    )
    y += GAP
    // A heading with no row under it reads as an empty group, so it waits for room.
    const roomForDone = y + HEAD + ROW <= HEIGHT
    showHead('dn', 'Completed', roomForDone)
    state.rv.forEach((s) => {
      if (!roomForDone || y + ROW > HEIGHT) return
      place(row(s.key, 'rv', s.n, s.dn, s.age), `${s.key}:rv`)
    })
    state.dn.forEach((s, i) => {
      if (!roomForDone || y + ROW > HEIGHT) return
      place(row(s.key, 'dn', s.n, s.dn, s.age, i >= 3), `${s.key}:dn`)
    })
    rows.forEach((node, id) => {
      if (seen.has(id)) return
      node.classList.add('leave')
      rows.delete(id)
      setTimeout(() => node.remove(), 400)
    })
    writeCounts()
  }

  function writeCounts() {
    if (!counts) return
    // A phone width cuts the long wording mid-word, so it takes the short one.
    const [awaiting, completed] = narrow.matches
      ? ['waiting', 'done']
      : ['awaiting input', 'completed']
    counts.textContent = `${state.aw.length} ${awaiting} · ${state.wk.length} working · ${done} ${completed}`
  }
  narrow.addEventListener('change', layout)

  const inFlight = (slug: string) =>
    [...state.rv, ...state.aw, ...state.wk].some((s) => s.slug === slug)

  /**
   * Finishes the oldest working session and starts whatever its change runs
   * next. A worker shows its pull request number while its reviews run, and
   * its age once the last of them closes.
   */
  function finish() {
    const s = state.wk.shift()
    if (!s) return
    s.age = 0
    if (s.role === 'worker') {
      state.rv.push(s)
      state.wk.push(make('reviewer', s.slug))
      const ui = Boolean(changeOf(s.slug)?.ui)
      if (ui) state.wk.push(make('ui-reviewer', s.slug))
      state.pin = `${s.slug} opened its pull request, ${ui ? 'two reviews start' : 'a review starts'}`
      return
    }
    state.dn.unshift(s)
    done++
    if (s.role === 'planner') {
      state.wk.push(make('worker', s.slug))
      state.pin = `Plan in for ${s.slug}, a worker takes it`
      return
    }
    state.pin = `${s.slug}: ${s.role === 'reviewer' ? 'code' : 'UI'} review closed`
    if (state.wk.some((w) => w.slug === s.slug)) return
    const at = state.rv.findIndex((w) => w.slug === s.slug)
    const ready = at < 0 ? undefined : state.rv.splice(at, 1)[0]
    if (!ready) return
    ready.age = 0
    state.dn.unshift(ready)
    done++
    state.pin = `${s.slug}: ${changeOf(s.slug)?.ui ? 'reviews' : 'review'} done, ready to merge`
  }

  /** Dispatches a planner on the next change nothing holds, into Needs input when it opens on questions and none waits. */
  function dispatch() {
    for (let i = 0; i < data.changes.length; i++) {
      const change = data.changes[cursor++ % data.changes.length]
      if (!change || inFlight(change.slug)) continue
      const s = make('planner', change.slug)
      if (s.aw && !state.aw.length) {
        state.aw.push(s)
        state.pin = `Dispatched ${s.n}, it has questions`
      } else {
        state.wk.push(s)
        state.pin = `Dispatched ${s.n}`
      }
      return
    }
  }

  function event() {
    if (state.aw.length && tick % 3 === 1) {
      const s = state.aw.shift()
      if (!s) return
      s.age = 0
      state.wk.push(s)
      state.pin = `Answers in for ${s.n}, it starts the plan`
    } else if (state.wk.length >= 5 || (state.wk.length > 2 && tick % 2 === 0))
      finish()
    else dispatch()
  }

  /**
   * One tick: one event, a second on every other tick, and half the working
   * sessions step their status line in place, so the view stays busy without a
   * faster clock.
   */
  function step() {
    tick++
    ;[...state.rv, ...state.aw, ...state.wk, ...state.dn].forEach(
      (s) => (s.age += 1),
    )
    event()
    if (tick % 2 === 0) event()
    state.wk.forEach((s, i) => {
      // A session that arrived this tick shows its first line before it steps.
      if (s.age === 0 || (i + tick) % 2) return
      const lines = data.lines[s.role].wk
      if (s.li >= lines.length - 1) return
      s.li++
      s.wk = lines[s.li] ?? s.wk
    })
    if (state.dn.length > 8) state.dn.length = 8
    layout()
  }

  /* Hover follows the pointer while rows move under it. */
  let px: number | null = null
  let py = 0
  let hot: Element | null = null
  let frame = 0
  function track() {
    frame = 0
    let found: Element | null = null
    if (px !== null) {
      found =
        document.elementFromPoint(px, py)?.closest('#av-list .r:not(.leave)') ??
        null
    }
    if (found !== hot) {
      hot?.classList.remove('hot')
      found?.classList.add('hot')
      hot = found
    }
    if (px !== null) frame = requestAnimationFrame(track)
  }
  list.addEventListener('pointermove', (event) => {
    px = event.clientX
    py = event.clientY
    if (!frame) frame = requestAnimationFrame(track)
  })
  list.addEventListener('pointerleave', () => {
    px = null
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    hot?.classList.remove('hot')
    hot = null
  })

  /* The block cursor sits where typing starts, measured off a run of mono glyphs. */
  const field = ask.parentElement
  const caret = field?.querySelector<HTMLElement>('.c')
  const ruler = field?.querySelector<HTMLElement>('.mz')
  const hint = field?.querySelector<HTMLElement>('.ph')
  const prompt = ask.closest<HTMLElement>('.prompt')
  const mark = prompt?.querySelector<HTMLElement>('.p')
  const baseHint = hint?.textContent ?? ''
  function place() {
    if (!caret || !ruler) return
    const width = ruler.getBoundingClientRect().width / 20
    const at =
      ask instanceof HTMLInputElement
        ? ask.selectionDirection === 'backward'
          ? ask.selectionStart
          : ask.selectionEnd
        : null
    const index = at ?? (ask instanceof HTMLInputElement ? ask.value.length : 0)
    const left =
      ask instanceof HTMLInputElement ? index * width - ask.scrollLeft : 0
    caret.style.left = `${Math.max(0, left)}px`
  }
  ;['input', 'click', 'focus', 'select', 'keyup'].forEach((name) =>
    ask.addEventListener(name, () => requestAnimationFrame(place)),
  )
  document.addEventListener('selectionchange', () => {
    if (document.activeElement === ask) place()
  })
  ask.addEventListener('blur', () => {
    if (!ask.value && caret) caret.style.left = '0px'
  })

  /*
   * A pointer focus is one that arrives during a press, as on the input, or
   * from a click on the label, which focuses the input after the release. A
   * press released elsewhere clicks no label, so it leaves no flag behind.
   */
  const line = ask.closest('.ask-line')
  let pressed = false
  let clicked = false
  const release = () => (pressed = false)
  line?.addEventListener('pointerdown', () => (pressed = true))
  line?.addEventListener('click', () => (clicked = true))
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', release, true)
  ask.addEventListener('focus', () => {
    if ((pressed || clicked) && field) field.dataset.pointer = ''
    clicked = false
  })
  ask.addEventListener('blur', () => {
    clicked = false
    if (field) delete field.dataset.pointer
  })

  /* The `/` menu: the workflow skills first, then the rest of the catalog. */
  const byName = new Map(data.skills.map((s) => [s.name, s]))
  const ordered = [
    ...data.flow.flatMap((name) => {
      const s = byName.get(name)
      return s ? [s] : []
    }),
    ...data.skills.filter((s) => !data.flow.includes(s.name)),
  ]
  let hits = ordered
  let selected = 0
  let shut = false
  let shell = false
  let occlude = 0
  function match() {
    const q =
      ask instanceof HTMLInputElement
        ? ask.value
            .slice(1)
            .toLowerCase()
            .replace(/^canon:/, '')
        : ''
    if (!q) return ordered
    const starts = data.skills.filter((s) => s.name.startsWith(q))
    const holds = data.skills.filter(
      (s) => !s.name.startsWith(q) && s.name.includes(q),
    )
    return [...starts, ...holds]
  }
  function hideUnder() {
    if (!menu || !list) return
    const top = menu.hidden ? Infinity : menu.getBoundingClientRect().top
    list.querySelectorAll('.r, .g').forEach((node) => {
      const reach = node.classList.contains('g') ? 30 : 0
      node.classList.toggle(
        'under',
        node.getBoundingClientRect().bottom + reach > top - 2,
      )
    })
    occlude = menu.hidden ? 0 : requestAnimationFrame(hideUnder)
  }
  function draw() {
    if (!(ask instanceof HTMLInputElement) || !menu) return
    const open =
      !shell &&
      !shut &&
      ask.value.startsWith('/') &&
      !/\s/.test(ask.value) &&
      document.activeElement === ask
    menu.hidden = !open
    ask.setAttribute('aria-expanded', String(open))
    if (open) {
      hits = match()
      if (selected >= hits.length) selected = Math.max(0, hits.length - 1)
      if (!hits.length) {
        menu.innerHTML = `<div class="none">${esc(data.noMatch)}</div>`
        ask.removeAttribute('aria-activedescendant')
      } else {
        menu.innerHTML = hits
          .map(
            (s, i) =>
              `<div class="mi${i === selected ? ' on' : ''}" role="option" id="av-mi-${i}" aria-selected="${i === selected}" data-i="${i}"><span class="mk">❯</span><span class="mn">/canon:${esc(s.name)}</span><span class="md">(canon) ${esc(s.line)}</span></div>`,
          )
          .join('')
        ask.setAttribute('aria-activedescendant', `av-mi-${selected}`)
        const on = menu.children[selected]
        if (on instanceof HTMLElement) {
          const top = on.offsetTop - 4
          const bottom = top + on.offsetHeight
          const room = menu.clientHeight - 8
          if (top < menu.scrollTop) menu.scrollTop = top
          else if (bottom > menu.scrollTop + room)
            menu.scrollTop = bottom - room
        }
      }
    } else {
      ask.removeAttribute('aria-activedescendant')
    }
    if (!menu.hidden && !occlude) occlude = requestAnimationFrame(hideUnder)
    if (menu.hidden && occlude) {
      cancelAnimationFrame(occlude)
      occlude = 0
      hideUnder()
    }
  }
  function accept(index: number) {
    const s = hits[index]
    if (!s || !(ask instanceof HTMLInputElement)) return
    ask.value = `/canon:${s.name} `
    shut = true
    draw()
    ask.setSelectionRange(ask.value.length, ask.value.length)
    requestAnimationFrame(place)
  }
  function mode(on: boolean) {
    shell = on
    prompt?.classList.toggle('shell', on)
    if (mark) mark.textContent = on ? '!' : '❯'
    if (hint) hint.textContent = on ? data.shellHint : baseHint
    draw()
  }
  menu.addEventListener('pointerdown', (event) => {
    const item =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('.mi')
        : null
    if (!item) return
    event.preventDefault()
    accept(Number(item.dataset.i))
    ask.focus()
  })
  menu.addEventListener('pointermove', (event) => {
    const item =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('.mi')
        : null
    if (item && Number(item.dataset.i) !== selected) {
      selected = Number(item.dataset.i)
      draw()
    }
  })
  ask.addEventListener('keydown', (event) => {
    const open = !menu.hidden && hits.length > 0
    if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      selected =
        (selected + (event.key === 'ArrowDown' ? 1 : -1) + hits.length) %
        hits.length
      draw()
      return
    }
    if (open && (event.key === 'Tab' || event.key === 'Enter')) {
      event.preventDefault()
      accept(selected)
      return
    }
    if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault()
      shut = true
      draw()
      return
    }
    if (
      (event.key === 'Escape' || event.key === 'Backspace') &&
      shell &&
      !ask.value
    ) {
      event.preventDefault()
      mode(false)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const typed = ask.value.trim()
      if (typed && (shell || typed.startsWith('/'))) tell(data.nothingRuns)
      else if (typed) start(typed)
      ask.value = ''
      shut = false
      selected = 0
      if (shell) mode(false)
      else draw()
    }
    requestAnimationFrame(place)
  })
  ask.addEventListener('input', () => {
    shut = false
    selected = 0
    if (!shell && ask.value.startsWith('!')) {
      ask.value = ask.value.slice(1)
      mode(true)
      ask.setSelectionRange(ask.value.length, ask.value.length)
    }
    draw()
  })
  ask.addEventListener('focus', draw)
  ask.addEventListener('blur', () => {
    menu.hidden = true
    ask.setAttribute('aria-expanded', 'false')
    if (occlude) cancelAnimationFrame(occlude)
    occlude = 0
    hideUnder()
  })

  /* What an entered line did shows in the hints for a moment, then they return. */
  const keys = prompt?.parentElement?.querySelector<HTMLElement>('.keys')
  const usual = keys?.textContent ?? ''
  let telling: ReturnType<typeof setTimeout> | undefined
  function tell(text: string) {
    if (!keys) return
    keys.textContent = text
    clearTimeout(telling)
    telling = setTimeout(() => (keys.textContent = usual), 2600)
  }

  /** A slug from the first three words of a typed task that say what it is. */
  function slugOf(typed: string): string {
    const words = typed
      .toLowerCase()
      .replace(/[^a-z0-9 -]/g, ' ')
      .split(/[\s-]+/)
      .filter((word) => word && !SMALL_WORDS.has(word))
    const slug = words.slice(0, 3).join('-').slice(0, 24).replace(/-$/, '')
    return slug || 'new-task'
  }

  /** Starts a planner on a typed task, dropping the last working session where the list has no room. */
  function start(typed: string) {
    const slug = slugOf(typed)
    if (!changeOf(slug)) data.changes.push({ slug, ui: false })
    if (state.wk.length > 5) state.wk.pop()
    const s = make('planner', slug)
    state.wk.unshift(s)
    state.pin = `Started ${s.n}`
    layout()
    tell(data.started)
  }

  layout()
  // Long enough for the opening rows to paint with no transition on them.
  setTimeout(() => list.classList.remove('first'), 120)

  /*
   * The loop runs only while the list is in view, so a reader meets it as it
   * opened, and it halts while the reader holds the view, by pointer or focus,
   * so moving content stops under the person reading it.
   */
  const view = list.closest('.session-list')
  const held = holdOn(
    view,
    list.closest('[data-loop]')?.querySelector<HTMLButtonElement>('.pz'),
  )
  let seen = false
  if (view)
    new IntersectionObserver(
      (entries) => (seen = entries.some((entry) => entry.isIntersecting)),
      { threshold: 0.2 },
    ).observe(view)
  if (!reducedMotion())
    setInterval(() => {
      if (seen && !held()) step()
    }, 2600)
}
