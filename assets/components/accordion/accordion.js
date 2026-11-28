export function initAccordion(section, itemSelector, answerSelector) {
  if (!section) return

  const items = [...section.querySelectorAll(itemSelector)]
  const animations = new WeakMap()
  const expanded = new WeakMap(items.map((item) => [item, item.open]))
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  const setExpanded = (item, open) => {
    const answer = item.querySelector(answerSelector)
    const currentHeight = item.open ? answer.getBoundingClientRect().height : 0
    animations.get(item)?.cancel()
    expanded.set(item, open)

    if (open) item.open = true
    if (reducedMotion.matches) {
      item.open = open
      return
    }

    const targetHeight = open ? answer.scrollHeight : 0
    const animation = answer.animate([
      { height: `${currentHeight}px` },
      { height: `${targetHeight}px` }
    ], { duration: 300, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' })

    animations.set(item, animation)
    animation.finished.then(() => {
      if (animations.get(item) !== animation) return
      animations.delete(item)
      if (!open) item.open = false
      animation.cancel()
    }).catch(() => {})
  }

  items.forEach((item) => {
    item.querySelector('summary').addEventListener('click', (event) => {
      event.preventDefault()
      const open = !expanded.get(item)
      if (open) {
        items.forEach((other) => {
          if (other !== item && expanded.get(other)) setExpanded(other, false)
        })
      }
      setExpanded(item, open)
    })
  })
}
