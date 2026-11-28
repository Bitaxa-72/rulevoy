import Swiper from 'swiper'
import { Navigation } from 'swiper/modules'

export function initServiceCards(root = document) {
  const section = root.querySelector('.service-cards')
  if (!section) return

  const viewport = section.querySelector('.service-cards__viewport')
  const track = section.querySelector('.service-cards__track')
  const cards = [...track.children]
  viewport.classList.add('swiper')
  track.classList.add('swiper-wrapper')
  cards.forEach((card) => card.classList.add('swiper-slide'))

  const controls = section.querySelector('.service-cards__controls')
  const updateControls = () => {
    const visible = Number(getComputedStyle(section).getPropertyValue('--visible-cards'))
    controls.classList.toggle('service-cards__controls--visible', track.children.length > visible)
  }
  new Swiper(viewport, {
    modules: [Navigation],
    slidesPerView: 1,
    spaceBetween: 20,
    rewind: true,
    speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400,
    observer: true,
    on: { observerUpdate: updateControls },
    navigation: {
      prevEl: section.querySelector('.service-cards__previous'),
      nextEl: section.querySelector('.service-cards__next')
    },
    breakpoints: { 700: { slidesPerView: 2 }, 1000: { slidesPerView: 3 }, 1450: { slidesPerView: 4 } }
  })
  window.addEventListener('resize', updateControls)
  updateControls()
}
