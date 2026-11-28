import Swiper from 'swiper'
import { Navigation } from 'swiper/modules'

export function initEquipment(root = document) {
  const section = root.querySelector('.equipment')
  if (!section) return

  const viewport = section.querySelector('.equipment__viewport')
  const track = section.querySelector('.equipment__track')
  const cards = [...track.children]
  if (cards.length > 1) cards.forEach((card) => {
    const clone = card.cloneNode(true)
    clone.dataset.carouselClone = ''
    track.append(clone)
  })
  viewport.classList.add('swiper')
  track.classList.add('swiper-wrapper')
  track.querySelectorAll('.equipment__card').forEach((card) => card.classList.add('swiper-slide'))

  new Swiper(viewport, {
    modules: [Navigation],
    slidesPerView: 1,
    spaceBetween: 20,
    loop: cards.length > 1,
    speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400,
    navigation: {
      prevEl: section.querySelector('.equipment__previous'),
      nextEl: section.querySelector('.equipment__next')
    },
    breakpoints: { 577: { slidesPerView: 2 }, 1201: { slidesPerView: 4 } }
  })
}
