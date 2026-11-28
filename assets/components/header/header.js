export function initHeaderMenu(root = document) {
  const baseUrl = import.meta.env?.BASE_URL || '/'
  const header = root.querySelector('.header')
  const container = root.querySelector('.header__container')
  const button = root.querySelector('.header__menu')
  const icon = root.querySelector('.header__menu-icon')
  const panel = root.querySelector('.mobile-menu')
  const menuContent = panel?.querySelector?.('.mobile-menu__content')
  const searchView = panel?.querySelector?.('.mobile-menu__search-view')
  const searchButton = panel?.querySelector?.('.mobile-menu__search')
  const disclosures = [
    {
      toggle: root.querySelector('.mobile-menu__services-toggle'),
      submenu: root.querySelector('#mobile-services'),
      arrow: root.querySelector('.mobile-menu__services-arrow')
    },
    {
      toggle: root.querySelector('.mobile-menu__jobs-toggle'),
      submenu: root.querySelector('#mobile-jobs'),
      arrow: root.querySelector('.mobile-menu__jobs-arrow')
    }
  ]

  if (!header || !button || !icon || !panel) return

  const setDisclosure = ({ toggle, submenu, arrow }, expanded) => {
    if (!toggle || !submenu) return
    toggle.setAttribute('aria-expanded', String(expanded))
    toggle.classList[expanded ? 'add' : 'remove']('mobile-menu__link--expanded')
    submenu.classList[expanded ? 'remove' : 'add']('mobile-menu__submenu--collapsed')
    arrow?.classList[expanded ? 'add' : 'remove']('mobile-menu__arrow--expanded')
    arrow?.setAttribute('src', `${baseUrl}assets/images/${expanded ? 'mobile-menu/arrow-up.svg' : 'menu/chevron.svg'}`)
  }

  const setOpen = (open) => {
    header.classList[open ? 'add' : 'remove']('header--menu-open')
    container?.classList[open ? 'add' : 'remove']('header__container--menu-open')
    icon.classList[open ? 'add' : 'remove']('header__menu-icon--close')
    panel.classList[open ? 'add' : 'remove']('mobile-menu--open')
    root.body.classList[open ? 'add' : 'remove']('page--menu-open')
    button.setAttribute('aria-expanded', String(open))
    button.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню')
    icon.setAttribute('src', `${baseUrl}assets/images/header/${open ? 'close.svg' : 'menu.svg'}`)
    icon.setAttribute('width', open ? '24.5' : '31')
    icon.setAttribute('height', open ? '23.75' : '21.5')
    panel.inert = !open
    if (open) panel.scrollTop = 0
    if (!open) {
      disclosures.forEach((disclosure) => setDisclosure(disclosure, false))
      if (menuContent) menuContent.hidden = false
      if (searchView) searchView.hidden = true
    }
  }

  button.addEventListener('click', () => {
    setOpen(button.getAttribute('aria-expanded') !== 'true')
  })

  searchButton?.addEventListener('click', () => {
    if (!menuContent || !searchView) return
    menuContent.hidden = true
    searchView.hidden = false
    panel.scrollTop = 0
    searchView.querySelector('input').focus()
  })

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && button.getAttribute('aria-expanded') === 'true') {
      setOpen(false)
      button.focus()
    }
  })

  panel.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setOpen(false))
  })

  for (const disclosure of disclosures) {
    if (!disclosure.toggle || !disclosure.submenu) continue
    disclosure.toggle.addEventListener('click', () => {
      setDisclosure(disclosure, disclosure.toggle.getAttribute('aria-expanded') !== 'true')
    })
  }

  root.defaultView?.matchMedia('(min-width: 1201px)').addEventListener('change', (event) => {
    if (event.matches) setOpen(false)
  })

  setOpen(false)
}
