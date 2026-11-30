export function submitOnEnter(event: KeyboardEvent, submit: () => void) {
  if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat) return
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  event.preventDefault()
  submit()
}

export function submitDialogOnEnter(event: KeyboardEvent, submit: () => void) {
  if (!(event.target instanceof Element)) return
  if (event.target.closest('button, a[href], input, select, textarea, [contenteditable], [role="button"], [role="combobox"]')) return
  submitOnEnter(event, submit)
}
