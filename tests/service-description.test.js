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

test('service description follows cards with the Figma text, list and responsive geometry', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-service-description-'))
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
          const section = document.querySelector('.service-description')
          if (!section || document.fonts.status !== 'loaded') return null
          const box = (item) => {
            const rect = item.getBoundingClientRect()
            return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
          }
          const items = [...section.querySelectorAll('.service-description__item')]
          const icon = section.querySelector('.service-description__check')
          return {
            section: box(section), cards: box(document.querySelector('.service-cards')),
            intro: box(section.querySelector('.service-description__intro')),
            repair: box(section.querySelector('.service-description__repair')),
            heading: box(section.querySelector('.service-description__subheading')),
            list: box(section.querySelector('.service-description__list')),
            outro: box(section.querySelector('.service-description__outro')),
            paragraphs: [...section.querySelectorAll('.service-description__outro p')].map(box),
            introText: section.querySelector('.service-description__intro').textContent.trim(),
            headingText: section.querySelector('.service-description__subheading').textContent.trim(),
            items: items.map((item) => item.lastElementChild.textContent.trim()),
            iconColor: getComputedStyle(icon).color,
            iconFont: getComputedStyle(icon).fontFamily,
            pageWidth: document.documentElement.scrollWidth,
            viewport: document.documentElement.clientWidth
          }
        })()`)
        if (result) return result
        await pause(50)
      }
      assert.fail(`Service description loaded at ${width}px`)
    }
    const desktop = await inspect(1920)
    assert.deepEqual([desktop.section.x, Math.round(desktop.section.y), desktop.section.width, desktop.section.height], [130, 934, 1660, 334])
    assert.equal(Math.round(desktop.section.y - desktop.cards.y - desktop.cards.height), 120)
    assert.deepEqual([Math.round(desktop.repair.y - desktop.section.y), desktop.repair.width, Math.round(desktop.repair.height)], [55, 782, 141])
    assert.deepEqual([Math.round(desktop.outro.y - desktop.section.y), Math.round(desktop.outro.height)], [228, 106])
    assert.equal(desktop.introText, 'Слесарный ремонт автомобилей является востребованной услугой в автосервисе «Рулевой». Она предусматривает восстановление элементов авто.')
    assert.equal(desktop.headingText, 'Обычно, в процессе работы осуществляется ремонт:')
    assert.deepEqual(desktop.items, ['Элементов подвески;', 'Мотора;', 'Трансмиссии'])
    assert.equal(desktop.iconColor, 'rgb(198, 225, 49)')
    assert.match(desktop.iconFont, /Font Awesome 5 Free/)
    assert.equal(desktop.paragraphs.length, 2)
    assert.ok(desktop.pageWidth <= desktop.viewport)

    const mobile = await inspect(417)
    assert.deepEqual([mobile.section.x, Math.round(mobile.section.y), mobile.section.width, Math.round(mobile.section.height)], [20, 841, 361, 618])
    assert.equal(Math.round(mobile.section.y - mobile.cards.y - mobile.cards.height), 60)
    assert.deepEqual([mobile.intro.width, Math.round(mobile.intro.height)], [353, 84])
    assert.deepEqual([Math.round(mobile.repair.y - mobile.section.y), mobile.repair.width, Math.round(mobile.repair.height)], [116, 361, 162])
    assert.deepEqual([Math.round(mobile.outro.y - mobile.section.y), Math.round(mobile.outro.height)], [310, 308])
    assert.deepEqual(mobile.paragraphs.map((paragraph) => Math.round(paragraph.height)), [189, 105])
    assert.ok(mobile.pageWidth <= mobile.viewport)

    for (const width of [320, 375, 576, 768, 1200]) {
      const frame = await inspect(width)
      assert.ok(frame.pageWidth <= frame.viewport, `${width}px horizontal overflow`)
      assert.ok(frame.section.y >= frame.cards.y + frame.cards.height, `${width}px description overlaps cards`)
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
