export function lockDialogScroll(root = document) {
  const width = root.defaultView.innerWidth - root.documentElement.clientWidth
  root.body.style.setProperty('--dialog-scrollbar-width', `${Math.max(0, width)}px`)
  root.body.classList.add('page--dialog-open')
}

export function unlockDialogScroll(root = document) {
  root.body.classList.remove('page--dialog-open')
  root.body.style.removeProperty('--dialog-scrollbar-width')
}
