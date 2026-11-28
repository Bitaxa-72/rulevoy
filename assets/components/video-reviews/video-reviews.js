import Swiper from 'swiper'
import { Navigation } from 'swiper/modules'

export function initVideoReviews(root = document) {
  const section = root.querySelector('.video-reviews')
  if (!section) return

  const viewport = section.querySelector('.video-reviews__viewport')
  const track = section.querySelector('.video-reviews__track')
  const cards = [...track.children]
  if (document.body.dataset.page === 'multimedia') {
    section.classList.add('video-reviews--multimedia')
    section.querySelector('.video-reviews__heading').textContent = 'ВИДЕО'
    section.querySelector('.video-reviews__previous').setAttribute('aria-label', 'Предыдущее видео')
    section.querySelector('.video-reviews__next').setAttribute('aria-label', 'Следующее видео')
    const captions = [
      ['Проточка тормозных дисков ', 'Автосервис «Рулевой»'],
      ['Автосервис «Рулевой» Ижевск'],
      ['Покраска двери Land Rover ', 'в автосервисе «Рулевой»']
    ]
    cards.forEach((card, index) => {
      card.classList.add('video-reviews__card--multimedia')
      const media = document.createElement('div')
      media.className = 'video-reviews__media'
      card.append(media)
      for (const child of [...card.children]) {
        if (child !== media) media.append(child)
      }
      const caption = document.createElement('p')
      caption.className = 'video-reviews__caption'
      captions[index].forEach((line, lineIndex) => {
        if (lineIndex) caption.append(document.createElement('br'))
        caption.append(document.createTextNode(line))
      })
      card.append(caption)
      card.querySelector('.video-reviews__play').setAttribute('aria-label', `${captions[index].join('')}: видео пока недоступно`)
    })
  }
  cards.forEach((card) => {
    const clone = card.cloneNode(true)
    clone.dataset.carouselClone = ''
    track.append(clone)
  })
  viewport.classList.add('swiper')
  track.classList.add('swiper-wrapper')
  track.querySelectorAll('.video-reviews__card').forEach((card) => card.classList.add('swiper-slide'))

  const clearNotices = () => section.querySelectorAll('.video-reviews__notice').forEach((notice) => { notice.hidden = true })
  new Swiper(viewport, {
    modules: [Navigation],
    slidesPerView: 1,
    spaceBetween: 20,
    loop: cards.length > 1,
    speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400,
    navigation: {
      prevEl: section.querySelector('.video-reviews__previous'),
      nextEl: section.querySelector('.video-reviews__next')
    },
    breakpoints: { 761: { slidesPerView: 2 }, 1201: { slidesPerView: 3 } },
    on: { slideChange: clearNotices }
  })
  section.addEventListener('click', (event) => {
    const button = event.target.closest('.video-reviews__play')
    if (!button || !section.contains(button)) return
    clearNotices()
    button.closest('.video-reviews__card').querySelector('.video-reviews__notice').hidden = false
  })
}
