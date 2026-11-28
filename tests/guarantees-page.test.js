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

test('guarantees route follows the desktop and mobile descriptions, terms, exclusions, and claims layouts', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-guarantees-page-'))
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
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}guarantees.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const breadcrumb = document.querySelector('.breadcrumbs')
            const heading = document.querySelector('main h1')
            const description = document.querySelector('.guarantees-description')
            const terms = document.querySelector('.guarantees-terms')
            const exclusions = document.querySelector('.guarantees-exclusions')
            const claims = document.querySelector('.guarantees-claims')
            const review = document.querySelector('.service-review')
            const desktopLink = [...document.querySelectorAll('.menu__link')].find((link) => link.textContent.trim() === 'Гарантии')
            const mobileLink = [...document.querySelectorAll('.mobile-menu__link')].find((link) => link.textContent.trim() === 'Гарантии')
            const footerLink = [...document.querySelectorAll('.footer__link')].find((link) => link.textContent.trim() === 'Гарантии')
            if (!breadcrumb || !heading || !description || !terms || document.fonts.status !== 'loaded') return null
            const box = (element) => {
              const rect = element.getBoundingClientRect()
              return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
            }
            return {
              breadcrumb: box(breadcrumb), heading: box(heading),
              description: box(description),
              terms: box(terms),
              exclusions: exclusions && box(exclusions),
              exclusionsHeading: exclusions && box(exclusions.querySelector('.guarantees-exclusions__heading')),
              exclusionsColumns: exclusions && [...exclusions.querySelectorAll('.guarantees-exclusions__list')].map(box),
              exclusionsItems: exclusions && [...exclusions.querySelectorAll('.guarantees-exclusions__item')].map((item) => ({
                box: box(item), text: item.lastElementChild.textContent.trim(), fontSize: getComputedStyle(item).fontSize,
                iconColor: getComputedStyle(item.querySelector('.guarantees-exclusions__check')).color
              })),
              claims: claims && { box: box(claims), background: getComputedStyle(claims).backgroundColor, radius: getComputedStyle(claims).borderTopLeftRadius },
              claimsGroups: claims && [...claims.querySelectorAll('.guarantees-claims__group')].map(box),
              claimsHeadings: claims && [...claims.querySelectorAll('.guarantees-claims__heading')].map((item) => ({ box: box(item), text: item.textContent.replace(/\s+/g, ' ').trim(), fontSize: getComputedStyle(item).fontSize })),
              claimsParagraphs: claims && [...claims.querySelectorAll('.guarantees-claims__paragraph')].map((item) => ({ box: box(item), text: item.textContent.replace(/\s+/g, ' ').trim(), fontSize: getComputedStyle(item).fontSize })),
              claimsPhone: claims?.querySelector('.guarantees-claims__phone')?.getAttribute('href'),
              review: review && box(review),
              reviewButton: review?.querySelector('.service-review__submit-label')?.innerText.trim(),
              reviewPlaceholder: review?.querySelector('.service-review__field--message')?.placeholder,
              termsHeading: box(terms.querySelector('.guarantees-terms__heading')),
              termsColumns: [...terms.querySelectorAll('.guarantees-terms__column')].map(box),
              termsHeaders: [...terms.querySelectorAll('.guarantees-terms__column-heading')].map((item) => ({ box: box(item), text: item.textContent.trim(), background: getComputedStyle(item).backgroundColor })),
              workCards: [...terms.querySelectorAll('.guarantees-terms__work')].map((item) => ({ box: box(item), text: item.textContent.trim(), background: getComputedStyle(item).backgroundColor })),
              periodCards: [...terms.querySelectorAll('.guarantees-terms__period')].map((item) => ({ box: box(item), text: item.textContent.trim(), displayed: getComputedStyle(item).display, background: getComputedStyle(item).backgroundColor })),
              paragraphs: [...description.querySelectorAll('.guarantees-description__paragraph')].map((paragraph) => ({
                box: box(paragraph), text: paragraph.textContent.trim(), weight: getComputedStyle(paragraph).fontWeight,
                fontSize: getComputedStyle(paragraph).fontSize, lineHeight: getComputedStyle(paragraph).lineHeight
              })),
              breadcrumbText: breadcrumb.textContent.trim(),
              homeLink: breadcrumb.querySelector('a')?.getAttribute('href'),
              title: heading.textContent.trim(),
              headingTransform: getComputedStyle(heading).textTransform,
              pageTitle: document.title,
              mainHeadings: document.querySelectorAll('main h1').length,
              mainSections: document.querySelectorAll('main section').length,
              footer: box(document.querySelector('.footer')),
              links: [desktopLink, mobileLink, footerLink].map((link) => link?.getAttribute('href')),
              viewport: document.documentElement.clientWidth,
              pageWidth: document.documentElement.scrollWidth
            }
          })()`,
          returnByValue: true
        })
        const result = response.result?.result?.value
        if (result) return result
        await pause(50)
      }
      assert.fail(`Guarantees page loaded at ${width}px`)
    }
    const desktop = await inspect(1920)
    assert.equal(desktop.breadcrumbText, 'Главная / Гарантии')
    assert.equal(desktop.homeLink, './index.html')
    assert.equal(desktop.title, 'Гарантии')
    assert.equal(desktop.headingTransform, 'uppercase')
    assert.match(desktop.pageTitle, /Гарантии/)
    assert.equal(desktop.mainHeadings, 1)
    assert.equal(desktop.mainSections, 5)
    assert.ok(desktop.review)
    assert.equal(Math.round(desktop.review.y), 2428)
    assert.equal(desktop.review.height, 462)
    assert.equal(desktop.reviewButton, 'ОТПРАВИТЬ')
    assert.equal(desktop.reviewPlaceholder, 'Ваш отзыв')
    assert.ok(desktop.footer.y >= desktop.review.y + desktop.review.height)
    assert.deepEqual(desktop.links, ['./guarantees.html', './guarantees.html', './guarantees.html'])
    assert.ok(Math.abs(desktop.breadcrumb.x - 131) <= 1 && Math.abs(desktop.breadcrumb.y - 207) <= 1, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.heading.x - 130) <= 1 && Math.abs(desktop.heading.y - 277) <= 1, JSON.stringify(desktop))
    assert.equal(desktop.heading.height, 66)
    assert.deepEqual([desktop.description.x, Math.round(desktop.description.y), desktop.description.width, Math.round(desktop.description.height)], [130, 383, 1660, 143])
    assert.deepEqual(desktop.paragraphs.map((paragraph) => Math.round(paragraph.box.height)), [46, 46, 23])
    assert.deepEqual(desktop.paragraphs.map((paragraph) => Math.round(paragraph.box.y - desktop.description.y)), [0, 60, 120])
    assert.deepEqual(desktop.paragraphs.map((paragraph) => paragraph.weight), ['400', '400', '600'])
    assert.match(desktop.paragraphs[0].text, /Мы гарантируем выполнение работ по составу, цене и сроку/)
    assert.match(desktop.paragraphs[1].text, /Данное согласование производится при сдаче автомобиля/)
    assert.match(desktop.paragraphs[2].text, /устраним ее бесплатно;/)
    assert.deepEqual([desktop.terms.x, Math.round(desktop.terms.y), desktop.terms.width, Math.round(desktop.terms.height)], [130, 646, 1660, 562])
    assert.deepEqual([desktop.termsHeading.x, Math.round(desktop.termsHeading.y), desktop.termsHeading.width, Math.round(desktop.termsHeading.height)], [130, 646, 1660, 47])
    assert.deepEqual(desktop.termsColumns.map((column) => [column.x, Math.round(column.y), column.width, Math.round(column.height)]), [[130, 733, 820, 475], [970, 733, 820, 475]])
    assert.deepEqual(desktop.termsHeaders.map((header) => header.text), ['Работа и запчасти', 'Сроки по гарантии'])
    assert.deepEqual(desktop.termsHeaders.map((header) => header.background), ['rgb(18, 59, 99)', 'rgb(199, 69, 0)'])
    assert.deepEqual(desktop.workCards.map((card) => card.text), [
      'ТО запчасти клиента / запчасти «Братский» и «Рулевой»',
      'Ремонт ориг. запчасти клиента / запчасти «Братский» и «Рулевой»',
      'Ремонт не ориг. запчасти клиента / запчасти «Братский» и «Рулевой»',
      'Ремонт запчасти клиента'
    ])
    assert.deepEqual(desktop.workCards.map((card) => [Math.round(card.box.y), Math.round(card.box.height), card.background]), [
      [832, 79, 'rgb(235, 240, 243)'], [931, 79, 'rgb(235, 240, 243)'],
      [1030, 79, 'rgb(235, 240, 243)'], [1129, 79, 'rgb(235, 240, 243)']
    ])
    assert.deepEqual(desktop.periodCards.map((card) => card.text), Array(4).fill('Оговаривается индивидуально'))
    assert.ok(desktop.periodCards.every((card) => card.displayed !== 'none'))
    assert.ok(desktop.periodCards.every((card) => card.background === 'rgb(255, 255, 255)'))
    assert.deepEqual([desktop.exclusions.x, Math.round(desktop.exclusions.y), desktop.exclusions.width, Math.round(desktop.exclusions.height)], [130, 1328, 1660, 267])
    assert.deepEqual(desktop.exclusionsColumns.map((column) => [column.x, Math.round(column.y), column.width]), [[130, 1415, 810], [970, 1415, 810]])
    assert.equal(desktop.exclusionsItems.length, 7)
    assert.deepEqual(desktop.exclusionsItems.map((item) => item.iconColor), Array(7).fill('rgb(198, 225, 49)'))
    assert.deepEqual(desktop.exclusionsItems.map((item) => item.text), [
      'При установке на а/м не разрешенных к применению деталей, узлов, агрегатов;',
      'На плановую регулировку и замену расходных материалов (масла, рабочие жидкости, свечи зажигания, фильтры, лампы накаливания);',
      'На быстроизнашивающиеся детали (тормозные колодки и диски, диски сцепления, щетки стеклоочистителя, ремни приводов), кроме случаев их заводского брака;',
      'На повреждение шин и колесных дисков;',
      'При нарушении клиентом правил и условий эксплуатации а/м, предписанных заводом изготовителем;',
      'На устранение дефектов и неисправностей, обусловленных использованием загрязненного или неподходящего топлива/рабочих жидкостей;',
      'При несоблюдении рекомендаций специалистов «Рулевой», зафиксированных в заказ-наряде.'
    ])
    assert.deepEqual(desktop.exclusionsItems.map((item) => Math.round(item.box.y)), [1415, 1452, 1512, 1572, 1415, 1475, 1535])
    assert.deepEqual([desktop.claims.box.x, Math.round(desktop.claims.box.y), desktop.claims.box.width, Math.round(desktop.claims.box.height)], [0, 1715, desktop.viewport, 593])
    assert.equal(desktop.claims.background, 'rgb(255, 255, 255)')
    assert.equal(desktop.claims.radius, '10px')
    assert.deepEqual(desktop.claimsHeadings.map((item) => [item.box.x, Math.round(item.box.y), item.box.width, Math.round(item.box.height), item.fontSize]), [[130, 1795, 1660, 47, '36px'], [130, 2058, 1660, 47, '36px']])
    assert.deepEqual(desktop.claimsParagraphs.map((item) => [item.box.x, Math.round(item.box.y), item.box.width, Math.round(item.box.height), item.fontSize]), [[130, 1882, 1660, 46, '18px'], [130, 1942, 1660, 46, '18px'], [130, 2145, 1660, 23, '18px'], [130, 2182, 1660, 46, '18px']])
    assert.equal(desktop.claimsPhone, 'tel:+73412770949')
    assert.match(desktop.claimsParagraphs[0].text, /мастеру-приемщику.*\+7 \(3412\) 77-09-49/)
    assert.match(desktop.claimsParagraphs[1].text, /не означает обязательную выплату компенсации/)
    assert.match(desktop.claimsParagraphs[2].text, /в течение 30 календарных дней/)
    assert.match(desktop.claimsParagraphs[3].text, /в течение 10 рабочих дней/)
    for (const width of [1200, 768, 576, 417, 320]) {
      const mobile = await inspect(width)
      assert.ok(mobile.pageWidth <= mobile.viewport, `${width}px horizontal overflow: ${JSON.stringify(mobile)}`)
      assert.ok(mobile.heading.y >= mobile.breadcrumb.y + mobile.breadcrumb.height, JSON.stringify(mobile))
      assert.ok(mobile.description.y >= mobile.heading.y + mobile.heading.height, JSON.stringify(mobile))
      assert.ok(mobile.terms.y >= mobile.description.y + mobile.description.height, `${width}px terms overlap description: ${JSON.stringify(mobile)}`)
      assert.ok(mobile.exclusions.y >= mobile.terms.y + mobile.terms.height, `${width}px exclusions overlap terms: ${JSON.stringify(mobile)}`)
      assert.ok(mobile.claims.box.y >= mobile.exclusions.y + mobile.exclusions.height, `${width}px claims overlap exclusions: ${JSON.stringify(mobile)}`)
      assert.ok(mobile.review.y >= mobile.claims.box.y + mobile.claims.box.height, `${width}px review overlaps claims: ${JSON.stringify(mobile)}`)
      assert.ok(mobile.footer.y >= mobile.review.y + mobile.review.height, `${width}px footer overlaps review: ${JSON.stringify(mobile)}`)
      assert.equal(mobile.paragraphs.length, 3)
    }
    const mobile = await inspect(402)
    assert.deepEqual([mobile.description.x, Math.round(mobile.description.y), mobile.description.width, Math.round(mobile.description.height)], [20, 199, 362, 465])
    assert.deepEqual(mobile.paragraphs.map((paragraph) => Math.round(paragraph.box.height)), [161, 207, 69])
    assert.deepEqual(mobile.paragraphs.map((paragraph) => paragraph.fontSize), ['18px', '18px', '18px'])
    assert.deepEqual(mobile.paragraphs.map((paragraph) => paragraph.lineHeight), ['23px', '23px', '23px'])
    assert.deepEqual([mobile.terms.x, Math.round(mobile.terms.y), mobile.terms.width, Math.round(mobile.terms.height)], [20, 724, 362, 817], JSON.stringify(mobile))
    assert.deepEqual(mobile.termsColumns.map((column) => [column.x, Math.round(column.y), column.width, Math.round(column.height)]), [[20, 828, 362, 491], [20, 1359, 362, 182]])
    assert.deepEqual(mobile.workCards.map((card) => [card.box.x, Math.round(card.box.y), card.box.width, Math.round(card.box.height)]), [
      [20, 921, 362, 89], [20, 1024, 362, 89], [20, 1127, 362, 89], [20, 1230, 362, 89]
    ])
    assert.equal(mobile.periodCards.filter((card) => card.displayed !== 'none').length, 1)
    assert.equal(mobile.periodCards[0].background, 'rgb(235, 240, 243)')
    assert.deepEqual([mobile.exclusions.x, Math.round(mobile.exclusions.y), mobile.exclusions.width, Math.round(mobile.exclusions.height)], [20, 1601, 362, 672], JSON.stringify(mobile))
    assert.deepEqual([mobile.exclusionsHeading.x, Math.round(mobile.exclusionsHeading.y), mobile.exclusionsHeading.width, Math.round(mobile.exclusionsHeading.height)], [20, 1601, 362, 78])
    assert.deepEqual(mobile.exclusionsColumns.map((column) => [column.x, Math.round(column.y), column.width]), [[20, 1705, 362], [20, 2014, 362]])
    assert.deepEqual(mobile.exclusionsItems.map((item) => item.fontSize), Array(7).fill('16px'))
    assert.deepEqual(mobile.exclusionsItems.map((item) => Math.round(item.box.y)), [1705, 1761, 1859, 1978, 2014, 2091, 2210])
    assert.deepEqual([mobile.claims.box.x, Math.round(mobile.claims.box.y), mobile.claims.box.width, Math.round(mobile.claims.box.height)], [0, 2333, mobile.viewport, 1066], JSON.stringify(mobile))
    assert.deepEqual(mobile.claimsHeadings.map((item) => [item.box.x, Math.round(item.box.y), Math.round(item.box.height), item.fontSize]), [[20, 2383, 117, '30px'], [20, 2936, 117, '30px']])
    assert.deepEqual(mobile.claimsParagraphs.map((item) => [item.box.x, Math.round(item.box.y), item.box.width, Math.round(item.box.height), item.fontSize]), [[20, 2526, 362, 189, '16px'], [20, 2729, 362, 147, '16px'], [20, 3079, 362, 105, '16px'], [20, 3198, 362, 147, '16px']])
    assert.equal(Math.round(mobile.review.y), 3459)
    assert.equal(mobile.review.width, mobile.viewport - 40)
    assert.equal(mobile.review.height, 767)
    assert.equal(mobile.reviewButton, 'ОТПРАВИТЬ')
    assert.equal(mobile.reviewPlaceholder, 'Ваш отзыв')
    assert.ok(mobile.pageWidth <= mobile.viewport)
    const reviewSubmit = await send('Runtime.evaluate', {
      expression: `(() => {
        const form = document.querySelector('.service-review__form')
        form.querySelector('[name="name"]').value = 'Иван'
        form.querySelector('[name="phone"]').value = '+7 999 123 45 67'
        form.querySelector('[name="message"]').value = 'Отзыв о работе'
        form.requestSubmit()
        return !form.querySelector('.service-review__status').hidden
      })()`,
      returnByValue: true
    })
    assert.equal(reviewSubmit.result.result.value, true)
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
