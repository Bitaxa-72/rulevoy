import Swiper from 'swiper'
import { Navigation } from 'swiper/modules'

export function initCompletedWorks(root = document) {
  const section = root.querySelector('.completed-works')
  if (!section) return

  const viewport = section.querySelector('.completed-works__viewport')
  const track = section.querySelector('.completed-works__track')
  viewport.classList.add('swiper')
  track.classList.add('swiper-wrapper')
  track.querySelectorAll('.completed-works__slide').forEach((slide) => slide.classList.add('swiper-slide'))

  new Swiper(viewport, {
    modules: [Navigation],
    slidesPerView: 1,
    speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400,
    rewind: true,
    observer: true,
    navigation: {
      prevEl: section.querySelector('.completed-works__previous'),
      nextEl: section.querySelector('.completed-works__next')
    }
  })
}
