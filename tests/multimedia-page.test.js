import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('multimedia gallery stays below its heading, responds to navigation and fits mobile widths', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-multimedia-page-'))
  const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } })
  let chrome
  let socket
  try {
    await server.listen()
    chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' })
    let port
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0])
        break
      } catch {
        await pause(50)
      }
    }
    assert.ok(port)
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    socket = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl)
    await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }))
    let nextId = 0
    const pending = new Map()
    socket.addEventListener('message', (event) => {
      const response = JSON.parse(event.data)
      const resolve = pending.get(response.id)
      if (resolve) {
        pending.delete(response.id)
        resolve(response)
      }
    })
    const send = (method, params = {}) => new Promise((resolve) => {
      const id = ++nextId
      pending.set(id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
    const inspect = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}multimedia.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const breadcrumb = document.querySelector('.breadcrumbs')
            const heading = document.querySelector('main h1')
            const gallery = document.querySelector('.multimedia-gallery')
            const works = document.querySelector('.completed-works')
            const videos = document.querySelector('.video-reviews')
            const footer = document.querySelector('.footer')
            if (!breadcrumb || !heading || !footer || document.fonts.status !== 'loaded') return null
            const box = (element) => {
              const rect = element.getBoundingClientRect()
              return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height, right: rect.right }
            }
            return {
              breadcrumb: box(breadcrumb), breadcrumbText: breadcrumb.textContent.trim(),
              home: breadcrumb.querySelector('a')?.getAttribute('href'),
              heading: box(heading), headingText: heading.textContent.trim(),
              headingSize: getComputedStyle(heading).fontSize,
              gallery: gallery ? box(gallery.querySelector('.multimedia-gallery__viewport')) : null,
              slides: gallery ? [...gallery.querySelectorAll('.multimedia-gallery__slide:not([data-carousel-clone])')].map((slide) => ({
                box: box(slide), loaded: slide.querySelector('img')?.complete && slide.querySelector('img')?.naturalWidth > 0
              })) : [],
              controls: gallery ? box(gallery.querySelector('.multimedia-gallery__controls')) : null,
              swiperReady: Boolean(gallery?.querySelector('.multimedia-gallery__viewport')?.swiper),
              works: works ? {
                heading: box(works.querySelector('.completed-works__heading')),
                headingText: works.querySelector('.completed-works__heading')?.textContent.trim(),
                info: box(works.querySelector('.completed-works__info')),
                before: box(works.querySelector('.completed-works__photo--before')),
                after: box(works.querySelector('.completed-works__photo--after')),
                images: [...works.querySelectorAll('.completed-works__image')].map((photo) => ({ src: photo.getAttribute('src'), loaded: photo.complete && photo.naturalWidth > 0 })),
                swiperReady: Boolean(works.querySelector('.completed-works__viewport')?.swiper)
              } : null,
              videos: videos ? {
                section: box(videos), viewport: box(videos.querySelector('.video-reviews__viewport')), track: box(videos.querySelector('.video-reviews__track')),
                heading: box(videos.querySelector('.video-reviews__heading')),
                headingText: videos.querySelector('.video-reviews__heading').textContent.trim(),
                cards: [...videos.querySelectorAll('.video-reviews__card:not([data-carousel-clone])')].map((card) => ({
                  box: box(card), poster: box(card.querySelector('.video-reviews__poster')),
                  play: box(card.querySelector('.video-reviews__play')),
                  caption: box(card.querySelector('.video-reviews__caption')),
                  text: card.querySelector('.video-reviews__caption').textContent.trim(),
                  lineBreaks: card.querySelectorAll('.video-reviews__caption br').length,
                  image: card.querySelector('.video-reviews__image').getAttribute('src')
                })),
                controls: box(videos.querySelector('.video-reviews__controls')),
                swiperReady: Boolean(videos.querySelector('.video-reviews__viewport')?.swiper)
              } : null,
              title: document.title,
              mainSections: document.querySelectorAll('main section').length,
              footer: box(footer),
              links: [
                document.querySelector('.menu__link[href="./multimedia.html"]'),
                document.querySelector('.mobile-menu__link[href="./multimedia.html"]'),
                document.querySelector('.footer__link[href="./multimedia.html"]')
              ].map((link) => link?.textContent.trim()),
              viewport: document.documentElement.clientWidth,
              pageWidth: document.documentElement.scrollWidth
            }
          })()`,
          returnByValue: true
        })
        const result = response.result?.result?.value
        if (result && result.slides.every((slide) => slide.loaded) && result.works?.images.every((photo) => photo.loaded) && result.videos?.swiperReady) return result
        await pause(50)
      }
      assert.fail(`Multimedia page loaded at ${width}px`)
    }
    const desktop = await inspect(1920)
    assert.equal(desktop.breadcrumbText, 'Главная / Мультимедиа')
    assert.equal(desktop.home, './index.html')
    assert.equal(desktop.headingText, 'Мультимедиа')
    assert.match(desktop.title, /Мультимедиа/)
    assert.equal(desktop.mainSections, 3)
    assert.equal(desktop.slides.length, 4)
    assert.ok(desktop.slides.every((slide) => slide.loaded), 'all four Figma photos load')
    assert.ok(desktop.swiperReady, 'Swiper initializes on the gallery')
    assert.ok(Math.abs(desktop.gallery.x - 130) <= 1 && Math.abs(desktop.gallery.y - 383) <= 1)
    assert.ok(Math.abs(desktop.gallery.width - 1660) <= 1)
    assert.ok(Math.abs(desktop.slides[0].box.width - 400) <= 1 && Math.abs(desktop.slides[0].box.height - 364) <= 1)
    assert.ok(desktop.controls.y < desktop.gallery.y, 'desktop arrows are beside the heading')
    assert.equal(desktop.works.headingText, 'ВЫПОЛНЕННЫЕ РАБОТЫ')
    assert.equal(desktop.works.heading.x, 130)
    assert.ok(Math.abs(desktop.works.heading.y - 867) <= 1)
    assert.deepEqual([desktop.works.info.x, desktop.works.info.width, desktop.works.before.x, desktop.works.before.width, desktop.works.after.x], [130, 538, 690, 540, 1250])
    assert.deepEqual(desktop.works.images.map((photo) => photo.src), ['/assets/images/completed-works/before-desktop.png', '/assets/images/completed-works/after-desktop.png'])
    assert.ok(desktop.works.images.every((photo) => photo.loaded), 'both completed-work photos load')
    assert.ok(desktop.works.swiperReady, 'existing completed-works carousel initializes')
    assert.equal(desktop.videos.headingText, 'ВИДЕО')
    assert.equal(desktop.videos.cards.length, 3)
    assert.ok(Math.abs(desktop.videos.heading.y - 1438) <= 1)
    assert.ok(Math.abs(desktop.videos.cards[0].poster.width - 525) <= 1)
    assert.ok(Math.abs(desktop.videos.cards[0].poster.height - 294) <= 1)
    assert.ok(Math.abs(desktop.videos.cards[0].play.x - 360) <= 1)
    assert.ok(Math.abs(desktop.videos.cards[0].play.y - (desktop.videos.cards[0].box.y + (309 - 80) / 2)) <= 1)
    assert.deepEqual(desktop.videos.cards.map((card) => card.image), [1, 2, 3].map((index) => `/assets/images/video-reviews/review-${index}.jpg`))
    assert.deepEqual(desktop.videos.cards.map((card) => card.text), [
      'Проточка тормозных дисков Автосервис «Рулевой»',
      'Автосервис «Рулевой» Ижевск',
      'Покраска двери Land Rover в автосервисе «Рулевой»'
    ])
    assert.deepEqual(desktop.videos.cards.map((card) => card.lineBreaks), [1, 0, 1])
    assert.equal(desktop.videos.cards[0].caption.width, 525)
    assert.ok(desktop.videos.swiperReady)
    assert.ok(desktop.videos.controls.y < desktop.videos.cards[0].box.y)
    assert.ok(desktop.footer.y >= desktop.videos.cards[0].box.y + desktop.videos.cards[0].box.height, JSON.stringify({ footer: desktop.footer, videos: desktop.videos }))
    assert.deepEqual(desktop.links, ['Мультимедиа', 'Мультимедиа', 'Мультимедиа'])
    assert.ok(Math.abs(desktop.breadcrumb.x - 131) <= 1 && Math.abs(desktop.breadcrumb.y - 207) <= 1)
    assert.ok(Math.abs(desktop.heading.x - 130) <= 1 && Math.abs(desktop.heading.y - 277) <= 1)
    assert.equal(desktop.headingSize, '52px')
    for (const width of [1200, 768, 417, 320]) {
      const layout = await inspect(width)
      assert.ok(layout.pageWidth <= layout.viewport, `${width}px horizontal overflow: ${JSON.stringify(layout)}`)
      assert.ok(layout.heading.y >= layout.breadcrumb.y + layout.breadcrumb.height, `${width}px heading overlaps breadcrumb`)
      assert.ok(layout.heading.right <= width, `${width}px heading exceeds viewport`)
      assert.ok(layout.footer.y >= layout.videos.cards[0].box.y + layout.videos.cards[0].box.height, `${width}px footer overlaps videos`)
      assert.equal(layout.mainSections, 3)
      assert.ok(layout.gallery.x >= 0 && layout.gallery.right <= width, `${width}px gallery exceeds viewport`)
      assert.ok(layout.works.heading.y >= layout.gallery.y + layout.gallery.height, `${width}px works overlaps gallery`)
      assert.ok(layout.videos.heading.y >= layout.works.after.y + layout.works.after.height, `${width}px videos overlap works`)
      assert.ok(layout.videos.cards[0].box.right <= width, `${width}px video card exceeds viewport`)
    }
    const mobile = await inspect(417)
    assert.equal(mobile.heading.x, 20)
    assert.equal(mobile.heading.y, 126)
    assert.equal(mobile.headingSize, '36px')
    assert.equal(mobile.gallery.x, 20)
    assert.equal(mobile.gallery.width, mobile.viewport - 40)
    assert.ok(Math.abs(mobile.slides[0].box.width - (mobile.viewport - 40)) <= 1)
    assert.ok(mobile.controls.y >= mobile.gallery.y + mobile.slides[0].box.height + 18)
    assert.equal(mobile.works.heading.x, 20)
    assert.ok(mobile.works.info.y > mobile.works.heading.y)
    assert.ok(mobile.works.before.y > mobile.works.info.y)
    assert.ok(mobile.works.after.y > mobile.works.before.y)
    assert.equal(mobile.videos.heading.x, 20)
    assert.equal(mobile.videos.cards[0].poster.width, mobile.viewport - 56)
    assert.ok(Math.abs(mobile.videos.cards[0].poster.height - 233) <= 1)
    assert.ok(Math.abs(mobile.videos.cards[0].play.x - (mobile.videos.cards[0].box.x + (mobile.videos.cards[0].box.width - 60) / 2)) <= 1)
    assert.ok(Math.abs(mobile.videos.cards[0].play.y - (mobile.videos.cards[0].box.y + (249 - 60) / 2)) <= 1)
    assert.ok(Math.abs(mobile.videos.cards[0].caption.y - (mobile.videos.cards[0].box.y + 265)) <= 1)
    assert.equal(mobile.videos.cards[0].caption.width, 312)
    assert.ok(Math.abs(mobile.videos.controls.y - (mobile.videos.cards[0].caption.y + mobile.videos.cards[0].caption.height + 20)) <= 1)
    const videoBefore = await send('Runtime.evaluate', { expression: "document.querySelector('.video-reviews__viewport').swiper.realIndex", returnByValue: true })
    await send('Runtime.evaluate', { expression: "document.querySelector('.video-reviews__next').click()" })
    const videoAfter = await send('Runtime.evaluate', { expression: "document.querySelector('.video-reviews__viewport').swiper.realIndex", returnByValue: true })
    assert.notEqual(videoAfter.result.result.value, videoBefore.result.result.value, 'video arrow changes the active slide')
    const before = await send('Runtime.evaluate', { expression: "document.querySelector('.multimedia-gallery__viewport').swiper.realIndex", returnByValue: true })
    await send('Runtime.evaluate', { expression: "document.querySelector('.multimedia-gallery__next').click()" })
    const after = await send('Runtime.evaluate', { expression: "document.querySelector('.multimedia-gallery__viewport').swiper.realIndex", returnByValue: true })
    assert.notEqual(after.result.result.value, before.result.result.value, 'next arrow changes the active slide')
    const trigger = await send('Runtime.evaluate', { expression: "Boolean(document.querySelector('.multimedia-gallery__slide.swiper-slide-active .multimedia-gallery__visual'))", returnByValue: true })
    assert.equal(trigger.result.result.value, true, 'active gallery photo can be opened')
    await send('Runtime.evaluate', { expression: "document.querySelector('.multimedia-gallery__slide.swiper-slide-active .multimedia-gallery__visual').click()" })
    let fancybox
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const response = await send('Runtime.evaluate', {
        expression: "(() => { const box = document.querySelector('.fancybox__container'); return box ? { pages: box.querySelector('[data-fancybox-pages]')?.textContent.trim(), page: box.querySelector('[data-fancybox-page]')?.textContent.trim() } : null })()",
        returnByValue: true
      })
      fancybox = response.result?.result?.value
      if (fancybox?.pages) break
      await pause(50)
    }
    assert.deepEqual(fancybox, { pages: '4', page: '2' }, 'Fancybox opens all four photos at the selected one')
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
