/**
 * The layout rules, run inside the page (serialised with toString, so the
 * function uses nothing from outside its body). Each finding names the
 * rule, the element (a short path) and its text.
 *
 * - cut-text: a line of text is cut top or bottom (its box is shorter than
 *   its text and does not scroll).
 * - overlap: visible text sits over other visible text or a drawing (svg,
 *   canvas) from another part of the page (not its own row's drawing).
 *   Mark a deliberate overlay with data-overlay.
 * - scrollbar: text inside a scrolling box reaches the strip where an
 *   overlay scrollbar's thumb runs (the last 12 px), measured where the
 *   text ends, not its box.
 * - escape: a box sticks out of the panel or dialog it is in.
 * - no-full-name: text ends in an ellipsis and nothing near it carries the
 *   whole name (title, aria-label, or the app tooltip's data-tooltip).
 */
export function lintPage() {
  const findings = []
  const vw = innerWidth
  const vh = innerHeight
  const pathOf = el => {
    const parts = []
    for (let e = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      const cls = [...e.classList].filter(c => !c.startsWith('svelte-')).slice(0, 2).join('.')
      parts.unshift(e.tagName.toLowerCase() + (cls ? '.' + cls : ''))
    }
    return parts.join(' > ')
  }
  const textOf = el => (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  const add = (rule, el, extra = '') => findings.push({ rule, path: pathOf(el), text: textOf(el), extra })

  const clips = el => {
    const s = getComputedStyle(el)
    return s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.contain.includes('paint')
  }
  /** The part of an element's box that is actually on screen: cut by every clipping ancestor and the viewport. */
  const visibleRect = el => {
    const r = el.getBoundingClientRect()
    let box = { l: r.left, t: r.top, r: r.right, b: r.bottom }
    for (let a = el; a; a = a.parentElement) {
      if (getComputedStyle(a).clipPath !== 'none') return null // screen-reader-only text and other clipped boxes
      if (a === el || !clips(a)) continue
      const c = a.getBoundingClientRect()
      box = { l: Math.max(box.l, c.left), t: Math.max(box.t, c.top), r: Math.min(box.r, c.right), b: Math.min(box.b, c.bottom) }
    }
    box = { l: Math.max(box.l, 0), t: Math.max(box.t, 0), r: Math.min(box.r, vw), b: Math.min(box.b, vh) }
    return box.r - box.l > 1 && box.b - box.t > 1 ? box : null
  }
  // checkVisibility also hides the content of a closed <details>, which keeps its layout boxes, and
  // whatever sits in an ancestor faded out (a page leaving under a task).
  const shown = el => {
    const s = getComputedStyle(el)
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && s.display !== 'none' && Number(s.opacity) > 0.05
  }
  const ownText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
  const inOverlay = el => el.closest('[data-overlay], [role="tooltip"], .tooltip')

  // Only what is in the frontmost layer: an open dialog, else the page.
  const dialogs = [...document.querySelectorAll('dialog[open], [role="dialog"]')].filter(d => d.getBoundingClientRect().width > 0)
  const root = dialogs.at(-1) ?? document.body

  const texts = []
  const drawings = []
  for (const el of root.querySelectorAll('*')) {
    if (!shown(el)) continue
    if (el instanceof SVGSVGElement || el instanceof HTMLCanvasElement) {
      const v = visibleRect(el)
      if (v && !inOverlay(el)) drawings.push({ el, v })
      continue
    }
    if (el instanceof SVGElement || !ownText(el)) continue
    // Text in a transparent ink is a mirror of something drawn (the board's tile titles): not seen.
    if (/^rgba\(.*,\s*0\)$|^transparent$/.test(getComputedStyle(el).color)) continue
    const v = visibleRect(el)
    if (!v) continue
    texts.push({ el, v })
    const s = getComputedStyle(el)
    const scrollsY = s.overflowY === 'auto' || s.overflowY === 'scroll'
    if (s.overflowY !== 'visible' && !scrollsY && el.scrollHeight > el.clientHeight + 2 && s.webkitLineClamp === 'none') add('cut-text', el, `${el.clientHeight}px box for ${el.scrollHeight}px of text`)
    if (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
      let named = false
      for (let a = el, i = 0; a && i < 4; a = a.parentElement, i++) if (a.getAttribute('title') || a.getAttribute('aria-label') || a.dataset.tooltip) named = true
      if (!named) add('no-full-name', el)
    }
  }

  const opaque = el => {
    const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(el).backgroundColor)
    const parts = m ? m[1].split(',').map(Number) : []
    return parts.length === 3 || (parts.length === 4 && parts[3] === 1)
  }
  /** Whether the text sits on an opaque surface that covers where it meets the drawing and does not hold the drawing. */
  const onSurfaceOver = (a, d) => {
    const meet = { l: Math.max(a.v.l, d.v.l), r: Math.min(a.v.r, d.v.r), t: Math.max(a.v.t, d.v.t), b: Math.min(a.v.b, d.v.b) }
    for (let up = a.el.parentElement; up && up !== document.body; up = up.parentElement) {
      if (up.contains(d.el)) return false
      const r = up.getBoundingClientRect()
      if (opaque(up) && r.left <= meet.l && r.right >= meet.r && r.top <= meet.t && r.bottom >= meet.b) return true
    }
    return false
  }
  const hit = (a, b, min) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t)) > min
  for (let i = 0; i < texts.length; i++) {
    const a = texts[i]
    if (inOverlay(a.el)) continue
    for (let j = i + 1; j < texts.length; j++) {
      const b = texts[j]
      if (a.el.contains(b.el) || b.el.contains(a.el) || inOverlay(b.el)) continue
      if (hit(a.v, b.v, 12)) add('overlap', a.el, `with text "${textOf(b.el)}"`)
    }
    // A label drawn in its own row's drawing (a sibling in one small box) is that row's content.
    // A drawing under an opaque surface the text sits on (Prepare's page over the board) is not seen.
    for (const d of drawings) if (!d.el.contains(a.el) && !a.el.contains(d.el) && !a.el.parentElement?.contains(d.el) && hit(a.v, d.v, 12) && !onSurfaceOver(a, d)) add('overlap', a.el, `with a drawing at ${pathOf(d.el)}`)
  }

  for (const sc of root.querySelectorAll('*')) {
    const s = getComputedStyle(sc)
    if (!(s.overflowY === 'auto' || s.overflowY === 'scroll') || sc.scrollHeight <= sc.clientHeight + 1) continue
    const strip = sc.getBoundingClientRect().right - 12
    for (const t of texts) {
      if (!sc.contains(t.el) || inOverlay(t.el)) continue
      // Where the text itself ends: a padded full-width box reaches the strip while its words do not.
      const range = document.createRange()
      range.selectNodeContents(t.el)
      const right = Math.min(t.v.r, range.getBoundingClientRect().right)
      if (right > strip) add('scrollbar', t.el, `${Math.round(right - strip)}px into the thumb strip of ${pathOf(sc)}`)
    }
  }

  const panels = [...root.querySelectorAll('section, aside, [class*="panel"], [class*="card"], [class*="step"]')].filter(p => getComputedStyle(p).overflowX === 'visible')
  for (const p of panels) {
    const pr = p.getBoundingClientRect()
    if (pr.width === 0) continue
    for (const c of p.children) {
      const r = c.getBoundingClientRect()
      if (r.width === 0 || !shown(c)) continue
      const out = Math.max(pr.left - r.left, r.right - pr.right)
      if (out > 2) add('escape', c, `${Math.round(out)}px outside ${pathOf(p)}`)
    }
  }

  // One line per distinct problem.
  const seen = new Set()
  return findings.filter(f => {
    const key = f.rule + f.path + f.extra.replace(/\d+px/g, '')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
