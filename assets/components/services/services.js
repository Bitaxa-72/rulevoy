export function initServices(root = document) {
  const section = root.querySelector('.services')
  if (!section) return

  const tabs = [...section.querySelectorAll('.services__tab')]
  const panels = [...section.querySelectorAll('.services__panel')]
  const items = [...section.querySelectorAll('.services__item')]

  const select = (index) => {
    tabs.forEach((item, itemIndex) => {
      const active = itemIndex === index
      item.classList.toggle('services__tab--active', active)
      item.setAttribute('aria-expanded', String(active))
      panels[itemIndex].classList.toggle('services__panel--active', active)
      panels[itemIndex].hidden = !active
    })
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      select(index)
      if (window.matchMedia('(max-width: 900px)').matches) {
        const headerHeight = root.querySelector('.header')?.offsetHeight ?? 0
        window.scrollTo(0, window.scrollY + tab.getBoundingClientRect().top - headerHeight - 16)
      }
    })
  })

  const openFromHash = () => {
    const index = items.findIndex((item) => `#${item.id}` === window.location.hash)
    if (index < 0) return
    select(index)
    window.requestAnimationFrame(() => {
      const headerHeight = window.matchMedia('(max-width: 1200px)').matches ? root.querySelector('.header')?.offsetHeight ?? 0 : 0
      window.scrollTo(0, window.scrollY + items[index].getBoundingClientRect().top - headerHeight - 16)
    })
  }

  window.addEventListener('hashchange', openFromHash)
  openFromHash()
}
