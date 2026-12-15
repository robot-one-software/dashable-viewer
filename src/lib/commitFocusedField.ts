// Property-panel inputs keep what is typed in local state and write it to the
// widget on blur. When the selection changes first (a click on another widget
// or on the widget list), React re-binds the still-focused input to the newly
// selected widget before the browser moves focus, so the late blur either
// drops the typed value or writes it to the wrong widget. Blurring the field
// before the selection changes runs its commit with the closure it was typed
// under. Scoped to the properties panel so nothing else loses focus.
export function commitFocusedField(within = '[data-widget-properties]'): void {
  if (typeof document === 'undefined') return;
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  if (within && !el.closest(within)) return;
  el.blur();
}
