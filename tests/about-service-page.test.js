import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('about-service page follows its banner with vacancies', async () => {
  const [page, component, menu, mobileMenu, footer, photo] = await Promise.all([
    readFile(join(root, 'about.html'), 'utf8'),
    readFile(join(root, 'assets/components/about-service/about-service.html'), 'utf8'),
    readFile(join(root, 'assets/components/menu/menu.html'), 'utf8'),
    readFile(join(root, 'assets/components/mobile-menu/mobile-menu.html'), 'utf8'),
    readFile(join(root, 'assets/components/footer/footer.html'), 'utf8'),
    stat(join(root, 'public/assets/images/about-service/building.png'))
  ])
  assert.match(page, /data-component="header"[\s\S]*data-component="menu"[\s\S]*data-component="breadcrumbs"[\s\S]*data-component="about-service"[\s\S]*data-component="certificates"[\s\S]*data-component="equipment"[\s\S]*data-component="service-banner"[\s\S]*data-component="vacancies"[\s\S]*data-component="service-review"[\s\S]*data-component="contacts"/)
  assert.doesNotMatch(page, /data-component="services"/)
  assert.match(component, /О НАШЕМ СЕРВИСЕ/)
  assert.match(component, /Основные преимущества обращения в «Рулевой»/)
  assert.match(component, /Сервис технического обслуживания/)
  assert.match(component, /1000\+/)
  assert.match(component, /100%/)
  for (const template of [menu, mobileMenu, footer]) {
    assert.match(template, /href="\.\/about\.html">О сервисе<\/a>/)
  }
  assert.ok(photo.size > 100000)
})

test('about-service section and breadcrumbs follow desktop and mobile Figma geometry', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-about-service-'))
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
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}about.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const section = document.querySelector('.about-service')
            const photo = section?.querySelector('.about-service__image')
            const certificates = document.querySelector('.certificates')
            const equipment = document.querySelector('.equipment')
            const banner = document.querySelector('.service-banner')
            const bannerImage = banner?.querySelector('.service-banner__photo-image')
            const vacancies = document.querySelector('.vacancies')
            const review = document.querySelector('.service-review')
            const contacts = document.querySelector('.contacts')
            equipment?.scrollIntoView()
            const equipmentImages = [...(equipment?.querySelectorAll('.equipment__card:not([data-carousel-clone]) .equipment__image') || [])]
            if (!section || !certificates || !equipment || !photo?.complete || !photo.naturalWidth || equipmentImages.length !== 4 || equipmentImages.some((image) => !image.complete || !image.naturalWidth) || !bannerImage?.complete || !bannerImage.naturalWidth || document.fonts.status !== 'loaded') return null
            const box = (selector) => {
              const rect = document.querySelector(selector).getBoundingClientRect()
              return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
            }
            return {
              screen: innerWidth, viewport: document.documentElement.clientWidth,
              pageWidth: document.documentElement.scrollWidth,
              breadcrumb: box('.breadcrumbs'), heading: box('.about-service__heading'),
              photo: box('.about-service__photo'), intro: box('.about-service__intro'),
              advantages: box('.about-service__advantages'), service: box('.about-service__service'),
              button: box('.about-service__more'), stats: box('.about-service__stats'),
              certificates: box('.certificates'), certificateCards: certificates.querySelectorAll('.certificates__card:not([data-carousel-clone])').length,
              equipment: box('.equipment'), equipmentHeading: box('.equipment__heading'),
              equipmentCard: box('.equipment__card'), equipmentControls: box('.equipment__controls'),
              equipmentImageCount: equipmentImages.length,
              equipmentCards: [...equipment.querySelectorAll('.equipment__card:not([data-carousel-clone])')].map((item) => {
                const rect = item.getBoundingClientRect()
                return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
              }),
              equipmentImages: equipmentImages.map((image) => {
                const rect = image.getBoundingClientRect()
                return { src: image.getAttribute('src'), width: rect.width, height: rect.height, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, fit: getComputedStyle(image).objectFit }
              }),
              banner: banner ? box('.service-banner') : null,
              bannerImage: bannerImage ? { src: bannerImage.currentSrc, loaded: bannerImage.complete && bannerImage.naturalWidth > 0, fit: getComputedStyle(bannerImage).objectFit } : null,
              bannerLabel: banner ? box('.service-banner__label') : null,
              bannerHeadline: banner ? box('.service-banner__title') : null,
              vacancies: vacancies ? box('.vacancies') : null,
              vacanciesHeading: vacancies ? box('.vacancies__heading') : null,
              vacancyForm: vacancies ? box('.vacancies__form') : null,
              vacancyCards: vacancies ? [...vacancies.querySelectorAll('.vacancies__card')].map((item) => {
                const rect = item.getBoundingClientRect()
                return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
              }) : [],
              vacancyTitles: vacancies ? [...vacancies.querySelectorAll('.vacancies__card-title')].map((item) => item.textContent.trim()) : [],
              review: review ? box('.service-review') : null,
              reviewHeading: review ? box('.service-review__heading') : null,
              reviewFields: review ? [...review.querySelectorAll('.service-review__field')].map((item) => {
                const rect = item.getBoundingClientRect()
                return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
              }) : [],
              reviewSubmit: review ? box('.service-review__submit') : null,
              reviewMarkLoaded: review ? review.querySelector('.service-review__mark').complete && review.querySelector('.service-review__mark').naturalWidth > 0 : false,
              reviewMessagePlaceholder: review ? review.querySelector('.service-review__field--message').placeholder : '',
              reviewMessageResize: review ? getComputedStyle(review.querySelector('.service-review__field--message')).resize : '',
              reviewButtonText: review ? review.querySelector('.service-review__submit-label').textContent.trim() : '',
              contacts: contacts ? box('.contacts') : null,
              contactsHeading: contacts ? box('.contacts__heading') : null,
              contactsMap: contacts ? box('.contacts__map') : null,
              contactsMapUrl: contacts?.querySelector('.contacts__map-frame')?.src || '',
              header: document.querySelector('.header') ? box('.header') : null,
              footer: document.querySelector('.footer') ? box('.footer') : null,
              cards: [...document.querySelectorAll('.about-service__stat')].map((item) => {
                const rect = item.getBoundingClientRect()
                return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
              }),
              photoRatio: photo.naturalWidth / photo.naturalHeight,
              photoFit: getComputedStyle(photo).objectFit
            }
          })()`,
          returnByValue: true
        })
        const result = response.result?.result?.value
        if (result) return result
        await pause(50)
      }
      assert.fail(`About-service page loaded at ${width}px`)
    }
    const layouts = []
    for (const width of [1920, 1440, 1200, 768, 577, 417, 375, 320]) layouts.push(await inspect(width))
    for (const layout of layouts) {
      assert.ok(layout.pageWidth <= layout.viewport, `${layout.screen}px horizontal overflow: ${JSON.stringify(layout)}`)
      assert.ok(Math.abs(layout.photoRatio - 957 / 465) < 0.001)
      assert.equal(layout.photoFit, 'cover')
      assert.ok(layout.header, `${layout.screen}px shared header`)
      assert.ok(layout.footer, `${layout.screen}px shared footer`)
      assert.ok(layout.footer.y > layout.contacts.y, `${layout.screen}px footer follows contacts`)
      assert.ok(layout.footer.y + layout.footer.height > layout.contacts.y + layout.contacts.height, `${layout.screen}px footer remains visible after contacts`)
    }
    const desktop = layouts[0]
    for (const [key, x, y] of [
      ['breadcrumb', 131, 207], ['heading', 130, 277], ['photo', 1092, 383],
      ['intro', 130, 383], ['advantages', 130, 484], ['service', 130, 795],
      ['button', 130, 991], ['stats', 130, 1108]
    ]) {
      assert.ok(Math.abs(desktop[key].x - x) <= 1, `${key} x: ${JSON.stringify(desktop[key])}`)
      assert.ok(Math.abs(desktop[key].y - y) <= 1, `${key} y: ${JSON.stringify(desktop[key])}`)
    }
    assert.equal(desktop.photo.width, 698)
    assert.equal(desktop.photo.height, 665)
    assert.equal(desktop.cards.length, 4)
    assert.equal(desktop.cards[0].width, 400)
    assert.equal(desktop.cards[0].height, 146)
    assert.equal(desktop.certificateCards, 6)
    assert.ok(Math.abs(desktop.certificates.y - 1374) <= 1, JSON.stringify(desktop.certificates))
    assert.equal(desktop.certificates.height, 695)
    assert.equal(desktop.equipmentImageCount, 4)
    assert.ok(Math.abs(desktop.equipment.x - 130) <= 1 && Math.abs(desktop.equipment.y - 2189) <= 1, JSON.stringify(desktop.equipment))
    assert.equal(desktop.equipment.width, 1660)
    assert.equal(desktop.equipment.height, 451)
    assert.ok(desktop.banner, 'About-service banner is rendered after equipment')
    assert.ok(Math.abs(desktop.banner.x - 130) <= 1 && Math.abs(desktop.banner.y - 2760) <= 1, JSON.stringify(desktop.banner))
    assert.equal(desktop.banner.width, 1660)
    assert.equal(desktop.banner.height, 225)
    assert.ok(desktop.bannerImage.loaded && desktop.bannerImage.src.endsWith('/assets/images/service-banner/desktop.png'))
    assert.equal(desktop.bannerImage.fit, 'cover')
    assert.ok(Math.abs(desktop.bannerLabel.x - 937) <= 1 && Math.abs(desktop.bannerLabel.y - 2826) <= 1)
    assert.ok(Math.abs(desktop.bannerHeadline.x - 937) <= 1)
    assert.ok(desktop.vacancies, 'Vacancies follow the About-service banner')
    assert.ok(Math.abs(desktop.vacancies.x - 130) <= 1 && Math.abs(desktop.vacancies.y - 3105) <= 1, JSON.stringify(desktop.vacancies))
    assert.equal(desktop.vacancies.width, 1660)
    assert.equal(desktop.vacancies.height, 784)
    assert.ok(Math.abs(desktop.vacanciesHeading.y - 3105) <= 1)
    assert.ok(Math.abs(desktop.vacancyForm.x - 1110) <= 1 && Math.abs(desktop.vacancyForm.y - 3192) <= 1, JSON.stringify(desktop.vacancyForm))
    assert.equal(desktop.vacancyForm.width, 680)
    assert.equal(desktop.vacancyForm.height, 437)
    assert.deepEqual(desktop.vacancyTitles, ['Мастер-приёмщик СТО', 'Кассир-кладовщик', 'Автослесарь'])
    for (const [index, y] of [3192, 3431, 3670].entries()) {
      assert.ok(Math.abs(desktop.vacancyCards[index].x - 130) <= 1 && Math.abs(desktop.vacancyCards[index].y - y) <= 1, JSON.stringify(desktop.vacancyCards[index]))
      assert.equal(desktop.vacancyCards[index].width, 960)
      assert.equal(desktop.vacancyCards[index].height, 219)
    }
    for (const layout of layouts.filter(({ screen }) => screen <= 1500 && screen > 576)) {
      assert.ok(Math.abs(layout.vacancyForm.x - layout.vacancies.x) <= 1, `${layout.screen}px form alignment`)
      assert.ok(Math.abs(layout.vacancyForm.width - layout.vacancies.width) <= 1, `${layout.screen}px form width`)
      for (const card of layout.vacancyCards) {
        assert.ok(Math.abs(card.x - layout.vacancies.x) <= 1, `${layout.screen}px card alignment`)
        assert.ok(Math.abs(card.width - layout.vacancies.width) <= 1, `${layout.screen}px card width`)
      }
    }
    assert.ok(desktop.review, 'Review form follows vacancies')
    assert.ok(Math.abs(desktop.review.x - 130) <= 1 && Math.abs(desktop.review.y - 4009) <= 1, JSON.stringify(desktop.review))
    assert.equal(desktop.review.width, 1660)
    assert.equal(desktop.review.height, 462)
    assert.ok(desktop.reviewMarkLoaded)
    assert.ok(Math.abs(desktop.reviewHeading.x - 180) <= 1 && Math.abs(desktop.reviewHeading.y - 4069) <= 1)
    assert.deepEqual(desktop.reviewFields.map((field) => [Math.round(field.x), Math.round(field.y), Math.round(field.width), Math.round(field.height)]), [[180, 4194, 634, 57], [829, 4194, 634, 57], [180, 4271, 1283, 57]])
    assert.ok(Math.abs(desktop.reviewSubmit.x - 1044) <= 1 && Math.abs(desktop.reviewSubmit.y - 4354) <= 1)
    assert.equal(desktop.reviewMessagePlaceholder, 'Ваш отзыв')
    assert.equal(desktop.reviewMessageResize, 'none')
    assert.ok(desktop.contacts, 'Contacts follow the review form')
    assert.ok(Math.abs(desktop.contacts.y - (desktop.review.y + desktop.review.height)) <= 1)
    assert.ok(desktop.contactsHeading.y > desktop.contacts.y)
    assert.ok(desktop.contactsMapUrl.startsWith('https://yandex.ru/map-widget/'))
    assert.ok(Math.abs(desktop.equipmentCard.x - 130) <= 1 && Math.abs(desktop.equipmentCard.y - 2276) <= 1, JSON.stringify(desktop.equipmentCard))
    assert.equal(desktop.equipmentCard.width, 400)
    assert.equal(desktop.equipmentCard.height, 364)
    for (const [index, x] of [130, 550, 970, 1390].entries()) {
      assert.ok(Math.abs(desktop.equipmentCards[index].x - x) <= 1, JSON.stringify(desktop.equipmentCards))
      assert.equal(desktop.equipmentCards[index].height, 364)
      assert.ok(desktop.equipmentImages[index].src.endsWith(`frame-${index + 14}.png`))
      assert.ok(desktop.equipmentImages[index].naturalWidth > 700)
    }
    assert.ok(Math.abs(desktop.equipmentImages[0].width / desktop.equipmentImages[0].height - 763 / 440) < 0.01)
    assert.ok(Math.abs(desktop.equipmentImages[1].width / desktop.equipmentImages[1].height - 1000 / 582) < 0.01)
    assert.equal(desktop.equipmentImages[2].fit, 'cover')
    assert.ok(Math.abs(desktop.equipmentImages[3].width / desktop.equipmentImages[3].height - 763 / 440) < 0.01)
    const mobile = layouts.find((layout) => layout.screen === 417)
    for (const [key, x, y] of [
      ['breadcrumb', 20, 79], ['heading', 20, 126], ['photo', 19, 199],
      ['intro', 19, 569], ['advantages', 19, 769], ['service', 19, 1363],
      ['button', 19, 1628], ['stats', 19, 1725]
    ]) {
      assert.ok(Math.abs(mobile[key].x - x) <= 2, `${key} x: ${JSON.stringify(mobile[key])}`)
      assert.ok(Math.abs(mobile[key].y - y) <= 3, `${key} y: ${JSON.stringify(mobile[key])}`)
    }
    assert.equal(mobile.photo.width, 362)
    assert.equal(mobile.photo.height, 340)
    assert.equal(mobile.cards[0].height, 135)
    assert.equal(mobile.cards[1].y - mobile.cards[0].y, 149)
    assert.equal(mobile.certificateCards, 6)
    assert.ok(Math.abs(mobile.certificates.y - 2367) <= 3, JSON.stringify(mobile.certificates))
    assert.equal(mobile.equipmentImageCount, 4)
    assert.ok(Math.abs(mobile.equipment.x - 20) <= 2 && Math.abs(mobile.equipment.y - 3016) <= 3, JSON.stringify(mobile.equipment))
    assert.equal(mobile.equipment.width, 362)
    assert.equal(mobile.equipment.height, 572)
    assert.ok(mobile.banner, 'Mobile banner is rendered after equipment')
    assert.ok(Math.abs(mobile.banner.x - 20) <= 2 && Math.abs(mobile.banner.y - 3648) <= 3, JSON.stringify(mobile.banner))
    assert.equal(mobile.banner.width, 362)
    assert.equal(mobile.banner.height, 457)
    assert.ok(mobile.bannerImage.loaded && mobile.bannerImage.src.endsWith('/assets/images/service-banner/mobile.png'))
    assert.equal(mobile.bannerImage.fit, 'cover')
    assert.ok(Math.abs(mobile.bannerLabel.x - 41) <= 1 && Math.abs(mobile.bannerLabel.y - 3923) <= 2)
    assert.ok(Math.abs(mobile.bannerHeadline.x - 41) <= 1)
    assert.ok(mobile.vacancies, 'Vacancies render below the banner on mobile')
    assert.ok(Math.abs(mobile.vacancies.x - 20) <= 2 && Math.abs(mobile.vacancies.y - 4165) <= 3, JSON.stringify(mobile.vacancies))
    assert.equal(mobile.vacancies.width, 362)
    assert.equal(mobile.vacancies.height, 1830)
    assert.ok(Math.abs(mobile.vacancyForm.x - 20) <= 2 && Math.abs(mobile.vacancyForm.y - 4230) <= 3, JSON.stringify(mobile.vacancyForm))
    assert.equal(mobile.vacancyForm.width, 362)
    assert.equal(mobile.vacancyForm.height, 710)
    for (const [index, y] of [4980, 5325, 5670].entries()) {
      assert.ok(Math.abs(mobile.vacancyCards[index].x - 20) <= 2 && Math.abs(mobile.vacancyCards[index].y - y) <= 3, JSON.stringify(mobile.vacancyCards[index]))
      assert.equal(mobile.vacancyCards[index].width, 362)
      assert.equal(mobile.vacancyCards[index].height, 325)
    }
    assert.ok(mobile.review, 'Review form follows vacancies on mobile')
    assert.ok(Math.abs(mobile.review.x - 20) <= 1 && Math.abs(mobile.review.y - 6055) <= 3, JSON.stringify(mobile.review))
    assert.equal(mobile.review.width, 362)
    assert.equal(mobile.review.height, 767)
    assert.deepEqual(mobile.reviewFields.map((field) => [Math.round(field.x), Math.round(field.y - mobile.review.y), Math.round(field.width), Math.round(field.height)]), [[50, 268, 302, 57], [50, 339, 302, 57], [50, 410, 302, 122]])
    assert.equal(mobile.reviewMessagePlaceholder, 'Ваш отзыв')
    assert.ok(Math.abs(mobile.reviewSubmit.x - 50) <= 1 && Math.abs(mobile.reviewSubmit.y - mobile.review.y - 604) <= 1)
    assert.ok(mobile.contacts, 'Contacts follow the review form on mobile')
    assert.ok(Math.abs(mobile.contacts.y - (mobile.review.y + mobile.review.height) - 60) <= 1)
    assert.ok(mobile.contactsMap.width <= mobile.viewport)
    assert.ok(Math.abs(mobile.equipmentCard.y - 3159) <= 3, JSON.stringify(mobile.equipmentCard))
    assert.equal(mobile.equipmentCard.width, 362)
    assert.equal(mobile.equipmentCard.height, 364)
    assert.ok(Math.abs(mobile.equipmentControls.y - 3541) <= 3, JSON.stringify(mobile.equipmentControls))
    await inspect(1920)
    const hoverUpload = async (selector) => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
      const upload = await send('Runtime.evaluate', {
        expression: `(() => {
          const label = document.querySelector('${selector}')
          label.scrollIntoView({ block: 'center' })
          const rect = label.getBoundingClientRect()
          return { x: rect.x + 30, y: rect.y + rect.height / 2, normal: getComputedStyle(label).color }
        })()`,
        returnByValue: true
      })
      assert.equal(upload.result.result.value.normal, 'rgb(255, 255, 255)', selector)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: upload.result.result.value.x, y: upload.result.result.value.y })
      await pause(250)
      const hovered = await send('Runtime.evaluate', {
        expression: `getComputedStyle(document.querySelector('${selector}')).color`,
        returnByValue: true
      })
      assert.equal(hovered.result.result.value, 'rgb(198, 225, 49)', selector)
    }
    await hoverUpload('.service-review__upload')
    await hoverUpload('.vacancies__upload')
    await send('Runtime.evaluate', { expression: "document.querySelector('.header__button--request').click()" })
    await hoverUpload('.request-modal__upload')
    await send('Runtime.evaluate', { expression: "document.querySelector('.request-modal__close').click()" })
    const activeIndex = async () => (await send('Runtime.evaluate', { expression: "document.querySelector('.equipment__viewport').swiper.realIndex", returnByValue: true })).result.result.value
    const before = await activeIndex()
    await send('Runtime.evaluate', { expression: "document.querySelector('.equipment__next').click()" })
    await pause(450)
    assert.notEqual(await activeIndex(), before)
    await inspect(417)
    const vacancyAction = await send('Runtime.evaluate', {
      expression: `(() => {
        document.querySelectorAll('.vacancies__more')[2].click()
        const select = document.querySelector('.vacancies__select')
        const form = document.querySelector('.vacancies__form').getBoundingClientRect()
        return { value: select.value, focused: document.activeElement === select, formTop: form.top }
      })()`,
      returnByValue: true
    })
    assert.equal(vacancyAction.result.result.value.value, 'Автослесарь')
    assert.equal(vacancyAction.result.result.value.focused, true)
    assert.ok(vacancyAction.result.result.value.formTop >= 82 && vacancyAction.result.result.value.formTop < 200)
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
