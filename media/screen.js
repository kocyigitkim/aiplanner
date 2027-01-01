;(() => {
  const api = acquireVsCodeApi()
  const main = document.querySelector('main')
  let key = '',
    frame = '',
    headerHtml = ''
  const originals = new WeakMap()
  function translateFrame() {
    const api = window.pmI18n
    if (!api) return
    api.refresh(main)
    function label(value) {
      const t = api.text
      let match
      if ((match = /^(\d+\/\d+) (tasks|steps) complete$/.exec(value)))
        return t('{count} ' + match[2] + ' complete', {count: match[1]})
      if ((match = /^Step (\d+) in progress$/.exec(value)))
        return t('Step {step} in progress', {step: match[1]})
      if ((match = /^(Sprint )?(\d+) tasks · (\d+) complete$/.exec(value)))
        return (match[1] || '') + t('{total} tasks · {done} complete', {total:match[2], done:match[3]})
      if ((match = /^(\d+\/\d+) tests passed$/.exec(value)))
        return t('{count} tests passed', {count:match[1]})
      if ((match = /^(\d+) blocked$/.exec(value)))
        return t('{count} blocked', {count:match[1]})
      if ((match = /^(\d+ \/ \d+) scheduled$/.exec(value)))
        return t('{count} scheduled', {count:match[1]})
      if ((match = /^Estimated time left (\d+) min$/.exec(value)))
        return t('Estimated time left {count} min', {count:match[1]})
      if ((match = /^([\d,.]+) (reported tokens|retries|failed runs)$/.exec(value)))
        return t('{count} ' + match[2], {count:match[1]})
      if ((match = /^(\d+) (links?)$/.exec(value)))
        return t('{count} ' + match[2], {count: match[1]})
      return t(value)
    }
    const display = value => value.split(' · ').map(label).join(' · ')
    const controls = 'h2,button[data-action]:not(.child):not(.ticket) > span,summary,.status,.outcome,.empty,.onboarding p,.child-state,.count,.count strong,.sr,.section-title > .meta,.onboarding li > strong,.onboarding li > span,.pmboard > .meta,.noResults,.focus > b,#graph > .meta,#graph [data-tool=reset],.nodeState,.lanes > div > b > span:first-child,.ticket small'
    for (const el of main.querySelectorAll(controls)) {
      if (el.closest('[data-i18n], .child-title, [data-record]') || el.matches('.run summary')) continue
      for (const child of el.childNodes) {
        if (child.nodeType !== 3) continue
        if (!originals.has(child)) originals.set(child, child.nodeValue)
        const original = originals.get(child)
        const next = original.replace(/^(\s*)(.*?)(\s*)$/, (_,a,key,b)=>a+display(key)+b)
        if (child.nodeValue !== next) child.nodeValue = next
      }
    }
    for (const el of main.querySelectorAll('button[data-action][aria-label],.dial,nav[aria-label],#output[aria-label],.pmboard progress,.pmboard input[type=search],#graph button[aria-label],#graph svg[aria-label]')) {
      if (el.matches('.ticket,.child,[data-record]') || !el.hasAttribute('aria-label')) continue
      if (!originals.has(el)) originals.set(el, el.getAttribute('aria-label'))
      const text = display(originals.get(el))
      el.setAttribute('aria-label',text)
      if (el.hasAttribute('title')) el.title=text
      if (el.matches('input[type=search]')) el.placeholder = api.text('Filter tasks…')
    }
    for (const group of main.querySelectorAll('#graph g[data-state]')) {
      const title = group.querySelector('title')
      if (title) group.setAttribute('aria-label',title.textContent + ' · ' + api.text(group.dataset.state))
    }
    fitToolbar()
  }
  window.addEventListener('pm-language',translateFrame)
  // Preserve the primary label as long as the actual font metrics allow.
  function fitToolbar() {
    const nav = main.querySelector('header nav')
    if (!nav || !nav.clientWidth) return
    const buttons = [...nav.querySelectorAll('button')]
    for (const b of buttons) b.classList.remove('folded')
    const gap = parseFloat(getComputedStyle(nav).columnGap)
    let width = gap * (buttons.length - 1)
    for (const b of buttons) width += b.getBoundingClientRect().width
    for (const b of buttons.reverse()) {
      if (width <= nav.clientWidth) break
      if (b.querySelector('svg') && !b.matches('.icon-only')) {
        const old = b.getBoundingClientRect().width
        b.classList.add('folded')
        width -= old - b.getBoundingClientRect().width
      }
    }
  }
  window.addEventListener('resize', fitToolbar)
  function inspectTask(id) {
    const panels = main.querySelectorAll('[data-inspector]')
    if (!panels.length) return false
    for (const panel of panels) panel.hidden = panel.dataset.inspector !== id
    for (const ticket of main.querySelectorAll('.ticket[aria-pressed]'))
      ticket.setAttribute('aria-pressed', String(ticket.dataset.target === id))
    return true
  }
  function filterBoard(input) {
    const term = input.value
      .trim()
      .toLocaleLowerCase('en-US')
      .replace(/\u0307/g, '')
    for (const lane of main.querySelectorAll('.lanes>div')) {
      for (const ticket of lane.querySelectorAll('.ticket'))
        ticket.hidden = !ticket.textContent
          .toLocaleLowerCase('en-US')
          .replace(/\u0307/g, '')
          .includes(term)
      const count = lane.querySelectorAll('.ticket:not([hidden])').length
      lane.hidden = !count
      lane.querySelector('.laneCount').textContent = String(count)
    }
    if (!main.querySelector('.ticket[aria-pressed=true]:not([hidden])'))
      inspectTask(main.querySelector('.ticket:not([hidden])')?.dataset.target)
    main.querySelector('.noResults').hidden = !!main.querySelector('.ticket:not([hidden])')
  }
  main.addEventListener('input', (e) => {
    if (e.target.matches('input[type=search]')) filterBoard(e.target)
  })
  document.addEventListener('keydown', (e) => {
    if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === 'k' &&
      main.querySelector('[data-action=navigator]')
    ) {
      e.preventDefault()
      main.querySelector('[data-action=navigator]').click()
    }
  })

  function output(text, commands) {
    const terminal = main.querySelector('#terminal')
    if (terminal) {
      terminal.parentElement.hidden = !commands
      terminal.textContent = commands || ''
    }
    const element = main.querySelector('#output')
    if (!element || element.textContent === text) return
    const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 24
    element.textContent = text
    if (atEnd) element.scrollTop = element.scrollHeight
  }
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'stream') {
      if (data.key === key) output(data.text, data.commands)
      return
    }
    if (data.type !== 'frame') return
    const changed = key !== data.key
    if (changed || frame !== data.html) {
      const search = main.querySelector('input[type=search]')
      const offset = window.scrollY
      const previous = main.querySelector('#output')
      const follows =
        !previous || previous.scrollHeight - previous.clientHeight - previous.scrollTop < 24
      const focused = document.activeElement
      const motion =
        !changed &&
        !document.body.classList.contains('vscode-reduce-motion') &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      const before = new Map()
      if (motion && main.querySelectorAll('.ticket').length <= 200) {
        for (const card of main.querySelectorAll('.ticket:not([hidden])')) {
          before.set(card.dataset.target, {
            tone: card.className,
            rect: card.getBoundingClientRect(),
          })
        }
      }
      const expanded = new Map([...main.querySelectorAll('details')].map((el) => [el.id, el.open]))
      const template = document.createElement('template')
      template.innerHTML = data.html
      const next = template.content
      if (!changed) {
        const dates = new Map(
          [...main.querySelectorAll('.period')].map((row) => [row.dataset.sprint, row]),
        )
        for (const row of next.querySelectorAll('.period')) {
          const old = dates.get(row.dataset.sprint)
          if (old && old.dataset.previous === row.dataset.previous) {
            const fields = old.querySelectorAll('input')
            row.querySelectorAll('input').forEach((input, n) => {
              input.value = fields[n].value
            })
          }
        }
        for (const row of next.querySelectorAll('details'))
          if (expanded.has(row.id)) row.open = expanded.get(row.id)
      }
      const header = main.querySelector('header')
      const selection = !changed && main.querySelector('.ticket[aria-pressed=true]')?.dataset.target
      const nextHeader = next.querySelector('header')?.outerHTML
      if (!changed && header && nextHeader === headerHtml) {
        next.firstElementChild.remove()
        while (main.lastChild !== header) main.lastChild.remove()
        main.append(next)
      } else {
        headerHtml = nextHeader
        main.replaceChildren(next)
        fitToolbar()
      }
      if (
        selection &&
        Array.from(main.querySelectorAll('[data-inspector]')).some(
          (p) => p.dataset.inspector === selection,
        )
      )
        inspectTask(selection)
      const currentSearch = main.querySelector('input[type=search]')
      if (!changed && search && currentSearch) {
        currentSearch.value = search.value
        filterBoard(currentSearch)
        if (focused === search) {
          currentSearch.focus({ preventScroll: true })
          currentSearch.setSelectionRange(search.selectionStart, search.selectionEnd)
        }
      }
      if (before.size)
        for (const card of main.querySelectorAll('.ticket:not([hidden])')) {
          const previous = before.get(card.dataset.target)
          if (!previous || previous.tone === card.className) continue
          const now = card.getBoundingClientRect()
          const x = previous.rect.left - now.left,
            y = previous.rect.top - now.top
          if (Math.abs(y) < innerHeight && Math.abs(x) < innerWidth)
            card.animate(
              [
                {
                  transform: 'translate(' + x + 'px,' + y + 'px)',
                  opacity: 0.6,
                },
                { transform: 'none', opacity: 1 },
              ],
              { duration: 180, easing: 'ease-out' },
            )
          if (focused?.dataset.target === card.dataset.target) card.focus({ preventScroll: true })
        }
      key = data.key
      const graph = main.querySelector('#graph')
      if (graph?.open) drawGraph(graph)
      frame = data.html
      translateFrame()
      if (!changed && !focused?.isConnected && focused?.dataset.action) {
        const same = [...main.querySelectorAll('button')].find(
          (el) =>
            el.dataset.action === focused.dataset.action &&
            el.dataset.target === focused.dataset.target,
        )
        same?.focus({ preventScroll: true })
      }
      if (!changed && focused?.dataset?.graphId)
        Array.from(main.querySelectorAll('[data-graph-id]'))
          .find((el) => el.dataset.graphId === focused.dataset.graphId)
          ?.focus({ preventScroll: true })
      if (!changed && focused?.matches('summary'))
        document
          .getElementById(focused.parentElement.id)
          ?.querySelector('summary')
          ?.focus({ preventScroll: true })
      if (!changed && focused === previous)
        main.querySelector('#output')?.focus({ preventScroll: true })
      const current = main.querySelector('#output')
      if (current) current.textContent = data.text
      if (current && previous && !changed && !follows) current.scrollTop = previous.scrollTop
      else if (current) current.scrollTop = current.scrollHeight
      window.scrollTo(0, changed ? 0 : offset)
    }
    output(data.text, data.commands)
  })
  const layouts = new Map()
  function drawGraph(graph) {
    const svg = graph.querySelector('svg')
    if (svg.childNodes.length) return
    const nodes = new Map(
      [...graph.querySelectorAll('[data-node]')].map((el) => [
        el.dataset.node,
        {
          id: el.dataset.node,
          label: el.textContent,
          state: el.dataset.state,
          v: Number(el.dataset.version),
          depth: 0,
          parents: 0,
          out: [],
          paths: [],
        },
      ]),
    )
    const edges = [...graph.querySelectorAll('[data-from]')]
      .map((el) => [nodes.get(el.dataset.from), nodes.get(el.dataset.to)])
      .filter(([a, b]) => a && b)
    for (const [a, b] of edges) {
      a.out.push(b)
      b.parents++
    }
    const queue = [...nodes.values()].filter((n) => !n.parents)
    for (const n of queue)
      for (const next of n.out) {
        next.depth = Math.max(next.depth, n.depth + 1)
        if (!--next.parents) queue.push(next)
      }
    function add(tag, attrs, parent = svg) {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
      parent.append(el)
      return el
    }
    const marker = add('marker', {
      id: 'tip',
      markerWidth: 7,
      markerHeight: 7,
      refX: 6,
      refY: 3,
      orient: 'auto',
    })
    add('path', { d: 'M0 0 L6 3 L0 6Z', fill: 'currentColor' }, marker)
    const cache = () =>
      Array.isArray(api.getState?.()?.layouts)
        ? api.getState().layouts.filter((x) => typeof x?.key === 'string')
        : []
    const saved = cache().find((x) => x.key === key)
    let scale = Number.isFinite(saved?.scale) ? Math.min(2, Math.max(0.3, saved.scale)) : 1,
      selected,
      drag
    const status = graph.querySelector('[role=status]')
    const positions =
      layouts.get(key) ||
      new Map(
        (Array.isArray(saved?.points) ? saved.points : []).filter(
          (x) =>
            Array.isArray(x) &&
            nodes.has(x[0]) &&
            [x[1]?.x, x[1]?.y].every((v) => Number.isFinite(v) && v >= 0 && v < 100000),
        ),
      )
    const persist = () =>
      api.setState?.({
        layouts: [
          {
            key,
            scale,
            points: [...positions].filter(([id]) => nodes.has(id)),
          },
          ...cache()
            .filter((x) => x.key !== key)
            .slice(0, 11),
        ],
      })
    if (layouts.size > 12) layouts.delete(layouts.keys().next().value)
    layouts.set(key, positions)
    const rows = new Map()
    const columns = Math.max(1, Math.floor(svg.parentElement.clientWidth / 236))
    for (const n of nodes.values()) {
      const r = rows.get(n.depth) || 0
      rows.set(n.depth, r + 1)
      n.x = 16 + (edges.length ? n.depth : r % columns) * 236
      n.y = 12 + (edges.length ? r : Math.floor(r / columns)) * 84
      Object.assign(n, positions.get(n.id))
    }
    function fit() {
      let w = 216,
        h = 180
      for (const n of nodes.values()) {
        w = Math.max(w, n.x + 200)
        h = Math.max(h, n.y + 100)
      }
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h)
      svg.setAttribute('width', w * scale)
      svg.setAttribute('height', h * scale)
    }
    for (const [a, b] of edges) {
      const path = add('path', {
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.6,
        'data-state': a.state,
        'marker-end': 'url(#tip)',
      })
      const update = () =>
        path.setAttribute(
          'd',
          'M' +
            (a.x + 184) +
            ' ' +
            (a.y + 28) +
            ' C' +
            (a.x + 226) +
            ' ' +
            (a.y + 28) +
            ' ' +
            (b.x - 42) +
            ' ' +
            (b.y + 28) +
            ' ' +
            (b.x - 3) +
            ' ' +
            (b.y + 28),
        )
      a.paths.push(update)
      b.paths.push(update)
      update()
    }
    function select(n) {
      if (!selected) {
        selected = n
        n.el.classList.add('picked')
        status.textContent = (window.pmI18n?.text('Prerequisite') ?? 'Prerequisite') + ' · ' + n.label
        return
      }
      if (selected !== n)
        api.postMessage({
          key,
          action: 'edge',
          target: n.id,
          source: selected.id,
          version: n.v,
          remove: selected.out.includes(n),
        })
      selected.el.classList.remove('picked')
      selected = null
      status.textContent = ''
    }
    for (const n of nodes.values()) {
      const g = (n.el = add('g', {
        tabindex: 0,
        role: 'button',
        'data-graph-id': n.id,
        'data-state': n.state,
        'aria-label': n.label + ' · ' + n.state,
      }))
      const move = () => {
        g.setAttribute('transform', 'translate(' + n.x + ' ' + n.y + ')')
        n.paths.forEach((fn) => fn())
      }
      move()
      add('title', {}, g).textContent = n.label
      add('rect', { width: 184, height: 56, rx: 8 }, g)
      const label = add('text', { x: 10, y: 22 }, g)
      label.textContent = n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label
      if (label.getComputedTextLength() > 164) {
        label.setAttribute('textLength', 164)
        label.setAttribute('lengthAdjust', 'spacingAndGlyphs')
      }
      add('text', { x: 10, y: 42, class: 'nodeState' }, g).textContent = n.state
      g.onkeydown = (e) => {
        if (e.key === 'Escape') {
          selected?.el.classList.remove('picked')
          selected = undefined
          status.textContent = ''
          graph.querySelector('summary')?.focus()
          return
        }
        if (['Enter', ' '].includes(e.key)) {
          e.preventDefault()
          select(n)
        }
      }
      g.onpointerdown = (e) => {
        if (e.button !== 0) return
        g.setPointerCapture(e.pointerId)
        drag = { n, x: e.clientX, y: e.clientY, left: n.x, top: n.y }
      }
      g.onpointermove = (e) => {
        if (drag?.n !== n) return
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y
        if (!drag.moved && Math.hypot(dx, dy) < 4) return
        drag.moved = true
        n.x = Math.max(4, drag.left + dx / scale)
        n.y = Math.max(4, drag.top + dy / scale)
        move()
      }
      g.onpointercancel = () => {
        drag = null
      }
      g.onpointerup = () => {
        if (drag?.n !== n) return
        if (drag.moved) {
          positions.set(n.id, { x: n.x, y: n.y })
          persist()
          fit()
        } else select(n)
        drag = null
      }
    }
    fit()
    for (const b of graph.querySelectorAll('[data-tool]'))
      b.onclick = () => {
        if (b.dataset.tool === 'reset') {
          positions.clear()
          scale = 1
          persist()
          svg.replaceChildren()
          status.textContent = ''
          drawGraph(graph)
          return
        }
        scale = Math.min(2, Math.max(0.3, scale + (b.dataset.tool === 'plus' ? 0.2 : -0.2)))
        persist()
        fit()
      }
  }
  main.addEventListener(
    'toggle',
    (e) => {
      if (e.target.id === 'graph' && e.target.open) drawGraph(e.target)
    },
    true,
  )
  main.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-action]')
    if (b?.matches('.ticket[aria-pressed]') && inspectTask(b.dataset.target)) return
    if (b?.closest('.period')) {
      const row = b.closest('.period'),
        [start, end] = row.querySelectorAll('input')
      api.postMessage({
        key,
        action: b.dataset.action,
        target: b.dataset.target,
        start: start.value,
        end: end.value,
        previous: row.dataset.previous,
      })
      return
    }
    if (b)
      api.postMessage({
        key,
        action: b.dataset.action,
        target: b.dataset.target,
      })
  })
  api.postMessage({ action: 'ready' })
})()
