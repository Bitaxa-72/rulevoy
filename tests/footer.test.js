import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('footer renders after contacts with the Figma content and geometry', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-footer-test-'))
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
      return response.result?.result?.value
    }
    const inspect = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1200, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: server.resolvedUrls.local[0] })
      let result
      for (let attempt = 0; attempt < 100; attempt += 1) {
        result = await evaluate(`(() => {
          const footer = document.querySelector('.footer')
          if (!footer || document.fonts.status !== 'loaded') return null
          const images = [...footer.querySelectorAll('img')]
          if (images.some((image) => !image.complete || !image.naturalWidth)) return null
          const outer = footer.getBoundingClientRect()
          const rect = (selector) => { const r = footer.querySelector(selector).getBoundingClientRect(); return { x: r.x - outer.x, y: r.y - outer.y, width: r.width, height: r.height } }
          const contacts = document.querySelector('.contacts').getBoundingClientRect()
          return { width: outer.width, height: outer.height, y: outer.y + scrollY, contactsBottom: contacts.bottom + scrollY, fullWidth: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth, logo: rect('.footer__logo'), services: rect('.footer__column--services'), other: rect('.footer__column--other'), jobs: rect('.footer__column--jobs'), company: rect('.footer__column--company'), details: rect('.footer__details'), vk: rect('.footer__vk'), divider: rect('.footer__divider'), legal: rect('.footer__legal'), address: rect('.footer__address'), phone: rect('.footer__phone'), imageCount: images.length, sources: images.map((image) => image.currentSrc.split('/').pop()), groups: [...footer.querySelectorAll('.footer__column')].map((column) => ({ title: column.querySelector('.footer__title').textContent.trim(), items: [...column.querySelectorAll('.footer__item')].map((item) => item.textContent.trim()) })), links: [...footer.querySelectorAll('a')].map((link) => { const href = link.getAttribute('href'); return { text: link.textContent.trim(), href, targetExists: href === '#' ? link.hasAttribute('data-placeholder-link') : !href.startsWith('#') || !!document.querySelector(href) } }) }
        })()`)
        if (result) break
        await pause(50)
      }
      assert.ok(result, `Footer did not load at ${width}px`)
      if (process.env.FOOTER_SCREENSHOT && [1920, 1200, 900, 577, 402, 320].includes(width)) {
        await evaluate("document.querySelector('.footer').scrollIntoView()")
        const capture = await send('Page.captureScreenshot', { format: 'png' })
        await writeFile(join(tmpdir(), `rulevoy-footer-${width}.png`), Buffer.from(capture.result.data, 'base64'))
      }
      return result
    }
    const inspectHover = async (selector, expectedColor) => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
      const target = await evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)})
        element.scrollIntoView({ block: 'center' })
        const bounds = element.getBoundingClientRect()
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, color: getComputedStyle(element).color }
      })()`)
      assert.notEqual(target.color, expectedColor)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x, y: target.y })
      await pause(230)
      assert.equal(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).color`), expectedColor)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
      await pause(230)
      assert.equal(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).color`), target.color)
    }
    const layouts = new Map()
    for (const width of [1920, 1440, 1200, 900, 577, 576, 402, 320]) layouts.set(width, await inspect(width))
    const expectedTitles = ['Услуги', 'Другое', 'Вакансии', 'Рулевой']
    for (const [width, layout] of layouts) {
      assert.deepEqual(layout.groups.map((group) => group.title), expectedTitles)
      assert.equal(layout.groups[0].items.length, 6)
      assert.equal(layout.groups[1].items.length, 2)
      assert.equal(layout.groups[2].items.length, 3)
      assert.equal(layout.groups[3].items.length, 4)
      assert.ok(layout.imageCount >= 3)
      assert.ok(layout.links.some((link) => link.href === 'tel:+73412770949'))
      assert.ok(layout.links.some((link) => link.href === './contacts.html'))
      assert.ok(layout.links.every((link) => link.targetExists), `${width}: broken footer anchor`)
      assert.ok(layout.phone.x + layout.phone.width <= width, `${width}: phone overflows`)
      assert.ok(layout.address.x + layout.address.width <= width, `${width}: address overflows`)
      assert.ok(layout.details.y + layout.details.height <= layout.divider.y, `${width}: contacts overlap footer divider`)
      assert.ok(layout.jobs.y + layout.jobs.height <= layout.divider.y, `${width}: vacancies overlap footer divider`)
    }
    const desktop = layouts.get(1920)
    assert.equal(desktop.width, desktop.viewport)
    assert.equal(desktop.height, 458)
    assert.equal(desktop.y - desktop.contactsBottom, -51)
    assert.deepEqual(desktop.logo, { x: 129, y: 60, width: 74, height: 74 })
    assert.deepEqual(desktop.services, { x: 338, y: 60, width: 222, height: 270 })
    assert.deepEqual(desktop.other, { x: 636, y: 60, width: 222, height: 114 })
    assert.deepEqual(desktop.jobs, { x: 934, y: 60, width: 222, height: 153 })
    assert.deepEqual(desktop.company, { x: 1232, y: 60, width: 222, height: 192 })
    assert.equal(desktop.details.x, 1530)
    assert.equal(desktop.details.y, 60)
    assert.equal(desktop.divider.y, 400)
    assert.deepEqual(desktop.sources, ['logo.svg', 'vk.svg', 'divider.svg'])
    assert.equal(desktop.vk.width, 41)
    assert.ok(layouts.get(1200).address.height <= 23)
    const mobile = layouts.get(402)
    assert.equal(mobile.width, mobile.viewport)
    assert.equal(mobile.height, 1175)
    assert.equal(mobile.y - mobile.contactsBottom, -10)
    assert.deepEqual(mobile.logo, { x: 20, y: 40, width: 74, height: 74 })
    assert.deepEqual(mobile.services, { x: 116, y: 40, width: 222, height: 240 })
    assert.deepEqual(mobile.other, { x: 116, y: 320, width: 222, height: 100 })
    assert.deepEqual(mobile.jobs, { x: 116, y: 470, width: 222, height: 135 })
    assert.deepEqual(mobile.company, { x: 116, y: 655, width: 222, height: 170 })
    assert.equal(mobile.details.x, 116)
    assert.equal(mobile.details.y, 865)
    assert.equal(mobile.vk.y, 1019)
    assert.equal(mobile.divider.y, 1100)
    assert.deepEqual(mobile.sources, ['logo-mobile.svg', 'vk.svg', 'divider-mobile.svg'])
    await inspect(1920)
    const placeholders = await evaluate(`[...document.querySelectorAll('.footer [data-placeholder-link]')].map((link) => ({ tag: link.tagName, href: link.getAttribute('href') }))`)
    assert.equal(placeholders.length, 1)
    assert.ok(placeholders.every((link) => link.tag === 'A' && link.href === '#'))
    const beforePlaceholderClick = await evaluate(`(() => { document.querySelector('.footer__privacy').scrollIntoView({ block: 'center' }); return { url: location.href, y: scrollY } })()`)
    await evaluate(`document.querySelector('.footer__privacy').click()`)
    await pause(50)
    assert.deepEqual(await evaluate(`({ url: location.href, y: scrollY })`), beforePlaceholderClick)
    const desktopCursors = await evaluate(`[...document.querySelectorAll('.footer__item > *, .footer__sitemap, .footer__privacy')].map((element) => ({ text: element.textContent.trim(), cursor: getComputedStyle(element).cursor }))`)
    assert.ok(desktopCursors.every((item) => item.cursor === 'pointer'), JSON.stringify(desktopCursors))
    await inspectHover('.footer__column--services .footer__item:nth-child(2) .footer__link', 'rgb(198, 225, 49)')
    await inspectHover('.footer__column--other .footer__link[href="./blog.html"]', 'rgb(198, 225, 49)')
    await inspectHover('.footer__privacy', 'rgb(255, 255, 255)')
    await inspectHover('.footer__sitemap', 'rgb(255, 255, 255)')
    await inspect(402)
    const mobileCursors = await evaluate(`[...document.querySelectorAll('.footer__item > *, .footer__sitemap, .footer__privacy')].map((element) => ({ text: element.textContent.trim(), cursor: getComputedStyle(element).cursor }))`)
    assert.ok(mobileCursors.every((item) => item.cursor === 'pointer'), JSON.stringify(mobileCursors))
    await inspectHover('.footer__column--services .footer__item:nth-child(2) .footer__link', 'rgb(198, 225, 49)')
    await inspectHover('.footer__column--jobs .footer__link', 'rgb(198, 225, 49)')
    await inspectHover('.footer__privacy', 'rgb(255, 255, 255)')
    await inspectHover('.footer__sitemap', 'rgb(255, 255, 255)')
    await send('Page.navigate', { url: new URL('guarantees.html', server.resolvedUrls.local[0]).href })
    let innerPlaceholder
    for (let attempt = 0; attempt < 100; attempt += 1) {
      innerPlaceholder = await evaluate(`document.querySelector('.footer__privacy')?.getAttribute('href')`)
      if (innerPlaceholder) break
      await pause(50)
    }
    assert.equal(innerPlaceholder, '#')
    const innerBeforeClick = await evaluate(`(() => { document.querySelector('.footer__privacy').scrollIntoView({ block: 'center' }); return { url: location.href, y: scrollY } })()`)
    await evaluate(`document.querySelector('.footer__privacy').click()`)
    await pause(50)
    assert.deepEqual(await evaluate(`({ url: location.href, y: scrollY })`), innerBeforeClick)
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
