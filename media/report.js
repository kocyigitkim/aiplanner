const q = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)]
const api = acquireVsCodeApi()
all('[data-action]').forEach((b) => (b.onclick = () => api.postMessage(b.dataset.action)))
const notes = all('.stage').map((b) => b.dataset.note)
let timer
function show(n, play = false) {
  clearTimeout(timer)
  all('.stage').forEach((b, i) => b.setAttribute('aria-pressed', i === n))
  all('.track').forEach((b, i) => b.classList.toggle('go', i === n - 1))
  q('.caption').textContent = ['No entries.', 'Select History to see the evidence.'].includes(notes[n])
    ? (window.pmI18n?.text(notes[n]) ?? notes[n]) : notes[n]
  if (play && n < 2) timer = setTimeout(() => show(n + 1, true), 1250)
}
all('.stage').forEach((b, i) => (b.onclick = () => show(i)))
q('#replay').onclick = () => show(0, true)
show(1)
all('nav button').forEach(
  (b, i) =>
    (b.onclick = () => {
      clearTimeout(timer)
      all('nav button').forEach((t, j) => t.setAttribute('aria-pressed', i === j))
      all('#pages > *').forEach((p, j) => (p.hidden = j !== i))
    }),
)

const reportLabels = new WeakMap()
function localizeReport() {
  if (!window.pmI18n) return
  const active = all('.stage').findIndex(b=>b.getAttribute('aria-pressed')==='true')
  if (active >= 0 && ['No entries.', 'Select History to see the evidence.'].includes(notes[active]))
    q('.caption').textContent = window.pmI18n.text(notes[active])
  for (const item of all('nav button,h2,.crumb b,header small,[data-action=switch],.copy p > b,.info,[data-risk],.stage,#replay,[data-action=actions],[data-action=text],.tag')) {
    for (const child of item.childNodes) {
      if (child.nodeType !== 3) continue
      if (!reportLabels.has(child)) reportLabels.set(child,child.nodeValue)
      child.nodeValue = reportLabels.get(child).replace(/^([✓×↻▱\s]*)(.*?)(\s*)$/, (_,a,k,b)=>{
        const t = window.pmI18n.text
        if (item.matches('[data-action=switch]')) return a+t(k.replace(/ ↗$/, ''))+' ↗'+b
        if (item.matches('header small')) {
          return a+k.split(' · ').map(part=>part.replace(/^(.*?)( \d+)?$/,(_,key,n)=>t(key)+(n || ''))).join(' · ')+b
        }
        return a+t(k)+b
      })
    }
  }
}
window.addEventListener('pm-language',localizeReport)
localizeReport()
if (window.pmI18n) api.postMessage('localeReady')
