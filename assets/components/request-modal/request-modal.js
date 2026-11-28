import { lockDialogScroll, unlockDialogScroll } from '../dialog-scroll.js'

export function initRequestModal(root = document) {
  const dialog = root.querySelector('.request-modal')
  if (!dialog) return

  let trigger
  const open = (event) => {
    event.preventDefault()
    trigger = event.currentTarget
    lockDialogScroll(root)
    dialog.showModal()
    dialog.querySelector('.request-modal__field').focus()
  }

  root.querySelectorAll('.header__button--request, .mobile-menu__button--request, .service-cards__action').forEach((button) => {
    button.addEventListener('click', open)
  })

  dialog.querySelector('.request-modal__close').addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close()
  })
  dialog.addEventListener('close', () => {
    unlockDialogScroll(root)
    trigger?.focus({ preventScroll: true })
  })

  const form = dialog.querySelector('.request-modal__form')
  const status = dialog.querySelector('.request-modal__status')
  const file = dialog.querySelector('.request-modal__file')
  const fileLabel = dialog.querySelector('.request-modal__upload-text')
  file.addEventListener('change', () => {
    fileLabel.textContent = file.files[0]?.name || 'Загрузить файл'
  })
  form.addEventListener('input', () => { status.hidden = true })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    status.hidden = false
  })
}
