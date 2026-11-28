import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('master vacancy details and response form follow desktop and mobile flow without overflow', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-vacancy-master-'))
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
    for (const width of [1920, 1440, 768, 577, 402, 320]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width <= 576 })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}vacancy-master.html` })
      let result
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const crumbs = document.querySelector('main .breadcrumbs')
            const heading = document.querySelector('main h1')
            const footer = document.querySelector('.footer')
            const section = document.querySelector('.vacancy-detail')
            const card = section?.querySelector('.vacancy-detail__card')
            const form = section?.querySelector('.vacancies__form')
            const gallery = document.querySelector('.multimedia-gallery')
            if (!crumbs || !heading || !footer || !card || !form || !gallery || document.fonts.status !== 'loaded') return null
            const rect = (element) => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, right: r.right, height: r.height } }
            return {
              title: document.title,
              heading: heading.textContent.trim(),
              headingRect: rect(heading),
              crumbsRect: rect(crumbs),
              links: [...crumbs.querySelectorAll('a')].map((link) => link.getAttribute('href')),
              current: crumbs.querySelector('[aria-current="page"]')?.textContent.trim(),
              sections: document.querySelectorAll('main section').length,
              sectionRect: rect(section),
              cardRect: rect(card),
              formRect: rect(form),
              galleryRect: rect(gallery.querySelector('.multimedia-gallery__viewport')),
              gallerySlides: [...gallery.querySelectorAll('.multimedia-gallery__slide:not([data-carousel-clone])')].map(rect),
              galleryImages: [...gallery.querySelectorAll('.multimedia-gallery__slide:not([data-carousel-clone]) .multimedia-gallery__image')].map((image) => ({ src: image.getAttribute('src'), loaded: image.complete && image.naturalWidth > 0 })),
              galleryImageFits: [...gallery.querySelectorAll('.multimedia-gallery__slide:not([data-carousel-clone]) .multimedia-gallery__image')].map((image) => getComputedStyle(image).objectFit),
              galleryControlsVisible: getComputedStyle(gallery.querySelector('.multimedia-gallery__controls')).display !== 'none',
              gallerySwiperReady: Boolean(gallery.querySelector('.multimedia-gallery__viewport').swiper),
              groupRects: [...card.querySelectorAll('.vacancy-detail__group, .vacancy-detail__contact')].map(rect),
              listCounts: [...card.querySelectorAll('.vacancy-detail__list')].map((list) => list.children.length),
              contactLinks: [...card.querySelectorAll('.vacancy-detail__contact a')].map((link) => link.getAttribute('href')),
              formFields: [...form.querySelectorAll('input, select')].map((field) => field.name),
              shell: ['.header', '.menu', '.footer'].every((selector) => Boolean(document.querySelector(selector))),
              footerY: rect(footer).y,
              viewport: document.documentElement.clientWidth,
              pageWidth: document.documentElement.scrollWidth
            }
          })()`,
          returnByValue: true
        })
        result = response.result?.result?.value
        if (result && result.galleryImages.every((image) => image.loaded)) break
        await pause(50)
      }
      assert.ok(result, `Vacancy page did not load at ${width}px`)
      assert.match(result.title, /Мастер-приёмщик СТО/)
      assert.equal(result.heading, 'Мастер-приёмщик СТО')
      assert.deepEqual(result.links, ['./index.html', './about.html#jobs'])
      assert.equal(result.current, '/ Мастер-приёмщик СТО')
      assert.equal(result.sections, 2)
      assert.equal(result.galleryImages.length, 4)
      assert.deepEqual(result.galleryImageFits, ['cover', 'cover', 'cover', 'cover'])
      assert.deepEqual(result.galleryImages.map((image) => image.src), [
        '/assets/images/multimedia/frame-14.png',
        '/assets/images/vacancy-gallery/frame-15.png',
        '/assets/images/vacancy-gallery/frame-17.png',
        '/assets/images/vacancy-gallery/frame-18.png'
      ])
      assert.deepEqual(result.listCounts, [5, 3, 7])
      assert.deepEqual(result.contactLinks, ['tel:+79124431610', 'mailto:hr@bratskiy.ru'])
      assert.deepEqual(result.formFields, ['name', 'phone', 'vacancy', 'email', 'attachment', 'consent'])
      assert.equal(result.shell, true)
      assert.ok(result.pageWidth <= result.viewport, JSON.stringify(result))
      assert.ok(result.headingRect.right <= result.viewport, JSON.stringify(result))
      assert.ok(result.sectionRect.y > result.headingRect.y + result.headingRect.height, JSON.stringify(result))
      assert.ok(result.galleryRect.y >= result.sectionRect.y + result.sectionRect.height, JSON.stringify(result))
      assert.ok(result.footerY > result.galleryRect.y + result.galleryRect.height, JSON.stringify(result))
      if (width === 1920) {
        assert.equal(result.crumbsRect.x, 131)
        assert.ok(Math.abs(result.crumbsRect.y - 207) <= 1)
        assert.equal(result.headingRect.x, 130)
        assert.ok(Math.abs(result.headingRect.y - 277) <= 1)
        assert.equal(result.cardRect.x, 130)
        assert.equal(result.cardRect.right, 1090)
        assert.equal(result.formRect.x, 1110)
        assert.ok(Math.abs(result.cardRect.height - 1178) <= 2, JSON.stringify(result))
        assert.equal(result.galleryRect.x, 130)
        assert.ok(Math.abs(result.galleryRect.y - 1681) <= 2, JSON.stringify(result))
        assert.ok(result.gallerySlides.every((slide) => Math.abs(slide.right - slide.x - 400) <= 1 && Math.abs(slide.height - 364) <= 1), JSON.stringify(result))
        assert.equal(result.galleryControlsVisible, false)
        assert.equal(result.gallerySwiperReady, false)
        const submit = await send('Runtime.evaluate', {
          expression: `(() => {
            const form = document.querySelector('.vacancy-detail .vacancies__form')
            const event = new Event('submit', { bubbles: true, cancelable: true })
            form.dispatchEvent(event)
            return { prevented: event.defaultPrevented, statusVisible: !form.querySelector('.vacancies__status').hidden }
          })()`,
          returnByValue: true
        })
        assert.deepEqual(submit.result?.result?.value, { prevented: true, statusVisible: true })
        const extraPhoto = await send('Runtime.evaluate', {
          expression: `(async () => {
            const host = document.createElement('div')
            const gallery = document.querySelector('.multimedia-gallery').cloneNode(true)
            const track = gallery.querySelector('.multimedia-gallery__track')
            track.append(track.firstElementChild.cloneNode(true))
            host.append(gallery)
            document.body.append(host)
            const { initMultimediaGallery } = await import('/assets/components/multimedia-gallery/multimedia-gallery.js')
            initMultimediaGallery(host)
            const swiper = gallery.querySelector('.multimedia-gallery__viewport').swiper
            const controlsVisible = getComputedStyle(gallery.querySelector('.multimedia-gallery__controls')).display !== 'none'
            const before = swiper?.realIndex
            gallery.querySelector('.multimedia-gallery__next').click()
            const after = swiper?.realIndex
            host.remove()
            return { controlsVisible, swiperReady: Boolean(swiper), before, after }
          })()`,
          awaitPromise: true,
          returnByValue: true
        })
        assert.deepEqual(extraPhoto.result?.result?.value, { controlsVisible: true, swiperReady: true, before: 0, after: 1 })
      } else if (width <= 576) {
        assert.equal(result.headingRect.x, 20)
        assert.equal(result.crumbsRect.x, 20)
        assert.equal(result.cardRect.x, 20)
        assert.equal(result.formRect.x, 20)
        assert.ok(result.formRect.y >= result.cardRect.y + result.cardRect.height + 60, JSON.stringify(result))
        if (width === 402) {
          assert.ok(Math.abs(result.cardRect.y - 246) <= 1, JSON.stringify(result))
          assert.ok(Math.abs(result.cardRect.height - 1582) <= 10, JSON.stringify(result))
          assert.ok(Math.abs(result.groupRects[0].y - 503) <= 2, JSON.stringify(result))
          assert.ok(Math.abs(result.groupRects[3].y - 1692) <= 3, JSON.stringify(result))
          assert.ok(Math.abs(result.formRect.y - 1888) <= 10, JSON.stringify(result))
          assert.ok(Math.abs(result.formRect.height - 710) <= 10, JSON.stringify(result))
          assert.ok(Math.abs(result.galleryRect.y - 2658) <= 10, JSON.stringify(result))
          assert.equal(result.galleryRect.x, 20)
          assert.ok(Math.abs(result.gallerySlides[0].right - result.gallerySlides[0].x - 362) <= 1 && Math.abs(result.gallerySlides[0].height - 362) <= 1, JSON.stringify(result))
          assert.equal(result.galleryControlsVisible, true)
          assert.equal(result.gallerySwiperReady, true)
          const movement = await send('Runtime.evaluate', {
            expression: `(() => {
              const gallery = document.querySelector('.multimedia-gallery')
              const swiper = gallery.querySelector('.multimedia-gallery__viewport').swiper
              const before = swiper.realIndex
              gallery.querySelector('.multimedia-gallery__next').click()
              return { before, after: swiper.realIndex }
            })()`,
            returnByValue: true
          })
          assert.deepEqual(movement.result?.result?.value, { before: 0, after: 1 })
          await send('Runtime.evaluate', { expression: "document.querySelector('.multimedia-gallery__slide.swiper-slide-active .multimedia-gallery__visual').click()" })
          let fancyboxOpened = false
          for (let attempt = 0; attempt < 100; attempt += 1) {
            const response = await send('Runtime.evaluate', { expression: "Boolean(document.querySelector('.fancybox__container'))", returnByValue: true })
            fancyboxOpened = response.result?.result?.value
            if (fancyboxOpened) break
            await pause(50)
          }
          assert.equal(fancyboxOpened, true)
        }
      }
    }
  } finally {
    socket?.close()
    chrome?.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
