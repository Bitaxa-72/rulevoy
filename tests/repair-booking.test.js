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

test('repair booking works on the home and service pages without overflow', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-booking-test-'))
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
    const inspectUploadHover = async () => {
      const before = await evaluate(`(() => {
        const upload = document.querySelector('.repair-booking__upload')
        upload.scrollIntoView({ block: 'center' })
        const bounds = upload.getBoundingClientRect()
        return { color: getComputedStyle(upload.querySelector('.repair-booking__upload-text')).color, x: bounds.x + 30, y: bounds.y + bounds.height / 2 }
      })()`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.x, y: before.y })
      await pause(220)
      const after = await evaluate(`getComputedStyle(document.querySelector('.repair-booking__upload-text')).color`)
      assert.equal(before.color, 'rgb(255, 255, 255)')
      assert.equal(after, 'rgb(198, 225, 49)')
    }
    const inspect = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: server.resolvedUrls.local[0] })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const result = await evaluate(`(() => {
          const section = document.querySelector('.repair-booking')
          if (!section || document.fonts.status !== 'loaded') return null
          const images = [...section.querySelectorAll('img')]
          if (images.some((image) => !image.complete || !image.naturalWidth)) return null
          const outer = section.getBoundingClientRect()
          const rect = (selector) => { const r = section.querySelector(selector).getBoundingClientRect(); return { x: r.x - outer.x, y: r.y - outer.y, width: r.width, height: r.height } }
          return { x: outer.x, y: outer.y + scrollY, width: outer.width, height: outer.height, certificatesBottom: document.querySelector('.certificates').getBoundingClientRect().bottom + scrollY, pageWidth: document.documentElement.scrollWidth, viewport: innerWidth, fields: section.querySelectorAll('.repair-booking__field').length, assets: images.length, heading: rect('.repair-booking__heading'), name: rect('[name=name]'), phone: rect('[name=phone]'), car: rect('[name=car]'), email: rect('[name=email]'), message: rect('[name=message]'), upload: rect('.repair-booking__upload'), submit: rect('.repair-booking__submit'), consent: rect('.repair-booking__consent') }
        })()`)
        if (result) return result
        await pause(50)
      }
      assert.fail(`Repair booking did not load at ${width}px`)
    }
    const layouts = []
    for (const width of [1920, 1440, 1200, 900, 768, 577, 576, 402, 320]) layouts.push(await inspect(width))
    for (const layout of layouts) {
      assert.ok(layout.pageWidth <= layout.viewport, `${layout.viewport}px page overflow: ${JSON.stringify(layout)}`)
      assert.equal(layout.fields, 5)
      assert.equal(layout.assets, 3)
    }
    const desktop = layouts[0]
    assert.ok(Math.abs(desktop.x - 130) < 1 && Math.abs(desktop.y - 3997) < 1, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.width - 1660) < 1 && Math.abs(desktop.height - 462) < 1)
    assert.ok(Math.abs(desktop.heading.x - 50) < 1 && Math.abs(desktop.heading.y - 60) < 1)
    assert.ok(Math.abs(desktop.name.x - 50) < 1 && Math.abs(desktop.name.y - 185) < 1)
    assert.ok(Math.abs(desktop.phone.x - 482) < 1 && Math.abs(desktop.car.x - 914) < 1)
    assert.ok(Math.abs(desktop.email.y - 262) < 1 && Math.abs(desktop.message.x - 482) < 1)
    assert.ok(Math.abs(desktop.submit.x - 914) < 1 && Math.abs(desktop.submit.y - 345) < 1)
    const mobile = layouts.find((layout) => layout.viewport === 402)
    assert.ok(Math.abs(mobile.x - 20) < 1 && Math.abs(mobile.y - mobile.certificatesBottom - 60) < 1, JSON.stringify(mobile))
    assert.ok(Math.abs(mobile.width - 362) < 1 && Math.abs(mobile.height - 886) < 1)
    assert.ok(Math.abs(mobile.heading.x - 30) < 1 && Math.abs(mobile.heading.y - 40) < 1)
    assert.ok(Math.abs(mobile.name.x - 30) < 1 && Math.abs(mobile.name.y - 245) < 1)
    assert.ok(Math.abs(mobile.phone.y - 316) < 1 && Math.abs(mobile.car.y - 387) < 1)
    assert.ok(Math.abs(mobile.email.y - 458) < 1 && Math.abs(mobile.message.y - 529) < 1)
    assert.ok(Math.abs(mobile.message.height - 122) < 1)
    assert.ok(Math.abs(mobile.upload.y - 677) < 1 && Math.abs(mobile.submit.y - 723) < 1)
    assert.ok(Math.abs(mobile.consent.y - 800.5) < 2)
    await inspect(402)
    await inspectUploadHover()
    const result = await evaluate(`(() => {
      const form = document.querySelector('.repair-booking__form')
      const emptyValid = form.checkValidity()
      form.elements.name.value = 'Test'
      form.elements.phone.value = '+7 999 123-45-67'
      form.elements.car.value = 'Toyota'
      form.elements.consent.checked = false
      const withoutConsentValid = form.checkValidity()
      form.elements.consent.checked = true
      form.requestSubmit()
      return { emptyValid, withoutConsentValid, status: form.querySelector('[role=status]').textContent.trim(), visible: !form.querySelector('[role=status]').hidden, preserved: form.elements.name.value }
    })()`)
    assert.equal(result.emptyValid, false)
    assert.equal(result.withoutConsentValid, false)
    assert.equal(result.visible, true)
    assert.match(result.status, /не подключена/)
    assert.equal(result.preserved, 'Test')
    const inspectService = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}service.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const layout = await evaluate(`(() => {
          const booking = document.querySelector('.repair-booking')
          const faq = document.querySelector('.faq')
          if (!booking || !faq || document.fonts.status !== 'loaded') return null
          const rect = booking.getBoundingClientRect()
          const faqRect = faq.getBoundingClientRect()
          const images = [...booking.querySelectorAll('img')]
          if (images.some((image) => !image.complete || !image.naturalWidth)) return null
          return {
            x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height,
            gap: rect.top - faqRect.bottom,
            faqX: faqRect.x, faqWidth: faqRect.width,
            fields: booking.querySelectorAll('.repair-booking__field').length,
            assets: images.length,
            pageWidth: document.documentElement.scrollWidth,
            viewport: document.documentElement.clientWidth
          }
        })()`)
        if (layout) return layout
        await pause(50)
      }
      assert.fail(`Service booking did not load at ${width}px`)
    }
    const serviceDesktop = await inspectService(1920)
    assert.deepEqual([serviceDesktop.x, serviceDesktop.width, serviceDesktop.height, Math.round(serviceDesktop.gap), serviceDesktop.fields, serviceDesktop.assets], [130, 1660, 462, 120, 5, 3])
    const serviceMobile = await inspectService(417)
    assert.deepEqual([serviceMobile.x, serviceMobile.width, serviceMobile.height, Math.round(serviceMobile.gap), serviceMobile.fields, serviceMobile.assets], [20, 362, 886, 60, 5, 3])
    assert.ok(serviceMobile.pageWidth <= serviceMobile.viewport)
    await inspectUploadHover()
    const serviceForm = await evaluate(`(() => {
      const form = document.querySelector('.repair-booking__form')
      form.elements.name.value = 'Test'
      form.elements.phone.value = '+7 999 123-45-67'
      form.elements.car.value = 'Toyota'
      form.requestSubmit()
      return { statusVisible: !form.querySelector('[role=status]').hidden, preserved: form.elements.name.value }
    })()`)
    assert.deepEqual(serviceForm, { statusVisible: true, preserved: 'Test' })
    for (const width of [1200, 900, 768, 576, 402, 320]) {
      const layout = await inspectService(width)
      assert.equal(layout.x, layout.faqX, `${width}px horizontal alignment`)
      assert.equal(layout.width, layout.faqWidth, `${width}px width alignment`)
      assert.ok(layout.pageWidth <= layout.viewport, `${width}px horizontal overflow`)
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
