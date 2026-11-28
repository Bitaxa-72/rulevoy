export function initDesktopMenu(root = document) {
  const menu = root.querySelector('.menu')
  if (!menu) return

  const dropdowns = [...menu.querySelectorAll('.menu__item--dropdown')].map((item) => ({
    item,
    trigger: item.querySelector('.menu__link'),
    submenu: item.querySelector('.menu__submenu'),
    whiteArrow: item.querySelector('.menu__arrow-icon--white'),
    limeArrow: item.querySelector('.menu__arrow-icon--lime')
  }))

  const setOpen = (dropdown, open) => {
    dropdown.item.classList.toggle('menu__item--open', open)
    dropdown.submenu.classList.toggle('menu__submenu--open', open)
    dropdown.submenu.inert = !open
    dropdown.trigger.setAttribute('aria-expanded', String(open))
    dropdown.whiteArrow.classList.toggle('menu__arrow-icon--hidden', open)
    dropdown.limeArrow.classList.toggle('menu__arrow-icon--visible', open)
  }

  const open = (active) => {
    dropdowns.forEach((dropdown) => setOpen(dropdown, dropdown === active))
  }

  dropdowns.forEach((dropdown) => {
    dropdown.item.addEventListener('mouseenter', () => open(dropdown))
    dropdown.item.addEventListener('mouseleave', () => {
      if (!dropdown.item.contains(root.activeElement)) setOpen(dropdown, false)
    })
    dropdown.item.addEventListener('focusin', () => open(dropdown))
    dropdown.item.addEventListener('focusout', (event) => {
      if (!dropdown.item.contains(event.relatedTarget)) setOpen(dropdown, false)
    })
  })

  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    const active = dropdowns.find((dropdown) => dropdown.trigger.getAttribute('aria-expanded') === 'true')
    if (!active) return
    active.trigger.focus()
    setOpen(active, false)
  })

  root.defaultView?.matchMedia('(max-width: 1200px)').addEventListener('change', (event) => {
    if (event.matches) dropdowns.forEach((dropdown) => setOpen(dropdown, false))
  })

  dropdowns.forEach((dropdown) => setOpen(dropdown, false))
}
