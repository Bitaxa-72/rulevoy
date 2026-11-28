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

async function connectToChrome(profile) {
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

async function measureHeader(send, url, width) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 300, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url })

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await send('Runtime.evaluate', {
      expression: `(() => {
        const business = document.querySelector('.header__button--business')
        const request = document.querySelector('.header__button--request')
        const location = document.querySelector('.header__location')
        const tagline = document.querySelector('.header__tagline')
        const contact = document.querySelector('.header__contact')
        const burger = document.querySelector('.header__menu')
        if (!business || !request || !location || document.readyState !== 'complete') return null
        if (document.fonts.status !== 'loaded') return null
        const geometry = (element) => {
          const rect = element.getBoundingClientRect()
          return {
            visible: getComputedStyle(element).display !== 'none',
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            centerY: (rect.top + rect.bottom) / 2
          }
        }
        const textInsets = (element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const text = range.getBoundingClientRect()
          const box = element.getBoundingClientRect()
          return { left: text.left - box.left, right: box.right - text.right }
        }
        return {
          viewport: innerWidth,
          headerHeight: document.querySelector('.header').getBoundingClientRect().height,
          headerBottom: document.querySelector('.header').getBoundingClientRect().bottom,
          heroTop: document.querySelector('.hero').getBoundingClientRect().top,
          containerLeft: document.querySelector('.header__container').getBoundingClientRect().left,
          containerWidth: document.querySelector('.header__container').getBoundingClientRect().width,
          menuLeft: document.querySelector('.menu').getBoundingClientRect().left,
          menuTop: document.querySelector('.menu').getBoundingClientRect().top,
          menuWidth: document.querySelector('.menu').getBoundingClientRect().width,
          menuVisible: getComputedStyle(document.querySelector('.menu')).display !== 'none',
          drawerActionsVisible: getComputedStyle(document.querySelector('.mobile-menu__actions')).display !== 'none',
          gap: request.getBoundingClientRect().left - business.getBoundingClientRect().right,
          parts: {
            logo: geometry(document.querySelector('.header__logo')),
            separator: geometry(document.querySelector('.header__separator')),
            tagline: geometry(tagline),
            location: geometry(location),
            contact: geometry(contact),
            business: geometry(business),
            request: geometry(request)
          },
          fontSizes: {
            tagline: parseFloat(getComputedStyle(tagline).fontSize),
            business: parseFloat(getComputedStyle(business).fontSize),
            request: parseFloat(getComputedStyle(request).fontSize)
          },
          buttonTextInsets: {
            business: textInsets(business),
            request: textInsets(request)
          },
          burgerVisible: getComputedStyle(burger).display !== 'none',
          burgerRight: burger.getBoundingClientRect().right
        }
      })()`,
      returnByValue: true
    })
    const result = response.result?.result?.value
    if (result) return result
    await pause(50)
  }
  assert.fail('Header became available in the browser')
}

test('header keeps Figma geometry and all desktop elements in one row', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-header-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connectToChrome(profile)
    const url = server.resolvedUrls.local[0]
    const desktop = await measureHeader(browser.send, url, 1920)
    const desktopWidths = []
    const widths = new Set([1919, 1710, 1708, 1707, 1668, 1592, 1580, 1500, 1400, 1201])
    for (let width = 1201; width <= 1707; width += 16) widths.add(width)
    for (const width of [...widths].sort((left, right) => left - right)) {
      desktopWidths.push({ width, layout: await measureHeader(browser.send, url, width) })
    }
    const boundary = await measureHeader(browser.send, url, 1200)
    const tablet = await measureHeader(browser.send, url, 1174)
    const lastTabletActions = await measureHeader(browser.send, url, 841)
    const firstDrawerActions = await measureHeader(browser.send, url, 840)
    const narrowTablet = await measureHeader(browser.send, url, 577)
    const mobile = await measureHeader(browser.send, url, 402)

    assert.ok(Math.abs(desktop.containerLeft - 130) < 0.5, `1920px layout: ${JSON.stringify(desktop)}`)
    assert.ok(Math.abs(desktop.containerWidth - 1659.848) < 0.5, `1920px layout: ${JSON.stringify(desktop)}`)
    assert.ok(Math.abs(desktop.menuLeft - 130) < 0.5, `1920px layout: ${JSON.stringify(desktop)}`)
    assert.ok(Math.abs(desktop.menuWidth - 1660) < 0.5, `1920px layout: ${JSON.stringify(desktop)}`)
    assert.ok(Math.abs(desktop.gap - 14) < 0.5, `1920px layout: ${JSON.stringify(desktop)}`)
    for (const { width, layout } of desktopWidths) {
      const parts = Object.values(layout.parts)
      for (const part of parts) {
        assert.equal(part.visible, true, `${width}px hidden header element: ${JSON.stringify(layout)}`)
        assert.ok(part.left >= 0 && part.right <= width, `${width}px clipped header element: ${JSON.stringify(layout)}`)
        assert.ok(Math.abs(part.centerY - layout.parts.logo.centerY) <= 8, `${width}px wrapped header element: ${JSON.stringify(layout)}`)
      }
      for (let index = 1; index < parts.length; index += 1) {
        assert.ok(parts[index].left - parts[index - 1].right >= 4, `${width}px overlapping header elements: ${JSON.stringify(layout)}`)
      }
      assert.ok(layout.menuTop - layout.headerBottom >= 12, `${width}px menu overlap: ${JSON.stringify(layout)}`)
      assert.equal(layout.burgerVisible, false, `${width}px desktop navigation: ${JSON.stringify(layout)}`)
      assert.equal(layout.menuVisible, true, `${width}px desktop menu hidden: ${JSON.stringify(layout)}`)
      if (width === 1201) {
        for (const size of Object.values(layout.fontSizes)) {
          assert.ok(size >= 11, `${width}px unreadable header label: ${JSON.stringify(layout)}`)
        }
      }
      for (const insets of Object.values(layout.buttonTextInsets)) {
        assert.ok(insets.left >= 8 && insets.right >= 8, `${width}px cramped button label: ${JSON.stringify(layout)}`)
      }
    }
    assert.equal(boundary.burgerVisible, true, `1200px burger hidden: ${JSON.stringify(boundary)}`)
    assert.equal(boundary.menuVisible, false, `1200px desktop menu visible: ${JSON.stringify(boundary)}`)
    for (const layout of [boundary, tablet, lastTabletActions, firstDrawerActions, narrowTablet, mobile]) {
      assert.ok(Math.abs(layout.headerHeight - 82) < 0.5, `${layout.viewport}px header height: ${JSON.stringify(layout)}`)
      assert.ok(Math.abs(layout.heroTop - layout.headerBottom) < 0.5, `${layout.viewport}px gap below header: ${JSON.stringify(layout)}`)
      assert.equal(layout.burgerVisible, true, `${layout.viewport}px burger hidden: ${JSON.stringify(layout)}`)
    }
    for (const layout of [boundary, tablet, lastTabletActions]) {
      assert.equal(layout.parts.business.visible, true, `${layout.viewport}px business button hidden: ${JSON.stringify(layout)}`)
      assert.equal(layout.parts.request.visible, true, `${layout.viewport}px request button hidden: ${JSON.stringify(layout)}`)
      assert.equal(layout.drawerActionsVisible, false, `${layout.viewport}px duplicate drawer buttons: ${JSON.stringify(layout)}`)
      assert.ok(layout.parts.logo.left <= 25, `${layout.viewport}px logo centered: ${JSON.stringify(layout)}`)
      assert.ok(layout.parts.business.left - layout.parts.tagline.right >= 12, `${layout.viewport}px tagline and buttons overlap: ${JSON.stringify(layout)}`)
      assert.ok(layout.parts.request.left - layout.parts.business.right >= 10, `${layout.viewport}px buttons overlap: ${JSON.stringify(layout)}`)
      assert.ok(layout.burgerRight - layout.parts.request.right >= 54, `${layout.viewport}px burger overlaps buttons: ${JSON.stringify(layout)}`)
    }
    for (const layout of [firstDrawerActions, narrowTablet, mobile]) {
      assert.equal(layout.parts.business.visible, false, `${layout.viewport}px business button remained in header: ${JSON.stringify(layout)}`)
      assert.equal(layout.parts.request.visible, false, `${layout.viewport}px request button remained in header: ${JSON.stringify(layout)}`)
      assert.equal(layout.drawerActionsVisible, true, `${layout.viewport}px drawer buttons missing: ${JSON.stringify(layout)}`)
    }
    assert.ok(Math.abs(mobile.containerLeft - 20) < 0.5, `402px layout: ${JSON.stringify(mobile)}`)
    assert.ok(Math.abs(mobile.containerWidth - 362) < 0.5, `402px layout: ${JSON.stringify(mobile)}`)
    assert.equal(mobile.burgerVisible, true)
    assert.ok(mobile.burgerRight <= 402, `402px layout: ${JSON.stringify(mobile)}`)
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

test('mobile menu disclosures start closed and highlight only while expanded', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-menu-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connectToChrome(profile)
    await measureHeader(browser.send, server.resolvedUrls.local[0], 402)
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 402, height: 900, deviceScaleFactor: 1, mobile: false })
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await browser.send('Runtime.evaluate', { expression: "document.querySelector('.header__menu').click()" })
    const response = await browser.send('Runtime.evaluate', {
      expression: `(() => {
        const burger = document.querySelector('.header__menu')
        const services = document.querySelector('.mobile-menu__services-toggle')
        const vacancies = document.querySelector('.mobile-menu__jobs-toggle')
        const snapshot = () => ({
          servicesExpanded: services.getAttribute('aria-expanded'),
          servicesDisplay: getComputedStyle(document.querySelector('#mobile-services')).display,
          servicesColor: getComputedStyle(services).color,
          vacanciesExpanded: vacancies?.getAttribute('aria-expanded'),
          vacanciesDisplay: document.querySelector('#mobile-jobs') ? getComputedStyle(document.querySelector('#mobile-jobs')).display : null,
          vacanciesColor: vacancies ? getComputedStyle(vacancies).color : null,
          vacancyLabels: [...document.querySelectorAll('#mobile-jobs a')].map((link) => link.textContent.trim())
        })
        const initial = snapshot()
        services.click()
        const servicesOpen = snapshot()
        vacancies?.click()
        const bothOpen = snapshot()
        services.click()
        const servicesClosed = snapshot()
        burger.click()
        burger.click()
        const reopened = snapshot()
        return { initial, servicesOpen, bothOpen, servicesClosed, reopened }
      })()`,
      returnByValue: true
    })
    const states = response.result?.result?.value
    assert.ok(states, 'Mobile menu states were read from the browser')
    assert.equal(states.initial.servicesExpanded, 'false')
    assert.equal(states.initial.servicesDisplay, 'none')
    assert.equal(states.initial.servicesColor, 'rgb(255, 255, 255)')
    assert.equal(states.initial.vacanciesExpanded, 'false')
    assert.equal(states.initial.vacanciesDisplay, 'none')
    assert.equal(states.initial.vacanciesColor, 'rgb(255, 255, 255)')
    assert.deepEqual(states.initial.vacancyLabels, ['Мастер-приёмщик СТО', 'Кассир-кладовщик', 'Автослесарь'])
    assert.equal(states.servicesOpen.servicesExpanded, 'true')
    assert.equal(states.servicesOpen.servicesDisplay, 'flex')
    assert.equal(states.servicesOpen.servicesColor, 'rgb(198, 225, 49)')
    assert.equal(states.servicesOpen.vacanciesDisplay, 'none')
    assert.equal(states.bothOpen.vacanciesExpanded, 'true')
    assert.equal(states.bothOpen.vacanciesDisplay, 'flex')
    assert.equal(states.bothOpen.vacanciesColor, 'rgb(198, 225, 49)')
    assert.equal(states.servicesClosed.servicesColor, 'rgb(255, 255, 255)')
    assert.equal(states.reopened.servicesDisplay, 'none')
    assert.equal(states.reopened.vacanciesDisplay, 'none')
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

test('mobile menu scrolls only when its visible content exceeds the viewport', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-menu-scroll-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connectToChrome(profile)
    await measureHeader(browser.send, server.resolvedUrls.local[0], 690)
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 690, height: 900, deviceScaleFactor: 1, mobile: false })
    await browser.send('Runtime.evaluate', { expression: "document.querySelector('.header__menu').click()" })

    const measure = async () => {
      const response = await browser.send('Runtime.evaluate', {
        expression: `(() => {
          const panel = document.querySelector('.mobile-menu')
          const lastAction = document.querySelector('.mobile-menu__button--request')
          return {
            viewportHeight: innerHeight,
            panelHeight: panel.clientHeight,
            scrollHeight: panel.scrollHeight,
            lastActionBottom: lastAction.getBoundingClientRect().bottom,
            panelBottom: panel.getBoundingClientRect().bottom
          }
        })()`,
        returnByValue: true
      })
      return response.result?.result?.value
    }

    const closed = await measure()
    assert.ok(closed, 'Menu geometry was read from the browser')
    assert.ok(closed.lastActionBottom <= closed.panelBottom, `Closed menu fits: ${JSON.stringify(closed)}`)
    assert.ok(closed.scrollHeight <= closed.panelHeight, `Closed menu has no unnecessary scroll: ${JSON.stringify(closed)}`)

    await browser.send('Runtime.evaluate', { expression: "document.querySelector('.mobile-menu__services-toggle').click()" })
    const expanded = await measure()
    assert.ok(expanded.scrollHeight > expanded.panelHeight, `Expanded menu can scroll: ${JSON.stringify(expanded)}`)

    await browser.send('Emulation.setDeviceMetricsOverride', { width: 402, height: 600, deviceScaleFactor: 1, mobile: false })
    await browser.send('Runtime.evaluate', { expression: "document.querySelector('.mobile-menu__services-toggle').click()" })
    const shortScreen = await measure()
    assert.ok(shortScreen.scrollHeight > shortScreen.panelHeight, `Short screen can scroll: ${JSON.stringify(shortScreen)}`)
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

test('desktop submenus stay open from trigger to item and share lime hover states', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-desktop-dropdown-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connectToChrome(profile)
    await measureHeader(browser.send, server.resolvedUrls.local[0], 1920)
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 900, deviceScaleFactor: 1, mobile: false })

    const read = async (expression) => {
      const response = await browser.send('Runtime.evaluate', { expression, returnByValue: true })
      return response.result?.result?.value
    }
    const normalMotion = await read(`(() => ({
      link: getComputedStyle(document.querySelector('.menu__link--services')).transitionDuration,
      arrow: getComputedStyle(document.querySelector('.menu__arrow-icon--lime')).transitionDuration,
      submenu: getComputedStyle(document.querySelector('#desktop-services')).transitionDuration
    }))()`)
    assert.ok(normalMotion.link.includes('0.18s'), JSON.stringify(normalMotion))
    assert.equal(normalMotion.arrow, '0.18s')
    assert.ok(normalMotion.submenu.includes('0.18s'), JSON.stringify(normalMotion))
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    const moveTo = async (selector) => {
      const point = await read(`(() => {
        const rect = document.querySelector('${selector}').getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })()`)
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
      await pause(20)
    }
    const snapshot = () => read(`(() => {
      const bar = document.querySelector('.menu')
      const services = document.querySelector('.menu__item:nth-child(2) .menu__link')
      const jobs = document.querySelector('.menu__item:nth-child(7) .menu__link')
      const whiteArrow = document.querySelector('.menu__arrow-icon--white')
      const limeArrow = document.querySelector('.menu__arrow-icon--lime')
      const servicesPanel = document.querySelector('#desktop-services')
      const jobsPanel = document.querySelector('#desktop-jobs')
      const panel = (element) => element ? {
        visibility: getComputedStyle(element).visibility,
        opacity: getComputedStyle(element).opacity,
        left: element.getBoundingClientRect().left - bar.getBoundingClientRect().left,
        top: element.getBoundingClientRect().top - bar.getBoundingClientRect().top,
        width: element.getBoundingClientRect().width,
        height: element.getBoundingClientRect().height
      } : null
      return {
        servicesExpanded: services.getAttribute('aria-expanded'),
        servicesColor: getComputedStyle(services).color,
        whiteArrowOpacity: whiteArrow ? getComputedStyle(whiteArrow).opacity : null,
        limeArrowOpacity: limeArrow ? getComputedStyle(limeArrow).opacity : null,
        servicesPanel: panel(servicesPanel),
        diagnosticsColor: document.querySelector('.menu__sublink--diagnostics') ? getComputedStyle(document.querySelector('.menu__sublink--diagnostics')).color : null,
        jobsExpanded: jobs.getAttribute('aria-expanded'),
        jobsColor: getComputedStyle(jobs).color,
        jobsPanel: panel(jobsPanel),
        jobLabels: [...document.querySelectorAll('#desktop-jobs a')].map((link) => link.textContent.trim())
      }
    })()`)

    await moveTo('.menu__item:nth-child(2) .menu__link')
    const servicesOpen = await snapshot()
    assert.equal(servicesOpen.servicesExpanded, 'true')
    assert.equal(servicesOpen.servicesColor, 'rgb(198, 225, 49)')
    assert.equal(servicesOpen.whiteArrowOpacity, '0')
    assert.equal(servicesOpen.limeArrowOpacity, '1')
    assert.equal(servicesOpen.servicesPanel.visibility, 'visible')
    assert.equal(servicesOpen.servicesPanel.opacity, '1')
    assert.ok(Math.abs(servicesOpen.servicesPanel.left - 214) < 1, JSON.stringify(servicesOpen))
    assert.ok(Math.abs(servicesOpen.servicesPanel.top - 62) < 1, JSON.stringify(servicesOpen))
    assert.ok(Math.abs(servicesOpen.servicesPanel.width - 283) < 1, JSON.stringify(servicesOpen))
    assert.ok(Math.abs(servicesOpen.servicesPanel.height - 239) < 1, JSON.stringify(servicesOpen))

    await moveTo('.menu__sublink--diagnostics')
    const submenuHovered = await snapshot()
    assert.equal(submenuHovered.servicesExpanded, 'true')
    assert.equal(submenuHovered.servicesColor, 'rgb(198, 225, 49)')
    assert.equal(submenuHovered.diagnosticsColor, 'rgb(198, 225, 49)')

    await moveTo('.menu__link--jobs')
    const jobsOpen = await snapshot()
    assert.equal(jobsOpen.servicesExpanded, 'false')
    assert.equal(jobsOpen.servicesPanel.visibility, 'hidden')
    assert.equal(jobsOpen.jobsExpanded, 'true')
    assert.equal(jobsOpen.jobsColor, 'rgb(198, 225, 49)')
    assert.equal(jobsOpen.jobsPanel.visibility, 'visible')
    assert.deepEqual(jobsOpen.jobLabels, ['Мастер-приёмщик СТО', 'Кассир-кладовщик', 'Автослесарь'])

    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 100 })
    await pause(250)
    const closed = await snapshot()
    assert.equal(closed.jobsExpanded, 'false')
    assert.equal(closed.jobsColor, 'rgb(255, 255, 255)')
    assert.equal(closed.whiteArrowOpacity, '1')
    assert.equal(closed.limeArrowOpacity, '0')
    assert.equal(closed.jobsPanel.visibility, 'hidden')

    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1201, height: 900, deviceScaleFactor: 1, mobile: false })
    await moveTo('.menu__link--jobs')
    const narrowJobs = await read(`(() => {
      const submenu = document.querySelector('#desktop-jobs')
      const rect = submenu.getBoundingClientRect()
      return { left: rect.left, right: rect.right, visible: getComputedStyle(submenu).visibility }
    })()`)
    assert.equal(narrowJobs.visible, 'visible')
    assert.ok(narrowJobs.left >= 0 && narrowJobs.right <= 1201, JSON.stringify(narrowJobs))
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

test('desktop dropdown closes on Escape and returns focus to its trigger', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-desktop-keyboard-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connectToChrome(profile)
    await measureHeader(browser.send, server.resolvedUrls.local[0], 1920)
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 900, deviceScaleFactor: 1, mobile: false })
    await browser.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    const response = await browser.send('Runtime.evaluate', {
      expression: `(() => {
        const trigger = document.querySelector('.menu__link--services')
        const submenu = document.querySelector('#desktop-services')
        trigger.focus()
        submenu.querySelector('a').focus()
        const before = trigger.getAttribute('aria-expanded')
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        return {
          before,
          after: trigger.getAttribute('aria-expanded'),
          focusedTrigger: document.activeElement === trigger
        }
      })()`,
      returnByValue: true
    })
    const state = response.result?.result?.value
    assert.equal(state.before, 'true')
    assert.equal(state.after, 'false')
    assert.equal(state.focusedTrigger, true)
    await pause(220)
    const hidden = await browser.send('Runtime.evaluate', {
      expression: `(() => {
        const submenu = document.querySelector('#desktop-services')
        return { opacity: getComputedStyle(submenu).opacity, inert: submenu.inert }
      })()`,
      returnByValue: true
    })
    assert.equal(hidden.result?.result?.value?.opacity, '0')
    assert.equal(hidden.result?.result?.value?.inert, true)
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

test('header and burger stay reachable after scrolling at every burger width', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-sticky-header-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connectToChrome(profile)
    const url = server.resolvedUrls.local[0]
    for (const width of [320, 402, 576, 840, 1200, 1201]) {
      await measureHeader(browser.send, url, width)
      await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false })
      const scrolled = await browser.send('Runtime.evaluate', {
        expression: `(() => { window.scrollTo(0, 1500); const header = document.querySelector('.header').getBoundingClientRect(); const burger = document.querySelector('.header__menu').getBoundingClientRect(); return { scrollY, headerTop: header.top, headerBottom: header.bottom, burgerTop: burger.top, burgerBottom: burger.bottom } })()`,
        returnByValue: true
      })
      const state = scrolled.result.result.value
      assert.ok(state.scrollY >= 1499, `${width}px page did not scroll: ${JSON.stringify(state)}`)
      if (width === 1201) {
        assert.ok(state.headerBottom < 0, `Desktop header unexpectedly sticks: ${JSON.stringify(state)}`)
        continue
      }
      assert.ok(Math.abs(state.headerTop) < 1, `${width}px header left the viewport: ${JSON.stringify(state)}`)
      assert.ok(state.burgerTop >= 0 && state.burgerBottom <= 82, `${width}px burger left the viewport: ${JSON.stringify(state)}`)
      await browser.send('Runtime.evaluate', { expression: "document.querySelector('.header__menu').click()" })
      const opened = await browser.send('Runtime.evaluate', {
        expression: `(() => ({ headerTop: document.querySelector('.header').getBoundingClientRect().top, menuTop: document.querySelector('.mobile-menu').getBoundingClientRect().top, open: document.querySelector('.header__menu').getAttribute('aria-expanded'), scrollY }))()`,
        returnByValue: true
      })
      assert.equal(opened.result.result.value.open, 'true')
      assert.ok(Math.abs(opened.result.result.value.headerTop) < 1, `${width}px open header moved: ${JSON.stringify(opened.result.result.value)}`)
      assert.ok(Math.abs(opened.result.result.value.menuTop - 82) < 1, `${width}px menu overlaps header: ${JSON.stringify(opened.result.result.value)}`)
      await browser.send('Runtime.evaluate', { expression: "document.querySelector('.header__menu').click()" })
      const anchor = await browser.send('Runtime.evaluate', { expression: `(() => { const target = document.getElementById('services'); target.scrollIntoView(); return target.getBoundingClientRect().top })()`, returnByValue: true })
      assert.ok(anchor.result.result.value >= 82 && anchor.result.result.value <= 84, `${width}px anchor sits behind sticky header: ${anchor.result.result.value}`)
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
