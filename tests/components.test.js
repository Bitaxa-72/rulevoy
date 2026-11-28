import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { injectComponents } from '../assets/components/inject.js'

function makeElement() {
  const classes = new Set()
  const attributes = new Map()
  const element = new EventTarget()
  element.classList = {
    add: (name) => classes.add(name),
    remove: (name) => classes.delete(name),
    contains: (name) => classes.has(name)
  }
  element.setAttribute = (name, value) => attributes.set(name, value)
  element.getAttribute = (name) => attributes.get(name) ?? null
  return element
}

function makeMenuFixture() {
  const header = makeElement()
  const button = makeElement()
  const icon = makeElement()
  const panel = makeElement()
  const body = makeElement()
  const media = new EventTarget()
  const root = new EventTarget()
  const elements = new Map([
    ['.header', header],
    ['.header__menu', button],
    ['.header__menu-icon', icon],
    ['.mobile-menu', panel]
  ])
  root.querySelector = (selector) => elements.get(selector) ?? null
  root.body = body
  root.defaultView = { matchMedia: () => media }
  panel.querySelectorAll = () => []
  return { root, header, button, icon, panel, body, media }
}

test('injectComponents replaces a named placeholder with its template', () => {
  const placeholder = {
    dataset: { component: 'header' },
    outerHTML: ''
  }
  const root = {
    querySelectorAll: () => [placeholder]
  }

  injectComponents({ header: '  <header>Шапка</header>  ' }, root)

  assert.equal(placeholder.outerHTML, '<header>Шапка</header>')
})

test('header uses the Figma assets and contains only the requested top bar', async () => {
  const html = await readFile(new URL('../assets/components/header/header.html', import.meta.url), 'utf8')

  assert.match(html, /\/assets\/images\/header\/logo\.png/)
  assert.match(html, /\/assets\/images\/header\/location\.svg/)
  assert.match(html, /\/assets\/images\/header\/menu\.svg/)
  assert.match(html, /АВТОСЕРВИС/)
  assert.doesNotMatch(html, /header__nav|header__toggle|header__mobile/)
})

test('header desktop geometry matches the Figma frame', async () => {
  const css = await readFile(new URL('../assets/components/header/header.css', import.meta.url), 'utf8')

  assert.match(css, /max-width:\s*1659\.848px/)
  assert.match(css, /height:\s*93\.422px/)
  assert.match(css, /margin-top:\s*18\.625px/)
})

test('root page mounts the hero, promo banner, services and about section after the menu', async () => {
  const index = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  const mainScript = await readFile(new URL('../assets/main.js', import.meta.url), 'utf8')
  const mainStyles = await readFile(new URL('../assets/main.css', import.meta.url), 'utf8')

  assert.match(index, /data-component="header"/)
  assert.match(index, /data-component="menu"/)
  assert.match(index, /<main>[\s\S]*data-component="hero"[\s\S]*data-component="promo-banner"[\s\S]*data-component="services"[\s\S]*data-component="about"[\s\S]*<\/main>/)
  assert.match(mainScript, /menuTemplate/)
  assert.match(mainScript, /heroTemplate/)
  assert.match(mainScript, /promoBannerTemplate/)
  assert.match(mainScript, /servicesTemplate/)
  assert.match(mainScript, /aboutTemplate/)
  assert.match(mainStyles, /components\/menu\/menu\.css/)
  assert.match(mainStyles, /components\/hero\/hero\.css/)
  assert.match(mainStyles, /components\/promo-banner\/promo-banner\.css/)
  assert.match(mainStyles, /components\/services\/services\.css/)
  assert.match(mainStyles, /components\/about\/about\.css/)
  assert.match(index, /<\/main>\s*<div data-component="footer"/)
  assert.match(mainScript, /footerTemplate/)
  assert.match(mainStyles, /components\/footer\/footer\.css/)
  assert.doesNotMatch(index, /skip-link|intro/)
  assert.doesNotMatch(mainStyles, /intro|skip-link|\.button/i)
})

test('burger opens and closes the mobile navigation', async () => {
  const headerScript = await import('../assets/components/header/header.js')
  const fixture = makeMenuFixture()

  headerScript.initHeaderMenu?.(fixture.root)
  fixture.button.dispatchEvent(new Event('click'))

  assert.equal(fixture.button.getAttribute('aria-expanded'), 'true')
  assert.equal(fixture.panel.classList.contains('mobile-menu--open'), true)
  assert.equal(fixture.panel.inert, false)
  assert.equal(fixture.icon.getAttribute('src'), '/assets/images/header/close.svg')
  assert.equal(fixture.body.classList.contains('page--menu-open'), true)

  fixture.button.dispatchEvent(new Event('click'))

  assert.equal(fixture.button.getAttribute('aria-expanded'), 'false')
  assert.equal(fixture.panel.classList.contains('mobile-menu--open'), false)
  assert.equal(fixture.panel.inert, true)
  assert.equal(fixture.icon.getAttribute('src'), '/assets/images/header/menu.svg')
})
