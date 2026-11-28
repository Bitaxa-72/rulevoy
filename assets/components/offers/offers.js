import { initAccordion } from '../accordion/accordion.js'

export function initOffers(root = document) {
  root.querySelectorAll('.offers__active, .offers__completed').forEach((section) => {
    initAccordion(section, '.offers__item', '.offers__answer')
  })
}
