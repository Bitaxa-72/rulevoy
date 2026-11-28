export function initServiceReview(root = document) {
  const form = root.querySelector('.service-review__form')
  if (!form) return

  const file = form.querySelector('.service-review__file')
  const fileLabel = form.querySelector('.service-review__upload-text')
  const status = form.querySelector('.service-review__status')
  file.addEventListener('change', () => {
    fileLabel.textContent = file.files[0]?.name || 'Загрузить файл'
  })
  form.addEventListener('input', () => { status.hidden = true })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    status.hidden = false
  })
}
