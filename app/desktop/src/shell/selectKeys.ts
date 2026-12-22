/**
 * Gives an open dropdown the keyboard to itself. Its list is part of the page (styles.css,
 * `::picker(select)`), so its keys would also reach the window's handlers: Escape would close the
 * dialog around it, the arrows nudge a widget. The browser still acts on them, only the page does
 * not hear them. Called once, before anything else listens (main.tsx).
 */
export function keepKeysInOpenSelect(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (document.querySelector('select:open')) event.stopImmediatePropagation()
    },
    true,
  )
}
