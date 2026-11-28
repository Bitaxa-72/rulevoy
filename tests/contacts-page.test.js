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

test('contacts page has shared shell, current breadcrumbs and heading at desktop and mobile widths', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-contacts-page-'))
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
    for (const width of [1920, 402]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}contacts.html` })
      let result
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const heading = document.querySelector('main h1')
            const crumbs = document.querySelector('.breadcrumbs')
            const contacts = document.querySelector('main .contacts')
            const video = document.querySelector('main .contact-video')
            const footer = document.querySelector('.footer')
            if (!heading || !crumbs || !footer || document.fonts.status !== 'loaded') return null
            const rect = (element) => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height } }
            return {
              title: document.title,
              heading: heading.textContent.trim(),
              headingRect: rect(heading),
              crumbsRect: rect(crumbs),
              home: crumbs.querySelector('a')?.getAttribute('href'),
              current: crumbs.querySelector('[aria-current="page"]')?.textContent.trim(),
              sections: document.querySelectorAll('main section').length,
              contacts: contacts ? rect(contacts.querySelector('.contacts__content')) : null,
              card: contacts ? rect(contacts.querySelector('.contacts__card')) : null,
              map: contacts ? rect(contacts.querySelector('.contacts__map')) : null,
              video: video ? rect(video) : null,
              videoHeading: video?.querySelector('h2')?.textContent.trim(),
              videoPoster: video?.querySelector('.contact-video__image')?.getAttribute('src'),
              videoPosterLoaded: video?.querySelector('.contact-video__image')?.naturalWidth > 0,
              videoPlay: video ? rect(video.querySelector('.contact-video__play')) : null,
              videoElementCount: video?.querySelectorAll('video').length,
              duplicateHeading: contacts ? Boolean(contacts.querySelector('.contacts__heading')) : null,
              sectionLabelled: contacts ? Boolean(document.getElementById(contacts.getAttribute('aria-labelledby'))) : null,
              phone: contacts?.querySelector('.contacts__phone')?.getAttribute('href'),
              routeCount: contacts?.querySelectorAll('.contacts__route').length,
              mapFrame: contacts?.querySelector('.contacts__map-frame')?.getAttribute('src'),
              footerY: rect(footer).y,
              shell: ['.header', '.menu', '.footer'].every((selector) => Boolean(document.querySelector(selector))),
              links: [...document.querySelectorAll('.menu__link, .mobile-menu__link, .footer__link')].filter((link) => link.textContent.trim() === 'Контакты').map((link) => link.getAttribute('href')),
              viewport: document.documentElement.clientWidth,
              pageWidth: document.documentElement.scrollWidth
            }
          })()`,
          returnByValue: true
        })
        result = response.result?.result?.value
        if (result) break
        await pause(50)
      }
      assert.ok(result, `Contacts page did not load at ${width}px`)
      assert.match(result.title, /Контакты/)
      assert.equal(result.heading, 'Контакты')
      assert.equal(result.home, './index.html')
      assert.equal(result.current, '/ Контакты')
      assert.equal(result.sections, 2)
      assert.equal(result.duplicateHeading, false)
      assert.equal(result.sectionLabelled, true)
      assert.equal(result.phone, 'tel:+73412770949')
      assert.equal(result.routeCount, 2)
      assert.match(result.mapFrame, /yandex\.ru\/map-widget/)
      assert.ok(result.shell)
      assert.equal(result.videoHeading, '\u041a\u0410\u041a \u041d\u0410\u0421 \u041d\u0410\u0419\u0422\u0418 \u041d\u0410 \u0410\u0412\u0422\u041e\u041c\u041e\u0411\u0418\u041b\u0415')
      assert.ok(result.videoPoster?.startsWith('/assets/images/'))
      assert.equal(result.videoPosterLoaded, true)
      assert.equal(result.videoElementCount, 0)
      assert.deepEqual(result.links, ['./contacts.html', './contacts.html', './contacts.html'])
      assert.ok(result.pageWidth <= result.viewport, JSON.stringify(result))
      const expectedX = width === 1920 ? 130 : 20
      assert.ok(Math.abs(result.headingRect.x - expectedX) <= 1, JSON.stringify(result))
      assert.ok(Math.abs(result.crumbsRect.x - (width === 1920 ? 131 : 20)) <= 1, JSON.stringify(result))
      assert.ok(result.footerY - (result.map.y + result.map.height) >= 60, JSON.stringify(result))
      if (width === 1920) {
        assert.ok(Math.abs(result.video.y - 969) <= 1, JSON.stringify(result.video))
        assert.equal(result.video.width, 1660)
        assert.equal(result.videoPlay.width, 122)
        for (const [box, expectedX, expectedWidth] of [[result.contacts, 130, 1660], [result.card, 130, 540], [result.map, 690, 1100]]) {
          assert.ok(Math.abs(box.x - expectedX) <= 1 && Math.abs(box.y - 383) <= 1, JSON.stringify(box))
          assert.equal(box.width, expectedWidth)
          assert.equal(box.height, 466)
        }
      } else {
        assert.ok(Math.abs(result.video.y - 1008) <= 1, JSON.stringify(result.video))
        assert.equal(result.video.width, 362)
        assert.equal(result.videoPlay.width, 60)
        assert.equal(result.contacts.x, 20)
        assert.ok(result.card.y >= result.headingRect.y + result.headingRect.height + 20, JSON.stringify(result))
        assert.ok(result.map.y > result.card.y + result.card.height, JSON.stringify(result))
      }
      const position = await send('Runtime.evaluate', {
        expression: `(() => {
          const button = document.querySelector('.contact-video__play')
          button.scrollIntoView({ block: 'center' })
          const r = button.getBoundingClientRect()
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
        })()`,
        returnByValue: true
      })
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...position.result.result.value })
      await pause(450)
      const hover = await send('Runtime.evaluate', {
        expression: `getComputedStyle(document.querySelector('.contact-video__play-icon--hover')).opacity`,
        returnByValue: true
      })
      assert.ok(Number(hover.result.result.value) > 0.95)
      const click = await send('Runtime.evaluate', {
        expression: `(() => {
          document.querySelector('.contact-video__play').click()
          return document.querySelector('.contact-video__notice').hidden
        })()`,
        returnByValue: true
      })
      assert.equal(click.result.result.value, false)
    }
  } finally {
    socket?.close()
    chrome?.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
