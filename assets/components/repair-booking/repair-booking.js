export function initRepairBooking(root = document) {
  const form = root.querySelector('.repair-booking__form')
  if (!form) return

  const file = form.querySelector('.repair-booking__file')
  const fileLabel = form.querySelector('.repair-booking__upload-text')
  const status = form.querySelector('.repair-booking__status')

  file.addEventListener('change', () => {
    fileLabel.textContent = file.files[0]?.name || 'Загрузить файл'
  })
  form.addEventListener('input', () => { status.hidden = true })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    status.hidden = false
  })
}
