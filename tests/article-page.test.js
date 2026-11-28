import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('article remains readable and related posts swipe on mobile', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-article-'))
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
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width <= 576 })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}article.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const state = await evaluate(`(() => {
          const article = document.querySelector('.article')
          const related = document.querySelector('.article-related')
          if (!article || !related || document.fonts.status !== 'loaded') return null
          return {
            title: document.querySelector('h1')?.textContent.trim(),
            breadcrumb: document.querySelector('.breadcrumbs')?.textContent.trim(),
            headings: article.querySelectorAll('.article__section h2').length,
            toc: article.querySelectorAll('.article__toc a').length,
            related: related.querySelectorAll('.blog__card').length,
            images: [...article.querySelectorAll('img')].every((image) => image.complete && image.naturalWidth > 0),
            photos: (() => {
              const upper = article.querySelector('.article__intro-figure').getBoundingClientRect()
              const lower = article.querySelector('.article__signs-figure').getBoundingClientRect()
              const image = article.querySelector('.article__signs-figure img')
              const imageRect = image.getBoundingClientRect()
              return { upper: { width: upper.width, height: upper.height }, lower: { width: lower.width, height: lower.height }, image: { width: imageRect.width, height: imageRect.height }, fit: getComputedStyle(image).objectFit, radius: getComputedStyle(article.querySelector('.article__signs-figure')).borderRadius }
            })(),
            share: [...article.querySelectorAll('.article__share-links > *')].map((link) => link.getAttribute('aria-label')),
            okShare: (() => {
              const link = article.querySelector('[data-share="ok"]')
              if (!link) return null
              const image = link.querySelector('img')
              const rect = link.getBoundingClientRect()
              const target = new URL(link.href)
              return { host: target.host, path: target.pathname, url: target.searchParams.get('url'), title: target.searchParams.get('title'), loaded: image.complete && image.naturalWidth > 0, width: rect.width, height: rect.height, articleUrl: location.href }
            })(),
            swiper: Boolean(related.querySelector('.article-related__viewport')?.swiper?.initialized),
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            overflowers: [...document.querySelectorAll('main *')].filter((element) => { const rect = element.getBoundingClientRect(); return rect.right > document.documentElement.clientWidth + 1 || rect.left < -1 }).slice(0, 10).map((element) => ({ className: element.className, right: element.getBoundingClientRect().right, left: element.getBoundingClientRect().left })),
            footer: Boolean(document.querySelector('.footer'))
          }
        })()`)
        if (state) return state
        await pause(50)
      }
      assert.fail(`Article did not load at ${width}px`)
    }
    const capture = async (name, width, height, y = 0) => {
      if (!process.env.ARTICLE_SCREENSHOT_DIR) return
      const response = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y, width, height, scale: 1 } })
      await writeFile(join(process.env.ARTICLE_SCREENSHOT_DIR, name), Buffer.from(response.result.data, 'base64'))
    }
    const desktop = await inspect(1920)
    await capture('article-desktop.png', 1920, 1900)
    await evaluate(`document.querySelector('.article-related').scrollIntoView()`)
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (await evaluate(`[...document.querySelectorAll('.article-related .blog__image')].every((image) => image.complete && image.naturalWidth > 0)`)) break
      await pause(50)
    }
    const desktopRelatedY = await evaluate(`Math.max(0, document.querySelector('.article-related').getBoundingClientRect().top + scrollY - 80)`)
    await capture('article-related-desktop.png', 1920, 850, desktopRelatedY)
    assert.equal(desktop.title, 'Как и зачем менять антифриз')
    assert.match(desktop.breadcrumb, /Главная[\s\S]*Блог[\s\S]*Как и зачем менять антифриз/)
    assert.equal(desktop.headings, 5)
    assert.equal(desktop.toc, 5)
    assert.equal(desktop.related, 4)
    assert.equal(desktop.images, true)
    assert.deepEqual(desktop.share, [
      'Поделиться во ВКонтакте',
      'Поделиться в Telegram',
      'Поделиться в Одноклассниках',
      'Поделиться в WhatsApp',
      'Поделиться в Viber',
      'Скопировать ссылку на статью'
    ])
    assert.ok(desktop.okShare, 'Одноклассники отсутствуют в блоке публикации')
    assert.deepEqual(desktop.okShare, {
      host: 'connect.ok.ru',
      path: '/offer',
      url: desktop.okShare.articleUrl,
      title: 'Как и зачем менять антифриз',
      loaded: true,
      width: 40,
      height: 40,
      articleUrl: desktop.okShare.articleUrl
    })
    assert.equal(desktop.swiper, false)
    assert.equal(desktop.overflow, false, JSON.stringify(desktop.overflowers))
    assert.equal(desktop.footer, true)
    for (const width of [768, 402, 320]) {
      const state = await inspect(width)
      assert.equal(state.overflow, false, `Horizontal overflow at ${width}px`)
      assert.equal(state.images, true)
      if (width === 402) {
        assert.deepEqual(state.photos.lower, { width: 362, height: 340 })
        assert.deepEqual(state.photos.image, state.photos.lower)
        assert.deepEqual(state.photos.lower, state.photos.upper)
        assert.equal(state.photos.fit, 'cover')
        assert.equal(state.photos.radius, '20px')
      }
      if (width === 320) {
        assert.equal(state.photos.lower.width, state.photos.upper.width)
        assert.equal(state.photos.lower.height, state.photos.upper.height)
      }
      if (width === 402) {
        await capture('article-mobile.png', 402, 2100)
        await evaluate(`document.querySelector('.article-related').scrollIntoView()`)
        for (let attempt = 0; attempt < 50; attempt += 1) {
          if (await evaluate(`document.querySelector('.article-related .blog__image').complete && document.querySelector('.article-related .blog__image').naturalWidth > 0`)) break
          await pause(50)
        }
        const mobileRelatedY = await evaluate(`Math.max(0, document.querySelector('.article-related').getBoundingClientRect().top + scrollY - 80)`)
        await capture('article-related-mobile.png', 402, 900, mobileRelatedY)
        assert.equal(state.swiper, true)
        const before = await evaluate(`document.querySelector('.article-related__viewport').swiper.activeIndex`)
        await evaluate(`document.querySelector('.article-related__next').click()`)
        await pause(500)
        const after = await evaluate(`document.querySelector('.article-related__viewport').swiper.activeIndex`)
        assert.notEqual(after, before)
        await send('Emulation.setTouchEmulationEnabled', { enabled: true })
        const touch = await evaluate(`(() => { const viewport = document.querySelector('.article-related__viewport'); viewport.scrollIntoView({ block: 'center' }); const rect = viewport.getBoundingClientRect(); return { x: rect.left + rect.width - 30, y: rect.top + 100, index: viewport.swiper.activeIndex } })()`)
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touch.x, y: touch.y }] })
        for (let step = 1; step <= 6; step += 1) {
          await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touch.x - step * 30, y: touch.y }] })
        }
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await pause(500)
        const swiped = await evaluate(`document.querySelector('.article-related__viewport').swiper.activeIndex`)
        assert.notEqual(swiped, touch.index)
        const destination = await evaluate(`document.querySelector('.article__toc a').getAttribute('href')`)
        assert.ok(await evaluate(`Boolean(document.querySelector(${JSON.stringify(destination)}))`))
      }
    }
  } finally {
    socket?.close()
    chrome?.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
})
