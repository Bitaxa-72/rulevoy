export function initContactVideo(root = document) {
  const section = root.querySelector('.contact-video')
  if (!section) return

  section.querySelector('.contact-video__play').addEventListener('click', () => {
    section.querySelector('.contact-video__notice').hidden = false
  })
}
