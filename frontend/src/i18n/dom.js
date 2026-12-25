// Shows the page in Bangla by translating its text as React draws it.
//
// React keeps writing English into the page. A MutationObserver sees each change and puts the
// Bangla in its place, in the same text node, so React's own bookkeeping is never disturbed: when
// React later sets a new value, that value is read as the new English and translated again.
// The English each node last had is kept, so switching back restores it without a reload.
//
// A sentence that React draws as several text nodes ("You have ", 3, " guests") is translated as
// one piece, so the Bangla can put the number where Bangla grammar wants it.

const ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt', 'aria-description', 'aria-valuetext', 'label']
// Places whose words are someone's own (a field being typed in) or code, and the switch itself.
const SKIP = 'script, style, textarea, code, pre, [contenteditable=""], [contenteditable="true"], [translate="no"], [data-no-translate]'

export function startDomTranslator(translate, root = document.documentElement) {
  const english = new WeakMap() // text node -> the English React last wrote
  const written = new WeakMap() // text node -> what was written over it
  const englishAttrs = new WeakMap() // element -> { attribute: English }
  const writtenAttrs = new WeakMap()
  const touched = new Set() // every node changed, so stop() can put the English back

  const skipped = (element) => !element || element.closest(SKIP) !== null

  function englishOf(node) {
    const value = node.nodeValue
    if (written.get(node) !== value) {
      english.set(node, value)
      written.delete(node)
    }
    return english.get(node) ?? value
  }

  function write(node, value) {
    if (node.nodeValue === value) return
    written.set(node, value)
    touched.add(node)
    node.nodeValue = value
  }

  function translateChildren(element) {
    if (skipped(element)) return
    const texts = []
    let onlyText = true
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) texts.push(child)
      else if (child.nodeType !== Node.COMMENT_NODE) onlyText = false
    }
    if (texts.length === 0) return
    if (onlyText && texts.length > 1) {
      const whole = texts.map(englishOf).join('')
      const bangla = translate(whole)
      if (bangla !== whole) {
        texts.forEach((node, i) => write(node, i === 0 ? bangla : ''))
        return
      }
    }
    for (const node of texts) write(node, translate(englishOf(node)))
  }

  function translateAttributes(element) {
    if (skipped(element)) return
    for (const name of ATTRIBUTES) {
      if (!element.hasAttribute(name)) continue
      const value = element.getAttribute(name)
      const mine = writtenAttrs.get(element) || {}
      const theirs = englishAttrs.get(element) || {}
      if (mine[name] !== value) { theirs[name] = value; delete mine[name] }
      const bangla = translate(theirs[name] ?? value)
      englishAttrs.set(element, theirs)
      if (bangla !== value) {
        mine[name] = bangla
        writtenAttrs.set(element, mine)
        touched.add(element)
        element.setAttribute(name, bangla)
      }
    }
  }

  function translateTree(element) {
    translateChildren(element)
    translateAttributes(element)
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) => (node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      translateChildren(node)
      translateAttributes(node)
    }
  }

  const observer = new MutationObserver((records) => {
    const parents = new Set()
    const trees = new Set()
    for (const record of records) {
      if (record.type === 'characterData') {
        if (record.target.parentElement) parents.add(record.target.parentElement)
      } else if (record.type === 'attributes') {
        translateAttributes(record.target)
      } else {
        if (record.target.nodeType === Node.ELEMENT_NODE) parents.add(record.target)
        for (const node of record.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) trees.add(node)
        }
      }
    }
    for (const element of parents) if (element.isConnected) translateChildren(element)
    for (const element of trees) if (element.isConnected) translateTree(element)
    // Nodes React has thrown away no longer need their English kept.
    if (touched.size > 4000) for (const node of touched) if (!node.isConnected) touched.delete(node)
  })

  translateTree(root)
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES })

  return function stop() {
    observer.disconnect()
    for (const node of touched) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (written.get(node) === node.nodeValue && english.has(node)) node.nodeValue = english.get(node)
      } else {
        const mine = writtenAttrs.get(node) || {}
        const theirs = englishAttrs.get(node) || {}
        for (const [name, value] of Object.entries(mine)) {
          if (node.getAttribute(name) === value && name in theirs) node.setAttribute(name, theirs[name])
        }
      }
    }
    touched.clear()
  }
}
