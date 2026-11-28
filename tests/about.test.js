import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('about section is injected after services with the Figma content and local image', async () => {
  const [page, main, styles, section, css, image] = await Promise.all([
    readFile(join(root, 'index.html'), 'utf8'),
    readFile(join(root, 'assets/main.js'), 'utf8'),
    readFile(join(root, 'assets/main.css'), 'utf8'),
    readFile(join(root, 'assets/components/about/about.html'), 'utf8'),
    readFile(join(root, 'assets/components/about/about.css'), 'utf8'),
    stat(join(root, 'public/assets/images/about/garage.png'))
  ])
  assert.match(page, /data-component="services"[\s\S]*data-component="about"/)
  assert.match(main, /aboutTemplate/)
  assert.match(styles, /components\/about\/about\.css/)
  assert.match(section, /О НАШЕМ АВТОСЕРВИСЕ/)
  assert.match(section, /Основные преимущества обращения в «Рулевой»/)
  assert.match(section, /Сервис технического обслуживания/)
  assert.match(section, /Предоставляем гарантии до двух лет/)
  assert.match(section, /ПОДРОБНЕЕ/)
  assert.match(css, /@media \(max-width: 576px\)/)
  assert.ok(image.size > 0)
})

test('about frame follows desktop and mobile Figma geometry', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-about-test-'))
  const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } })
  let chrome
  let socket
  try {
    await server.listen()
    chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' })
    let port
    for (let attempt = 0; attempt < 400; attempt += 1) {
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
    async function inspect(width) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: server.resolvedUrls.local[0] })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const section = document.querySelector('.about')
            const image = section?.querySelector('.about__image')
            section?.scrollIntoView()
            if (!section || !image?.complete || !image.naturalWidth || document.fonts.status !== 'loaded') return null
            const box = (selector) => {
              const rect = section.querySelector(selector).getBoundingClientRect()
              return { x: rect.x - section.getBoundingClientRect().x, y: rect.y - section.getBoundingClientRect().y, width: rect.width, height: rect.height, right: rect.right }
            }
            const rect = section.getBoundingClientRect()
            const heading = section.querySelector('.about__heading')
            const canvas = document.createElement('canvas')
            const context = canvas.getContext('2d')
            context.font = getComputedStyle(heading).font
            const button = section.querySelector('.about__more')
            return { viewport: innerWidth, pageWidth: document.documentElement.scrollWidth, servicesBottom: document.querySelector('.services').getBoundingClientRect().bottom + scrollY, section: { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }, heading: box('.about__heading'), headingTextWidth: context.measureText(heading.textContent).width, headingFont: getComputedStyle(heading).font, photo: box('.about__photo'), intro: box('.about__intro'), advantages: box('.about__advantages'), listItems: [...section.querySelectorAll('.about__item')].map((item) => ({ height: item.getBoundingClientRect().height, textWidth: item.lastElementChild.getBoundingClientRect().width })), service: box('.about__service'), serviceHeading: box('.about__service .about__subheading'), serviceText: box('.about__description'), button: box('.about__more'), buttonHref: button.getAttribute('href'), buttonDecoration: getComputedStyle(button).textDecorationLine, image: box('.about__image'), imageRatio: image.naturalWidth / image.naturalHeight, imageFit: getComputedStyle(image).objectFit, radius: getComputedStyle(section.querySelector('.about__photo')).borderTopLeftRadius }
          })()`,
          returnByValue: true
        })
        const result = response.result?.result?.value
        if (result) return result
        await pause(50)
      }
      assert.fail(`About loaded at ${width}px`)
    }
    const layouts = []
    for (const width of [1920, 1440, 1100, 768, 577, 576, 417, 375, 320]) layouts.push(await inspect(width))
    for (const layout of layouts) {
      assert.ok(layout.pageWidth <= layout.viewport, `${layout.viewport}px horizontal overflow: ${JSON.stringify(layout)}`)
      assert.equal(layout.radius, '20px')
      assert.ok(Math.abs(layout.imageRatio - 1672 / 941) < 0.001)
      assert.equal(layout.imageFit, 'cover', `${layout.viewport}px photo distorts its source image`)
    }
    const desktop = layouts[0]
    assert.ok(Math.abs(desktop.section.x - 130) < 1)
    assert.ok(Math.abs(desktop.section.y - 2310) < 1)
    assert.ok(Math.abs(desktop.section.width - 1660) < 1)
    assert.ok(Math.abs(desktop.section.height - 752) < 1)
    assert.ok(Math.abs(desktop.photo.x - 962) < 1)
    assert.ok(Math.abs(desktop.photo.y - 87) < 1)
    assert.ok(Math.abs(desktop.photo.width - 698) < 1)
    assert.ok(Math.abs(desktop.intro.y - 87) < 1)
    assert.ok(Math.abs(desktop.intro.height - 70) < 2, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.advantages.y - 188) < 1)
    assert.ok(Math.abs(desktop.advantages.height - 279) < 3, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.service.y - 499) < 1)
    assert.ok(Math.abs(desktop.service.height - 136) < 3, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.button.y - 695) < 1)
    assert.equal(desktop.buttonHref, './about.html')
    assert.equal(desktop.buttonDecoration, 'none')
    const mobile = layouts.find((layout) => layout.viewport === 417)
    assert.ok(Math.abs(mobile.section.x - 20) < 1)
    assert.ok(Math.abs(mobile.section.y - mobile.servicesBottom - 60) < 1)
    assert.ok(Math.abs(mobile.section.width - 362) < 1)
    assert.ok(Math.abs(mobile.section.height - 1551) < 1)
    assert.ok(Math.abs(mobile.photo.y - 65) < 1, JSON.stringify(mobile))
    assert.ok(Math.abs(mobile.photo.width - 362) < 1)
    assert.ok(Math.abs(mobile.photo.height - 340) < 1)
    assert.ok(Math.abs(mobile.intro.y - 435) < 1)
    assert.ok(Math.abs(mobile.advantages.y - 635) < 2)
    assert.ok(Math.abs(mobile.service.y - 1229) < 3, JSON.stringify(mobile))
    assert.ok(Math.abs(mobile.button.y - 1494) < 3, JSON.stringify(mobile))
    assert.equal(mobile.buttonHref, './about.html')
    await send('Runtime.evaluate', { expression: "document.querySelector('.about__more').click()" })
    let destination
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const response = await send('Runtime.evaluate', { expression: "({ path: location.pathname, heading: document.querySelector('.about-service__heading')?.textContent || '' })", returnByValue: true })
      destination = response.result?.result?.value
      if (destination?.path.endsWith('/about.html') && destination.heading) break
      await pause(50)
    }
    assert.ok(destination?.path.endsWith('/about.html') && destination.heading, JSON.stringify(destination))
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
