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

test('FAQ follows completed works and switches the open answer', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-faq-'))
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
          const section = document.querySelector('.faq')
          if (!section || document.fonts.status !== 'loaded') return null
          const box = (element) => {
            const rect = element.getBoundingClientRect()
            return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
          }
          const items = [...section.querySelectorAll('.faq__item')]
          return {
            section: box(section), heading: box(section.querySelector('.faq__heading')),
            panel: box(section.querySelector('.faq__panel')),
            questions: items.map((item) => box(item.querySelector('summary'))),
            open: items.map((item) => item.open),
            answer: items[2].querySelector('.faq__answer').textContent.trim(),
            answerVisible: items[2].querySelector('.faq__answer').getBoundingClientRect().height > 0,
            precedingBottom: box(document.querySelector('.completed-works')).y + box(document.querySelector('.completed-works')).height,
            viewport: document.documentElement.clientWidth,
            pageWidth: document.documentElement.scrollWidth
          }
        })()`)
        if (result) return result
        await pause(50)
      }
      assert.fail(`FAQ loaded at ${width}px`)
    }
    const desktop = await inspect(1920)
    assert.deepEqual(desktop.open, [false, false, true, false])
    assert.match(desktop.answer, /замена моторного масла будет для Вас бесплатной/)
    assert.ok(desktop.answerVisible)
    assert.deepEqual([desktop.section.x, desktop.heading.height, desktop.panel.x, desktop.panel.width, Math.round(desktop.panel.y - desktop.section.y)], [130, 47, 130, 1660, 87])
    assert.equal(Math.round(desktop.panel.height), 498)
    assert.deepEqual(desktop.questions.map((question) => Math.round(question.y - desktop.section.y)), [107, 206, 305, 486])
    assert.equal(Math.round(desktop.section.y - desktop.precedingBottom), 120)
    const icons = await evaluate(`(() => [...document.querySelectorAll('.faq__chevron')].map((image) => ({ width: image.naturalWidth, height: image.naturalHeight, loaded: image.complete })))()`)
    assert.ok(icons.every((icon) => icon.loaded && icon.width === 9 && icon.height === 16))

    const mobile = await inspect(417)
    assert.deepEqual([mobile.section.x, mobile.section.width, mobile.heading.height, mobile.panel.width, Math.round(mobile.panel.y - mobile.section.y)], [20, 362, 78, 362, 104])
    assert.equal(Math.round(mobile.panel.height), 644)
    assert.equal(Math.round(mobile.section.y - mobile.precedingBottom), 60)
    assert.deepEqual(mobile.questions.slice(0, 3).map((question) => [Math.round(question.y - mobile.panel.y), Math.round(question.height)]), [[10, 139], [163, 85], [262, 111]])
    assert.equal(Math.round(mobile.questions[3].y - mobile.panel.y), 549)
    assert.ok(mobile.answerVisible)
    assert.ok(mobile.pageWidth <= mobile.viewport)

    const opened = await evaluate(`(() => {
      const items = [...document.querySelectorAll('.faq__item')]
      const previousHeight = items[2].querySelector('.faq__answer').getBoundingClientRect().height
      items[0].querySelector('summary').click()
      return { previousHeight, placeholder: items[0].querySelector('.faq__answer').textContent.trim() }
    })()`)
    assert.equal(opened.placeholder, 'Ответ появится позже.')
    const expanding = await evaluate(`(() => {
      const items = [...document.querySelectorAll('.faq__item')]
      for (const item of [items[0], items[2]]) {
        item.querySelector('.faq__answer').getAnimations().forEach((animation) => { animation.currentTime = 90 })
      }
      return {
        entering: items[0].querySelector('.faq__answer').getBoundingClientRect().height,
        leaving: items[2].querySelector('.faq__answer').getBoundingClientRect().height
      }
    })()`)
    assert.ok(expanding.entering > 0, 'new answer has started opening')
    assert.ok(expanding.leaving > 0 && expanding.leaving < opened.previousHeight, 'previous answer is closing smoothly')
    await evaluate(`document.querySelectorAll('.faq__answer').forEach((answer) => answer.getAnimations().forEach((animation) => animation.finish()))`)
    await pause(20)
    const settled = await evaluate(`(() => [...document.querySelectorAll('.faq__item')].map((item) => item.open))()`)
    assert.deepEqual(settled, [true, false, false, false])
    await evaluate(`document.querySelector('.faq__item summary').click()`)
    const closingHeight = await evaluate(`(() => {
      const answer = document.querySelector('.faq__answer')
      const animation = answer.getAnimations()[0]
      animation.currentTime = 90
      return answer.getBoundingClientRect().height
    })()`)
    assert.ok(closingHeight > 0 && closingHeight < expanding.entering + 100, 'answer closes over time')
    await evaluate(`document.querySelector('.faq__answer').getAnimations()[0].finish()`)
    await pause(20)
    const allClosed = await evaluate(`([...document.querySelectorAll('.faq__item')]).every((item) => !item.open)`)
    assert.equal(allClosed, true)

    for (const width of [320, 375, 576, 768, 1200]) {
      const frame = await inspect(width)
      assert.ok(frame.pageWidth <= frame.viewport, `${width}px horizontal overflow`)
      assert.ok(frame.section.y >= frame.precedingBottom, `${width}px overlap`)
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
