import { initAccordion } from '../accordion/accordion.js'

export function initFaq(root = document) {
  initAccordion(root.querySelector('.faq'), '.faq__item', '.faq__answer')
}
