export function initVacancies(root = document) {
  const section = root.querySelector('.vacancies')
  const sectionForm = section?.querySelector('.vacancies__form')

  if (sectionForm) {
    const select = sectionForm.querySelector('.vacancies__select')
    section.querySelectorAll('button.vacancies__more').forEach((button) => {
      button.addEventListener('click', () => {
        select.value = button.dataset.vacancy
        sectionForm.scrollIntoView({ block: 'start' })
        select.focus({ preventScroll: true })
      })
    })
  }

  root.querySelectorAll('.vacancies__form').forEach((form) => {
    const file = form.querySelector('.vacancies__file')
    const fileLabel = form.querySelector('.vacancies__upload-text')
    const status = form.querySelector('.vacancies__status')

    file.addEventListener('change', () => {
      fileLabel.textContent = file.files[0]?.name || 'Загрузить файл'
    })
    form.addEventListener('input', () => { status.hidden = true })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      status.hidden = false
    })
  })
}
