import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

async function connect(profile) {
  const chrome = spawn(chromePath, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ], { stdio: 'ignore' })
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
  assert.ok(page, 'Chrome opened a page')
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

async function measure(send, url, width) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url })
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await send('Runtime.evaluate', {
      expression: `(() => {
        const banner = document.querySelector('.promo-banner')
        const image = document.querySelector('.promo-banner__photo-image')
        if (!banner || !image?.complete || !image.naturalWidth || document.fonts.status !== 'loaded') return null
        const box = (selector) => {
          const element = document.querySelector(selector)
          const rect = element.getBoundingClientRect()
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height, display: getComputedStyle(element).display }
        }
        const bannerBox = box('.promo-banner')
        const photo = box('.promo-banner__photo-image')
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(photo.width)
        canvas.height = Math.ceil(photo.height)
        const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight)
        const drawnWidth = image.naturalWidth * scale
        const drawnHeight = image.naturalHeight * scale
        const positionY = Number.parseFloat(getComputedStyle(image).objectPosition.split(' ')[1]) / 100
        const drawnTop = (canvas.height - drawnHeight) * positionY
        const context = canvas.getContext('2d')
        context.drawImage(image, (canvas.width - drawnWidth) / 2, drawnTop, drawnWidth, drawnHeight)
        const visibleRight = Math.floor(bannerBox.right - photo.left - 5)
        return {
          width: innerWidth,
          pageWidth: document.documentElement.scrollWidth,
          hero: box('.hero'),
          banner: bannerBox,
          photo,
          chevron: box('.promo-banner__chevron'),
          polygonLeft: box('.promo-banner__polygon--left'),
          polygonRight: box('.promo-banner__polygon--right'),
          label: box('.promo-banner__label'),
          audience: box('.promo-banner__audience'),
          discount: box('.promo-banner__discount'),
          background: getComputedStyle(banner).backgroundColor,
          radius: parseFloat(getComputedStyle(banner).borderTopLeftRadius),
          overflow: getComputedStyle(banner).overflow,
          photoFit: getComputedStyle(image).objectFit,
          photoTopCrop: Math.max(0, -drawnTop / scale),
          photoSource: image.currentSrc,
          topLeftAlpha: context.getImageData(25, Math.round(bannerBox.top - photo.top + 5), 1, 1).data[3],
          rightEdgeAlpha: [0.2, 0.8].map((fraction) => context.getImageData(visibleRight, Math.round(canvas.height * fraction), 1, 1).data[3]),
          chevronLoaded: document.querySelector('.promo-banner__chevron').naturalWidth > 0,
          polygonsLoaded: [...document.querySelectorAll('.promo-banner__polygon')].every((asset) => asset.naturalWidth > 0)
        }
      })()`,
      returnByValue: true
    })
    const result = response.result?.result?.value
    if (result) return result
    await pause(50)
  }
  assert.fail(`Banner became available at ${width}px`)
}

async function edgePixels(send, url, width) {
  await measure(send, url, width)
  await send('Runtime.evaluate', { expression: "document.querySelector('.promo-banner').scrollIntoView({ block: 'center' })" })
  const screenshot = await send('Page.captureScreenshot', { format: 'png' })
  const response = await send('Runtime.evaluate', {
    expression: `(async () => {
      const image = new Image()
      image.src = 'data:image/png;base64,${screenshot.result.data}'
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      const banner = document.querySelector('.promo-banner').getBoundingClientRect()
      const triangle = document.querySelector('.promo-banner__polygon-box--left').getBoundingClientRect()
      const sample = (x, y) => [...context.getImageData(Math.round(banner.left + x), Math.round(banner.top + y), 1, 1).data].slice(0, 3)
      return { corner: sample(10, 2), leftJoin: sample(0, triangle.top - banner.top + 20), rightJoin: sample(banner.width - 1, triangle.top - banner.top + 20) }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })
  return response.result.result.value
}

test('promo banner matches its desktop and mobile Figma frames without clipping content', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-banner-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connect(profile)
    const url = server.resolvedUrls.local[0]
    const layouts = []
    for (const width of [1920, 1440, 1201, 1101, 1100, 900, 720, 577, 576, 417, 402, 350, 320]) {
      layouts.push(await measure(browser.send, url, width))
    }
    for (const layout of layouts) {
      assert.ok(layout.banner.left >= 0 && layout.banner.right <= layout.width, `${layout.width}px banner clips the viewport: ${JSON.stringify(layout)}`)
      assert.ok(layout.pageWidth <= layout.width, `${layout.width}px page scrolls horizontally: ${JSON.stringify(layout)}`)
      assert.ok(layout.radius >= 20 && layout.overflow === 'hidden', `${layout.width}px banner loses rounded clipping`)
      assert.equal(layout.background, 'rgb(18, 59, 99)')
      assert.equal(layout.photoFit, 'cover')
      assert.ok(layout.chevronLoaded && layout.polygonsLoaded, `${layout.width}px missing Figma asset`)
      if (layout.chevron.display !== 'none') {
        const seam = layout.chevron.left + layout.chevron.width / 2 - layout.photo.right
        assert.ok(Math.abs(seam) < 1, `${layout.width}px blue background leaks between the photo and chevron: ${seam}px`)
      } else {
        assert.ok(layout.rightEdgeAlpha.every((alpha) => alpha === 255), `${layout.width}px blue background shows through the stacked photo's right edge: ${layout.rightEdgeAlpha} (${layout.photoSource})`)
        if (layout.width > 576) {
          assert.ok(layout.photoTopCrop <= 30, `${layout.width}px the stacked photo crops the subjects' heads: ${layout.photoTopCrop}px`)
          assert.equal(layout.topLeftAlpha, 255, `${layout.width}px blue background shows along the stacked photo's top edge`)
        }
      }
      for (const part of [layout.label, layout.audience, layout.discount]) {
        assert.ok(part.left >= layout.banner.left && part.right <= layout.banner.right + 1, `${layout.width}px text escapes horizontally: ${JSON.stringify(layout)}`)
        assert.ok(part.top >= layout.banner.top && part.bottom <= layout.banner.bottom + 1, `${layout.width}px text escapes vertically: ${JSON.stringify(layout)}`)
      }
    }
    const desktop = layouts[0]
    assert.ok(Math.abs(desktop.banner.left - 130) < 1)
    assert.ok(Math.abs(desktop.banner.top - 1098) < 1)
    assert.ok(Math.abs(desktop.banner.width - 1660) < 1)
    assert.ok(Math.abs(desktop.banner.height - 225) < 1)
    assert.ok(Math.abs(desktop.photo.width - 756) < 1)
    assert.ok(Math.abs(desktop.photo.height - 225) < 1)
    assert.ok(Math.abs(desktop.label.left - desktop.banner.left - 887) < 2)
    assert.ok(Math.abs(desktop.label.top - desktop.banner.top - 66) < 2)
    assert.ok(Math.abs(desktop.audience.left - desktop.banner.left - 887) < 2)
    assert.ok(Math.abs(desktop.discount.left - desktop.banner.left - 1173) < 3)
    assert.ok(desktop.photoSource.endsWith('/assets/images/banner/promo-desktop.png'))
    const mobile = layouts.find((layout) => layout.width === 417)
    assert.ok(Math.abs(mobile.banner.left - 20) < 1)
    assert.ok(Math.abs(mobile.banner.top - 924) < 1)
    assert.ok(Math.abs(mobile.banner.width - 362) < 1)
    assert.ok(Math.abs(mobile.banner.height - 421) < 1)
    assert.ok(Math.abs(mobile.photo.top - mobile.banner.top + 7.5) < 1)
    assert.ok(Math.abs(mobile.photo.width - 366.5) < 1)
    assert.ok(Math.abs(mobile.photo.height - 232.5) < 1)
    assert.ok(Math.abs(mobile.label.left - mobile.banner.left - 21) < 1)
    assert.ok(Math.abs(mobile.label.top - mobile.banner.top - 275) < 1)
    assert.ok(Math.abs(mobile.audience.top - mobile.banner.top - 314) < 2)
    assert.ok(Math.abs(mobile.discount.top - mobile.banner.top - 350) < 2)
    assert.ok(mobile.photoSource.endsWith('/assets/images/banner/promo-mobile.png'))
    for (const width of [320, 417, 576, 822, 1100, 1150]) {
      const pixels = await edgePixels(browser.send, url, width)
      assert.ok(pixels.corner[0] >= 160, `${width}px photo corner exposes the blue banner background: ${pixels.corner}`)
      assert.deepEqual(pixels.rightJoin, [198, 225, 49], `${width}px triangle leaves a strip along the right edge: ${pixels.rightJoin}`)
      assert.deepEqual(pixels.leftJoin, [198, 225, 49], `${width}px triangle leaves a strip along the left edge: ${pixels.leftJoin}`)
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
