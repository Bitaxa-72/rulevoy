import { lockDialogScroll, unlockDialogScroll } from '../dialog-scroll.js'

export function initSiteSearch(root = document) {
  const dialog = root.querySelector('.site-search')
  const trigger = root.querySelector('.menu__search')
  const close = dialog?.querySelector('.site-search__close')
  if (!dialog || !trigger || !close) return

  const open = () => {
    lockDialogScroll(root)
    dialog.showModal()
    trigger.setAttribute('aria-expanded', 'true')
    dialog.querySelector('.site-search__field').focus()
  }

  trigger.addEventListener('click', open)
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close()
  })
  dialog.addEventListener('close', () => {
    unlockDialogScroll(root)
    trigger.setAttribute('aria-expanded', 'false')
    trigger.focus({ preventScroll: true })
  })

  for (const form of root.querySelectorAll('.site-search__form, .mobile-menu__search-form')) {
    const notice = form.querySelector('[role="status"]')
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      notice.hidden = false
    })
    form.querySelector('input').addEventListener('input', () => { notice.hidden = true })
  }
}
