import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('service cards match desktop and mobile frames and slide when a fifth card is added', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-service-cards-'))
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
    const evaluate = async (expression) => {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.text)
      return response.result?.result?.value
    }
    const inspect = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}service.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const result = await evaluate(`(() => {
          const section = document.querySelector('.service-cards')
          const images = [...(section?.querySelectorAll('.service-cards__image') || [])]
          if (!section || images.length < 4 || images.some((image) => !image.complete || !image.naturalWidth) || document.fonts.status !== 'loaded') return null
          const box = (item) => {
            const rect = item.getBoundingClientRect()
            return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
          }
          const cards = [...section.querySelectorAll('.service-cards__card')]
          return {
            section: box(section), cards: cards.map(box), photo: box(section.querySelector('.service-cards__photo')),
            title: box(section.querySelector('.service-cards__title')),
            price: box(section.querySelector('.service-cards__price')),
            action: box(section.querySelector('.service-cards__action')),
            controls: box(section.querySelector('.service-cards__controls')),
            controlsDisplay: getComputedStyle(section.querySelector('.service-cards__controls')).display,
            rows: cards.map((card) => ({
              title: box(card.querySelector('.service-cards__title')),
              price: box(card.querySelector('.service-cards__price')),
              action: box(card.querySelector('.service-cards__action'))
            })),
            titles: cards.map((card) => card.querySelector('.service-cards__title').textContent.trim()),
            prices: cards.map((card) => card.querySelector('.service-cards__price').textContent.trim()),
            imageSources: images.map((image) => image.getAttribute('src')),
            imageFits: images.map((image) => getComputedStyle(image).objectFit),
            pageWidth: document.documentElement.scrollWidth,
            viewport: document.documentElement.clientWidth
          }
        })()`)
        if (result) return result
        await pause(50)
      }
      assert.fail(`Service cards loaded at ${width}px`)
    }
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    const desktop = await inspect(1920)
    assert.equal(desktop.cards.length, 4)
    assert.deepEqual(desktop.titles, ['Замена масла с масляным фильтром', 'Замена тормозных колодок', 'Замена тормозных дисков', 'Схождение /Развал'])
    assert.deepEqual(desktop.prices, ['от 500 руб.', 'от 450 руб.', 'от 1000 руб.', 'от 1100 руб.'])
    assert.deepEqual([desktop.section.x, Math.round(desktop.section.y), desktop.section.width, desktop.section.height], [130, 383, 1660, 431])
    assert.deepEqual(desktop.cards.map((card) => [card.x, card.width, card.height]), [[130, 400, 431], [550, 400, 431], [970, 400, 431], [1390, 400, 431]])
    assert.equal(desktop.photo.height, 276)
    assert.equal(desktop.action.height, 57)
    assert.equal(desktop.controlsDisplay, 'none')
    assert.ok(desktop.imageSources.every((source) => source.startsWith('/assets/images/service-cards/')))
    assert.ok(desktop.imageFits.every((fit) => fit === 'cover'))
    assert.ok(desktop.pageWidth <= desktop.viewport)

    const expanded = await evaluate(`(async () => {
      const section = document.querySelector('.service-cards')
      const track = section.querySelector('.service-cards__track')
      const fifth = track.lastElementChild.cloneNode(true)
      fifth.querySelector('.service-cards__title').textContent = 'Пятая услуга'
      track.append(fifth)
      dispatchEvent(new Event('resize'))
      await new Promise((resolve) => setTimeout(resolve, 50))
      const controls = section.querySelector('.service-cards__controls')
      const before = getComputedStyle(controls).display
      const firstIndex = section.querySelector('.service-cards__viewport').swiper.activeIndex
      section.querySelector('.service-cards__next').click()
      return { before, firstIndex, cards: track.children.length }
    })()`)
    assert.equal(expanded.cards, 5)
    assert.notEqual(expanded.before, 'none')
    await pause(450)
    assert.notEqual(await evaluate("document.querySelector('.service-cards__viewport').swiper.activeIndex"), expanded.firstIndex)
    const fifthCard = await evaluate(`(() => {
      const section = document.querySelector('.service-cards')
      const last = section.querySelector('.service-cards__track').children[3].getBoundingClientRect()
      const frame = section.getBoundingClientRect()
      return { x: last.x, right: last.right, frameRight: frame.right }
    })()`)
    assert.ok(fifthCard.x >= 130, JSON.stringify(fifthCard))
    assert.ok(fifthCard.right <= fifthCard.frameRight)

    const mobile = await inspect(417)
    assert.deepEqual([mobile.section.x, mobile.section.y, mobile.section.width, mobile.section.height], [20, 293, 362, 488])
    assert.deepEqual([mobile.cards[0].x, mobile.cards[0].y, mobile.cards[0].width, mobile.cards[0].height], [20, 293, 362, 421])
    assert.equal(mobile.photo.height, 276)
    assert.equal(mobile.title.y, 585)
    assert.equal(mobile.action.y, 657)
    assert.equal(mobile.controls.y, 734)
    assert.notEqual(mobile.controlsDisplay, 'none')
    assert.ok(mobile.pageWidth <= mobile.viewport)
    const mobileAction = await evaluate(`(() => {
      const section = document.querySelector('.service-cards')
      const track = section.querySelector('.service-cards__track')
      const firstIndex = section.querySelector('.service-cards__viewport').swiper.activeIndex
      section.querySelector('.service-cards__next').click()
      section.querySelector('.service-cards__action').click()
      return { firstIndex, dialogOpen: document.querySelector('.request-modal').open }
    })()`)
    await pause(450)
    assert.notEqual(await evaluate("document.querySelector('.service-cards__viewport').swiper.activeIndex"), mobileAction.firstIndex)
    assert.equal(mobileAction.dialogOpen, true)

    const narrow = await inspect(320)
    assert.ok(narrow.pageWidth <= narrow.viewport)
    assert.ok(narrow.title.y + narrow.title.height <= narrow.price.y)
    assert.ok(narrow.price.y + narrow.price.height <= narrow.action.y)
    for (const width of [576, 700, 768, 1000, 1150, 1450, 1520]) {
      const frame = await inspect(width)
      assert.ok(frame.pageWidth <= frame.viewport, `${width}px page overflow`)
      for (const row of frame.rows) {
        assert.ok(row.title.y + row.title.height <= row.action.y, `${width}px title overlaps button`)
        assert.ok(row.price.y + row.price.height <= row.action.y, `${width}px price overlaps button`)
        const horizontalOverlap = row.title.x + row.title.width > row.price.x
        const verticalOverlap = row.title.y < row.price.y + row.price.height && row.price.y < row.title.y + row.title.height
        assert.ok(!(horizontalOverlap && verticalOverlap), `${width}px title overlaps price`)
      }
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
