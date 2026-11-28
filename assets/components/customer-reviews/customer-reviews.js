import Swiper from 'swiper'
import { Navigation } from 'swiper/modules'

export function initCustomerReviews(root = document) {
  const section = root.querySelector('.customer-reviews')
  if (!section) return

  const viewport = section.querySelector('.customer-reviews__viewport')
  const track = section.querySelector('.customer-reviews__track')
  const cards = [...track.children]
  cards.forEach((card) => {
    const clone = card.cloneNode(true)
    clone.dataset.carouselClone = ''
    track.append(clone)
  })
  viewport.classList.add('swiper')
  track.classList.add('swiper-wrapper')
  track.querySelectorAll('.customer-reviews__card').forEach((card) => card.classList.add('swiper-slide'))

  const updateHeight = () => {
    track.style.removeProperty('--customer-review-height')
    const height = Math.ceil(Math.max(...[...track.children].map((card) => card.getBoundingClientRect().height)))
    track.style.setProperty('--customer-review-height', `${height}px`)
  }
  new Swiper(viewport, {
    modules: [Navigation],
    slidesPerView: 1,
    spaceBetween: 20,
    loop: cards.length > 1,
    speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400,
    navigation: {
      prevEl: section.querySelector('.customer-reviews__previous'),
      nextEl: section.querySelector('.customer-reviews__next')
    },
    breakpoints: { 761: { slidesPerView: 2 }, 1201: { slidesPerView: 3 }, 1501: { slidesPerView: 4 } }
  })
  window.addEventListener('resize', updateHeight)
  document.fonts.ready.then(updateHeight)
  updateHeight()
}
