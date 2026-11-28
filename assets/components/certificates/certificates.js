import Swiper from 'swiper'
import { Navigation } from 'swiper/modules'

let fancyboxModule

export function initCertificates(root = document) {
  const section = root.querySelector('.certificates')
  if (!section) return

  const viewport = section.querySelector('.certificates__viewport')
  const track = section.querySelector('.certificates__track')
  const cards = [...track.children]
  const gallery = cards.map((card) => ({
    src: card.querySelector('.certificates__image').getAttribute('src'),
    caption: card.querySelector('.certificates__caption').textContent.trim()
  }))

  cards.forEach((card, index) => {
    card.dataset.galleryIndex = index
    const clone = card.cloneNode(true)
    clone.dataset.carouselClone = ''
    track.append(clone)
  })

  viewport.classList.add('swiper')
  track.classList.add('swiper-wrapper')
  track.querySelectorAll('.certificates__card').forEach((card) => card.classList.add('swiper-slide'))

  new Swiper(viewport, {
    modules: [Navigation],
    slidesPerView: 'auto',
    spaceBetween: 20,
    loop: true,
    speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400,
    navigation: {
      prevEl: section.querySelector('.certificates__previous'),
      nextEl: section.querySelector('.certificates__next')
    },
    breakpoints: { 0: { spaceBetween: 22 }, 577: { spaceBetween: 20 } }
  })

  section.addEventListener('click', async (event) => {
    const trigger = event.target.closest('.certificates__visual')
    if (!trigger || !section.contains(trigger)) return
    event.preventDefault()
    const index = Number(trigger.closest('.certificates__card').dataset.galleryIndex)
    fancyboxModule ||= Promise.all([
      import('@fancyapps/ui'),
      import('@fancyapps/ui/dist/fancybox/fancybox.css')
    ]).then(([module]) => module)
    const { Fancybox } = await fancyboxModule
    Fancybox.show(gallery, { startIndex: index })
  })
}
