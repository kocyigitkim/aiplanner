;(() => {
  let labels = Object.create(null)
  function text(key, args = {}) {
    const value = Object.hasOwn(labels, key) && typeof labels[key] === 'string' ? labels[key] : key
    return value.replace(/\{(\w+)\}/g, (token, name) => Object.hasOwn(args, name) ? String(args[name]) : token)
  }
  function refresh(root = document) {
    for (const el of root.querySelectorAll('[data-i18n]')) {
      const value = text(el.dataset.i18n)
      if (el.textContent !== value) el.textContent = value
    }
    for (const attr of ['title','aria-label','placeholder']) {
      for (const el of root.querySelectorAll('[data-i18n-' + attr + ']'))
        el.setAttribute(attr, text(el.getAttribute('data-i18n-' + attr)))
    }
  }
  function apply(data) {
    if (data?.type !== 'locale' || !['en','tr','de','es','it','fr'].includes(data.language) ||
        !data.labels || typeof data.labels !== 'object' || Array.isArray(data.labels)) return
    labels = data.labels
    document.documentElement.lang = data.language
    refresh()
    window.dispatchEvent(new Event('pm-language'))
  }
  window.pmI18n = { text, refresh, apply }
  window.addEventListener('message', event => apply(event.data))
})()
