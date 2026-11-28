export function initBlog() {
  const blog = document.querySelector('.blog')
  if (!blog) return

  const filters = [...blog.querySelectorAll('.blog__filter')]
  const cards = [...blog.querySelectorAll('.blog__card')]
  const empty = blog.querySelector('.blog__empty')
  const more = blog.querySelector('.blog__more')
  let category = 'all'
  let expanded = false

  const render = () => {
    const mobile = window.matchMedia('(max-width: 576px)').matches
    const matching = cards.filter((card) => category === 'all' || card.dataset.category === category)
    cards.forEach((card) => {
      const index = matching.indexOf(card)
      card.hidden = index < 0 || (mobile && !expanded && index >= 4)
    })
    empty.hidden = matching.length !== 0
    more.hidden = !mobile || expanded || matching.length <= 4
  }

  filters.forEach((filter) => {
    filter.addEventListener('click', () => {
      category = filter.dataset.category
      expanded = false
      filters.forEach((button) => button.setAttribute('aria-pressed', String(button === filter)))
      render()
    })
  })

  more.addEventListener('click', () => {
    expanded = true
    render()
  })

  blog.addEventListener('click', (event) => {
    if (event.target.closest('[data-placeholder-link]')) event.preventDefault()
  })

  window.addEventListener('resize', render)
  render()
}
