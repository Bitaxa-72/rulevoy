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

async function withPage(run) {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-panels-test-'))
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
    const navigate = async (width, height) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: server.resolvedUrls.local[0] })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await evaluate("document.readyState === 'complete' && document.fonts.status === 'loaded' && !!document.querySelector('.menu__search')")) return
        await pause(50)
      }
      assert.fail(`Page loaded at ${width}px`)
    }
    await run({ send, evaluate, navigate })
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

test('desktop search opens its Figma overlay, focuses the field and closes with Escape', async () => {
  await withPage(async ({ send, evaluate, navigate }) => {
    await navigate(1920, 978)
    await evaluate("document.querySelector('.menu__search').click()")
    const state = await evaluate(`(() => {
      const panel = document.querySelector('.site-search')
      if (!panel) return null
      const rect = panel.getBoundingClientRect()
      const field = panel.querySelector('input')
      return { open: panel.open, x: rect.x, y: rect.y, width: rect.width, height: rect.height, focused: document.activeElement === field, locked: document.body.classList.contains('page--dialog-open') }
    })()`)
    assert.ok(state, 'search panel exists')
    assert.equal(state.open, true)
    assert.equal(state.focused, true)
    assert.equal(state.locked, true)
    assert.ok(Math.abs(state.x - 117) < 1)
    assert.ok(Math.abs(state.y - 89) < 1)
    assert.ok(Math.abs(state.width - 1660) < 1)
    assert.ok(Math.abs(state.height - 268) < 1)
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    assert.equal(await evaluate("document.querySelector('.site-search').open"), false)
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if (await evaluate("document.activeElement === document.querySelector('.menu__search')")) break
      await pause(25)
    }
    assert.equal(await evaluate("document.activeElement === document.querySelector('.menu__search')"), true)
  })
})

test('mobile search replaces the menu content and resets when the burger closes', async () => {
  await withPage(async ({ evaluate, navigate }) => {
    await navigate(402, 800)
    await evaluate("document.querySelector('.header__menu').click()")
    await evaluate("document.querySelector('.mobile-menu__search').click()")
    const state = await evaluate(`(() => {
      const view = document.querySelector('.mobile-menu__search-view')
      if (!view) return null
      const box = (selector) => { const r = view.querySelector(selector).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
      return { visible: !view.hidden, menuHidden: document.querySelector('.mobile-menu__content').hidden, title: box('.mobile-menu__search-heading'), field: box('.mobile-menu__search-field'), button: box('.mobile-menu__search-submit'), focused: document.activeElement === view.querySelector('input') }
    })()`)
    assert.ok(state, 'mobile search view exists')
    assert.equal(state.visible, true)
    assert.equal(state.menuHidden, true)
    assert.equal(state.focused, true)
    assert.ok(Math.abs(state.title.x - 20) < 1 && Math.abs(state.title.y - 116) < 1)
    assert.ok(Math.abs(state.field.x - 20) < 1 && Math.abs(state.field.y - 169) < 1)
    assert.ok(Math.abs(state.field.width - 361) < 1 && Math.abs(state.field.height - 57) < 1)
    assert.ok(Math.abs(state.button.y - 244) < 1 && Math.abs(state.button.height - 57) < 1)
    await evaluate("document.querySelector('.header__menu').click()")
    await evaluate("document.querySelector('.header__menu').click()")
    assert.equal(await evaluate("document.querySelector('.mobile-menu__search-view').hidden"), true)
    assert.equal(await evaluate("document.querySelector('.mobile-menu__content').hidden"), false)
  })
})

test('mobile search fills the available width at 550px', async () => {
  await withPage(async ({ evaluate, navigate }) => {
    await navigate(550, 824)
    await evaluate("document.querySelector('.header__menu').click()")
    await evaluate("document.querySelector('.mobile-menu__search').click()")
    const state = await evaluate(`(() => {
      const view = document.querySelector('.mobile-menu__search-view')
      const field = view.querySelector('.mobile-menu__search-field').getBoundingClientRect()
      const button = view.querySelector('.mobile-menu__search-submit').getBoundingClientRect()
      return { field: { x: field.x, right: field.right, width: field.width }, button: { x: button.x, right: button.right, width: button.width } }
    })()`)
    assert.ok(Math.abs(state.field.x - 20) < 1, JSON.stringify(state))
    assert.ok(Math.abs(state.field.right - 529) < 1, JSON.stringify(state))
    assert.ok(Math.abs(state.button.x - state.field.x) < 1, JSON.stringify(state))
    assert.ok(Math.abs(state.button.width - state.field.width) < 1, JSON.stringify(state))
  })
})

test('request form opens from header and remains inside small viewports', async () => {
  await withPage(async ({ evaluate, navigate }) => {
    for (const [width, height] of [[1920, 978], [1024, 768], [402, 700], [320, 568]]) {
      await navigate(width, height)
      if (width <= 840) await evaluate("document.querySelector('.header__menu').click()")
      const trigger = width <= 840 ? '.mobile-menu__button--request' : '.header__button--request'
      await evaluate(`document.querySelector('${trigger}').click()`)
      const state = await evaluate(`(() => {
        const modal = document.querySelector('.request-modal')
        if (!modal) return null
        const r = modal.getBoundingClientRect()
        const box = (selector) => { const b = modal.querySelector(selector).getBoundingClientRect(); return { x: b.x - r.x, y: b.y - r.y, width: b.width, height: b.height } }
        return { open: modal.open, x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, scrollHeight: modal.scrollHeight, clientHeight: modal.clientHeight, fields: [...modal.querySelectorAll('input[type="text"], input[type="tel"], input[type="email"]')].length, focused: document.activeElement === modal.querySelector('input[type="text"]'), title: box('.request-modal__heading'), name: box('.request-modal__field'), submit: box('.request-modal__submit'), consent: box('.request-modal__consent'), backdrop: getComputedStyle(modal, '::backdrop').backgroundColor }
      })()`)
      assert.ok(state, 'request modal exists')
      assert.equal(state.open, true)
      assert.equal(state.fields, 4)
      assert.equal(state.focused, true)
      assert.equal(state.backdrop, 'rgba(0, 0, 0, 0.6)')
      assert.ok(state.x >= 0 && state.right <= width && state.y >= 0 && state.bottom <= height, `${width}x${height}: ${JSON.stringify(state)}`)
      assert.ok(state.scrollHeight <= state.clientHeight + 1, `${width}x${height}: request content scrolls: ${JSON.stringify(state)}`)
      if (width === 1920) {
        assert.ok(Math.abs(state.width - 680) < 1)
        assert.ok(Math.abs(state.height - 437) < 1)
        assert.ok(Math.abs(state.title.x - 40) < 1 && Math.abs(state.title.y - 40) < 1)
        assert.ok(Math.abs(state.name.x - 40) < 1 && Math.abs(state.name.y - 137) < 1)
        assert.ok(Math.abs(state.submit.x - 341) < 1 && Math.abs(state.submit.y - 297) < 1)
        assert.ok(Math.abs(state.consent.x - 40) < 1 && Math.abs(state.consent.y - 374) < 1)
      }
    }
  })
})

test('opening either desktop dialog preserves page width, position and scroll offset', async () => {
  await withPage(async ({ evaluate, navigate }) => {
    await navigate(1440, 800)
    for (const [trigger, dialog] of [['.menu__search', '.site-search'], ['.header__button--request', '.request-modal']]) {
      await evaluate('window.scrollTo(0, 400)')
      const before = await evaluate(`(() => {
        const box = document.querySelector('.hero__content').getBoundingClientRect()
        return { contentWidth: document.body.clientWidth - parseFloat(getComputedStyle(document.body).paddingRight), scrollY, x: box.x, y: box.y, width: box.width, headerWidth: document.querySelector('.header__container').getBoundingClientRect().width }
      })()`)
      await evaluate(`document.querySelector('${trigger}').click()`)
      const opened = await evaluate(`(() => {
        const box = document.querySelector('.hero__content').getBoundingClientRect()
        return { contentWidth: document.body.clientWidth - parseFloat(getComputedStyle(document.body).paddingRight), scrollY, x: box.x, y: box.y, width: box.width, headerWidth: document.querySelector('.header__container').getBoundingClientRect().width }
      })()`)
      assert.deepEqual(opened, before, `${dialog} opening shifted the page: ${JSON.stringify({ before, opened })}`)
      await evaluate(`document.querySelector('${dialog}').close()`)
      for (let attempt = 0; attempt < 20; attempt += 1) {
        if (await evaluate("!document.body.classList.contains('page--dialog-open')")) break
        await pause(25)
      }
      const closed = await evaluate(`(() => {
        const box = document.querySelector('.hero__content').getBoundingClientRect()
        return { contentWidth: document.body.clientWidth - parseFloat(getComputedStyle(document.body).paddingRight), scrollY, x: box.x, y: box.y, width: box.width, headerWidth: document.querySelector('.header__container').getBoundingClientRect().width }
      })()`)
      assert.deepEqual(closed, before, `${dialog} closing shifted the page: ${JSON.stringify({ before, closed })}`)
    }
  })
})
