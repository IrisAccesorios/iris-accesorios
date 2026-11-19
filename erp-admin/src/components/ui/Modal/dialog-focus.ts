const MODAL_SELECTOR = '[aria-modal="true"][role="dialog"], [aria-modal="true"][role="alertdialog"]';
const FOCUSABLE_SELECTOR = 'button, a[href], area[href], input, select, textarea, [tabindex], [contenteditable="true"]';

function isVisible(element: HTMLElement): boolean {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return element.isConnected && !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    element.getClientRects().length > 0 && style?.visibility !== 'hidden' && style?.visibility !== 'collapse';
}

function stackingPath(element: HTMLElement): HTMLElement[] {
  const path: HTMLElement[] = [];
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const zIndex = node.ownerDocument.defaultView?.getComputedStyle(node).zIndex;
    if (zIndex && zIndex !== 'auto') path.unshift(node);
  }
  return path;
}

function compareLayers(first: HTMLElement, second: HTMLElement): number {
  const a = stackingPath(first), b = stackingPath(second);
  let index = 0;
  while (index < a.length && index < b.length && a[index] === b[index]) index++;
  if (a[index] && b[index]) {
    const view = first.ownerDocument.defaultView;
    const difference = Number(view?.getComputedStyle(a[index]).zIndex) - Number(view?.getComputedStyle(b[index]).zIndex);
    if (difference) return difference;
    return a[index].compareDocumentPosition(b[index]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  }
  return first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

function topDialog(document: Document, excluded?: HTMLElement): HTMLElement | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>(MODAL_SELECTOR))
    .filter(element => element !== excluded && isVisible(element)).sort(compareLayers).at(-1);
}

export function isTopDialog(dialog: HTMLElement | null): boolean {
  return Boolean(dialog && topDialog(dialog.ownerDocument) === dialog);
}

function focusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && isVisible(element))
    .sort((a, b) => (a.tabIndex > 0 ? a.tabIndex : Infinity) - (b.tabIndex > 0 ? b.tabIndex : Infinity));
}

/** Attaches focus behavior to an existing dialog; owns no rendering or business policy. */
export function attachDialogFocus(dialog: HTMLElement, onEscape: () => void): () => void {
  const document = dialog.ownerDocument;
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const focusInside = () => (focusableElements(dialog)[0] ?? dialog).focus({ preventScroll: true });
  if (isTopDialog(dialog) && !dialog.contains(document.activeElement)) focusInside();

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !isTopDialog(dialog)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    const elements = focusableElements(dialog);
    const index = elements.indexOf(document.activeElement as HTMLElement);
    if (elements.length === 0) {
      event.preventDefault();
      dialog.focus({ preventScroll: true });
    } else if (event.shiftKey && index <= 0) {
      event.preventDefault();
      elements[elements.length - 1].focus({ preventScroll: true });
    } else if (!event.shiftKey && (index < 0 || index === elements.length - 1)) {
      event.preventDefault();
      elements[0].focus({ preventScroll: true });
    }
  };
  const onFocusIn = (event: FocusEvent) => {
    if (isTopDialog(dialog) && !dialog.contains(event.target as Node)) focusInside();
  };
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('focusin', onFocusIn);
  return () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('focusin', onFocusIn);
    const top = topDialog(document, dialog);
    if (previous && previous !== document.body && isVisible(previous) && !previous.matches(':disabled') &&
      (!top || top.contains(previous)) &&
      (document.activeElement === document.body || dialog.contains(document.activeElement))) {
      previous.focus({ preventScroll: true });
    }
  };
}
