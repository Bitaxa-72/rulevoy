import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

async function connect(profile) {
  const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' })
  let port
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0])
      break
    } catch {
      await pause(50)
    }
  }
  assert.ok(port, 'Chrome debugging port became available')
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const page = tabs.find((tab) => tab.type === 'page')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let nextId = 0
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const response = JSON.parse(event.data)
    const callback = pending.get(response.id)
    if (callback) {
      pending.delete(response.id)
      callback(response)
    }
  })
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++nextId
    pending.set(id, resolve)
    socket.send(JSON.stringify({ id, method, params }))
  })
  return { chrome, socket, send }
}

async function inspect(send, url, width) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url })
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await send('Runtime.evaluate', {
      expression: `(() => {
        const section = document.querySelector('.services')
        const image = section?.querySelector('.services__image')
        if (!section || !image?.complete || !image.naturalWidth || document.fonts.status !== 'loaded') return null
        const box = (element) => {
          const rect = element.getBoundingClientRect()
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height }
        }
        const tabs = [...section.querySelectorAll('.services__tab')]
        const panels = [...section.querySelectorAll('.services__panel')]
        const visible = panels.find((panel) => !panel.hidden)
        return {
          viewport: innerWidth,
          contentWidth: document.documentElement.clientWidth,
          pageWidth: document.documentElement.scrollWidth,
          section: box(section),
          banner: box(document.querySelector('.promo-banner')),
          heading: box(section.querySelector('.services__heading')),
          image: box(image),
          tabs: tabs.map(box),
          panel: box(visible),
          description: box(visible.querySelector('.services__description')),
          more: box(visible.querySelector('.services__more')),
          count: tabs.length,
          active: tabs.findIndex((tab) => tab.getAttribute('aria-expanded') === 'true'),
          visibleCount: panels.filter((panel) => !panel.hidden).length,
          activeTitle: visible.querySelector('.services__panel-title').textContent.trim(),
          activeNumber: visible.querySelector('.services__panel-number').textContent.trim(),
          panelText: visible.textContent.trim(),
          panelAfterTab: visible.previousElementSibling === tabs[0],
          imageSource: image.currentSrc,
          imageFit: getComputedStyle(image).objectFit
        }
      })()`,
      returnByValue: true
    })
    const value = response.result?.result?.value
    if (value) return value
    await pause(50)
  }
  assert.fail(`Services loaded at ${width}px`)
}

test('services start with first item open and switch detail without losing the Figma layout', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-services-test-'))
  const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } })
  let browser
  try {
    await server.listen()
    browser = await connect(profile)
    const url = server.resolvedUrls.local[0]
    const desktop = await inspect(browser.send, url, 1920)
    assert.equal(desktop.count, 6)
    assert.equal(desktop.active, 0)
    assert.equal(desktop.visibleCount, 1)
    assert.equal(desktop.activeTitle, 'Слесарный ремонт')
    assert.equal(desktop.activeNumber, '01')
    assert.ok(desktop.panelText.includes('Описание услуги'))
    assert.ok(Math.abs(desktop.section.left - 130) < 1)
    assert.ok(Math.abs(desktop.section.top - 1443) < 1)
    assert.ok(Math.abs(desktop.section.width - 1660) < 1)
    assert.ok(Math.abs(desktop.image.width - 608) < 1)
    assert.ok(Math.abs(desktop.image.height - 660) < 1)
    assert.ok(Math.abs(desktop.tabs[0].height - 110) < 1)
    assert.equal(desktop.imageFit, 'cover')
    assert.ok(desktop.imageSource.endsWith('/assets/images/services/engine.png'))
    await browser.send('Runtime.evaluate', { expression: "document.querySelectorAll('.services__tab')[1].click()" })
    const selected = await browser.send('Runtime.evaluate', { expression: `(() => { const section = document.querySelector('.services'); const tabs = [...section.querySelectorAll('.services__tab')]; const panels = [...section.querySelectorAll('.services__panel')]; const visible = panels.find((panel) => !panel.hidden); return { active: tabs.findIndex((tab) => tab.getAttribute('aria-expanded') === 'true'), count: panels.filter((panel) => !panel.hidden).length, title: visible.querySelector('.services__panel-title').textContent.trim(), text: visible.textContent, previous: visible.previousElementSibling === tabs[1] } })()`, returnByValue: true })
    assert.equal(selected.result.result.value.active, 1)
    assert.equal(selected.result.result.value.count, 1)
    assert.equal(selected.result.result.value.title, 'Ремонт двигателя/КПП')
    assert.match(selected.result.result.value.text, /Капитальный ремонт двигателя в Ижевске/)
    const mobile = await inspect(browser.send, url, 417)
    assert.equal(mobile.active, 0)
    assert.ok(mobile.panelAfterTab)
    assert.ok(Math.abs(mobile.section.left - 20) < 1)
    assert.ok(Math.abs(mobile.section.top - 1405) < 1)
    assert.ok(Math.abs(mobile.section.width - 362) < 1)
    assert.ok(Math.abs(mobile.heading.height - 39) < 2)
    assert.ok(Math.abs(mobile.image.top - mobile.section.top - 65) < 1)
    assert.ok(Math.abs(mobile.image.height - 232) < 1)
    assert.ok(Math.abs(mobile.tabs[0].height - 105) < 1)
    assert.ok(mobile.panel.height < 300, `Short mobile panel has excess empty space: ${JSON.stringify(mobile)}`)
    assert.ok(mobile.more.top - mobile.description.bottom >= 25 && mobile.more.top - mobile.description.bottom <= 35, `Mobile action does not follow its text: ${JSON.stringify(mobile)}`)
    await browser.send('Runtime.evaluate', { expression: "document.querySelectorAll('.services__tab')[1].click()" })
    const mobileLong = await browser.send('Runtime.evaluate', { expression: `(() => { const panel = document.querySelector('.services__panel--active'); const box = (element) => { const rect = element.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom, height: rect.height } }; return { panel: box(panel), description: box(panel.querySelector('.services__description')), more: box(panel.querySelector('.services__more')) } })()`, returnByValue: true })
    assert.ok(mobileLong.result.result.value.panel.height > mobile.panel.height + 100)
    assert.ok(mobileLong.result.result.value.more.top - mobileLong.result.result.value.description.bottom >= 25)
    await browser.send('Runtime.evaluate', { expression: "document.querySelectorAll('.services__tab')[0].click()" })
    for (const width of [1400, 1200, 900, 720, 577, 576, 402, 350, 320]) {
      const layout = await inspect(browser.send, url, width)
      assert.ok(layout.section.left >= 0 && layout.section.right <= layout.contentWidth + 1, `${width}px section clips viewport: ${JSON.stringify(layout)}`)
      assert.ok(layout.pageWidth <= width, `${width}px page scrolls horizontally: ${JSON.stringify(layout)}`)
      assert.equal(layout.active, 0)
      assert.equal(layout.visibleCount, 1)
      if (width <= 900) {
        assert.ok(layout.panel.height < 300, `${width}px short panel has excess empty space: ${JSON.stringify(layout)}`)
        assert.ok(layout.more.top - layout.description.bottom >= 25 && layout.more.top - layout.description.bottom <= 35, `${width}px action does not follow its text: ${JSON.stringify(layout)}`)
      }
    }
  } finally {
    if (browser) {
      await browser.send('Browser.close')
      browser.socket.close()
    }
    await server.close()
    await pause(100)
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('mobile service switch brings the chosen tab and description into view', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-services-scroll-test-'))
  const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } })
  let browser
  try {
    await server.listen()
    browser = await connect(profile)
    await inspect(browser.send, server.resolvedUrls.local[0], 417)
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 417, height: 667, deviceScaleFactor: 1, mobile: false })
    await browser.send('Runtime.evaluate', { expression: `(() => { const tabs = document.querySelectorAll('.services__tab'); tabs[1].click(); tabs[4].scrollIntoView({ block: 'center' }); return tabs[4].getBoundingClientRect().top })()`, returnByValue: true })
    const before = await browser.send('Runtime.evaluate', { expression: "document.querySelectorAll('.services__tab')[4].getBoundingClientRect().top", returnByValue: true })
    assert.ok(before.result.result.value > 0 && before.result.result.value < 667)
    await browser.send('Runtime.evaluate', { expression: "document.querySelectorAll('.services__tab')[4].click()" })
    const after = await browser.send('Runtime.evaluate', { expression: `(() => { const tab = document.querySelectorAll('.services__tab')[4]; const panel = document.querySelector('.services__panel--active'); return { active: tab.getAttribute('aria-expanded'), tabTop: tab.getBoundingClientRect().top, textTop: panel.querySelector('.services__description').getBoundingClientRect().top, viewport: innerHeight } })()`, returnByValue: true })
    const result = after.result.result.value
    assert.equal(result.active, 'true')
    assert.ok(result.tabTop >= 82 && result.tabTop <= 142, `Selected mobile service hides behind the header: ${JSON.stringify(result)}`)
    assert.ok(result.textTop > result.tabTop && result.textTop < result.viewport, `Selected service description is not immediately visible: ${JSON.stringify(result)}`)
    await browser.send('Runtime.evaluate', { expression: `(() => { const tab = document.querySelectorAll('.services__tab')[1]; tab.scrollIntoView({ block: 'center' }); tab.click() })()` })
    const longTab = await browser.send('Runtime.evaluate', { expression: `(() => { const tab = document.querySelectorAll('.services__tab')[1]; const panel = document.querySelector('.services__panel--active'); return { active: tab.getAttribute('aria-expanded'), tabTop: tab.getBoundingClientRect().top, textTop: panel.querySelector('.services__description').getBoundingClientRect().top, viewport: innerHeight } })()`, returnByValue: true })
    assert.equal(longTab.result.result.value.active, 'true')
    assert.ok(longTab.result.result.value.tabTop >= 82 && longTab.result.result.value.tabTop <= 142, `Long service hides behind the header: ${JSON.stringify(longTab.result.result.value)}`)
    assert.ok(longTab.result.result.value.textTop < longTab.result.result.value.viewport, `Long service description is not immediately visible: ${JSON.stringify(longTab.result.result.value)}`)
  } finally {
    if (browser) {
      await browser.send('Browser.close')
      browser.socket.close()
    }
    await server.close()
    await pause(100)
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
