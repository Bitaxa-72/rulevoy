export function injectComponents(components, root = document) {
  const placeholders = root.querySelectorAll('[data-component]')
  const baseUrl = import.meta.env?.BASE_URL || '/'

  placeholders.forEach((placeholder) => {
    const name = placeholder.dataset.component
    const template = components[name]

    if (!template) {
      throw new Error(`Компонент «${name}» не зарегистрирован`)
    }

    placeholder.outerHTML = template.trim().replaceAll('="/assets/', `="${baseUrl}assets/`)
  })
}
