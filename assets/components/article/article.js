import Swiper from 'swiper'
import { Navigation } from 'swiper/modules'

export function initArticle() {
  const article = document.querySelector('.article')
  if (!article) return

  const headings = [...article.querySelectorAll('.article__section h2')]
  const contents = article.querySelector('.article__toc-list')
  headings.forEach((heading, index) => {
    heading.id ||= `article-section-${index + 1}`
    const item = document.createElement('li')
    const link = document.createElement('a')
    link.href = `#${heading.id}`
    link.textContent = heading.textContent.trim()
    item.append(link)
    contents.append(item)
  })

  const url = encodeURIComponent(location.href.split('#')[0])
  const title = encodeURIComponent(document.querySelector('h1').textContent.trim())
  const targets = {
    vk: `https://vk.com/share.php?url=${url}`,
    telegram: `https://t.me/share/url?url=${url}&text=${title}`,
    ok: `https://connect.ok.ru/offer?url=${url}&title=${title}`,
    whatsapp: `https://api.whatsapp.com/send?text=${title}%20${url}`,
    viber: `viber://forward?text=${title}%20${url}`
  }
  article.querySelectorAll('[data-share]').forEach((link) => {
    link.href = targets[link.dataset.share]
  })
  article.querySelector('.article__share-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(location.href.split('#')[0])
    } catch {
      const selection = document.createElement('textarea')
      selection.value = location.href.split('#')[0]
      document.body.append(selection)
      selection.select()
      document.execCommand('copy')
      selection.remove()
    }
  })

  const related = document.querySelector('.article-related')
  related.addEventListener('click', (event) => {
    if (event.target.closest('[data-placeholder-link]')) event.preventDefault()
  })
  const viewport = related.querySelector('.article-related__viewport')
  const track = related.querySelector('.article-related__track')
  const cards = [...related.querySelectorAll('.blog__card')]
  let swiper
  const sync = () => {
    if (window.matchMedia('(max-width: 576px)').matches && !swiper) {
      viewport.classList.add('swiper')
      track.classList.add('swiper-wrapper')
      cards.forEach((card) => card.classList.add('swiper-slide'))
      swiper = new Swiper(viewport, {
        modules: [Navigation],
        slidesPerView: 1,
        spaceBetween: 20,
        speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400,
        navigation: {
          prevEl: related.querySelector('.article-related__previous'),
          nextEl: related.querySelector('.article-related__next')
        }
      })
    } else if (!window.matchMedia('(max-width: 576px)').matches && swiper) {
      swiper.destroy(true, true)
      swiper = null
      viewport.classList.remove('swiper')
      track.classList.remove('swiper-wrapper')
      cards.forEach((card) => card.classList.remove('swiper-slide'))
    }
  }
  sync()
  window.addEventListener('resize', sync)
}
