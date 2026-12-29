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
  q('.caption').textContent = notes[n]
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
