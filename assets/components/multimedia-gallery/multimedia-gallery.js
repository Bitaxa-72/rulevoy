import Swiper from 'swiper'
import { Navigation } from 'swiper/modules'

let fancyboxModule

export function initMultimediaGallery(root = document) {
  const section = root.querySelector('.multimedia-gallery')
  if (!section) return

  const viewport = section.querySelector('.multimedia-gallery__viewport')
  const track = section.querySelector('.multimedia-gallery__track')
  const slides = [...track.children]
  const vacancyGallery = section.classList.contains('multimedia-gallery--vacancy')
  const gallery = slides.map((slide) => ({
    src: slide.querySelector('.multimedia-gallery__image').getAttribute('src'),
    caption: slide.querySelector('.multimedia-gallery__image').alt
  }))
  slides.forEach((slide, index) => {
    slide.dataset.galleryIndex = index
    if (!vacancyGallery) {
      const clone = slide.cloneNode(true)
      clone.dataset.carouselClone = ''
      track.append(clone)
    }
  })

  const mountSwiper = (loop) => {
    viewport.classList.add('swiper')
    track.classList.add('swiper-wrapper')
    track.classList.remove('multimedia-gallery__track--static')
    track.querySelectorAll('.multimedia-gallery__slide').forEach((slide) => slide.classList.add('swiper-slide'))
    return new Swiper(viewport, {
      modules: [Navigation],
      slidesPerView: 1,
      spaceBetween: 20,
      loop,
      speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400,
      navigation: {
        prevEl: section.querySelector('.multimedia-gallery__previous'),
        nextEl: section.querySelector('.multimedia-gallery__next')
      },
      breakpoints: { 577: { slidesPerView: 2 }, 1201: { slidesPerView: 4 } }
    })
  }

  if (vacancyGallery) {
    const controls = section.querySelector('.multimedia-gallery__controls')
    let swiper
    const syncCarousel = () => {
      const visible = window.innerWidth <= 576 ? 1 : window.innerWidth <= 1200 ? 2 : 4
      const overflow = slides.length > visible
      controls.classList.toggle('multimedia-gallery__controls--hidden', !overflow)
      if (overflow && !swiper) swiper = mountSwiper(false)
      if (!overflow && swiper) {
        swiper.destroy(true, true)
        swiper = null
        viewport.classList.remove('swiper')
        track.classList.remove('swiper-wrapper')
        slides.forEach((slide) => slide.classList.remove('swiper-slide'))
      }
      track.classList.toggle('multimedia-gallery__track--static', !overflow)
    }
    syncCarousel()
    window.addEventListener('resize', syncCarousel)
  } else {
    mountSwiper(true)
  }

  section.addEventListener('click', async (event) => {
    const trigger = event.target.closest('.multimedia-gallery__visual')
    if (!trigger || !section.contains(trigger)) return
    event.preventDefault()
    const index = Number(trigger.closest('.multimedia-gallery__slide').dataset.galleryIndex)
    fancyboxModule ||= Promise.all([
      import('@fancyapps/ui'),
      import('@fancyapps/ui/dist/fancybox/fancybox.css')
    ]).then(([module]) => module)
    const { Fancybox } = await fancyboxModule
    Fancybox.show(gallery, { startIndex: index })
  })
}
