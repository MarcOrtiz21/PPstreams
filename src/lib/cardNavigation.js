// Find the closest card in the desired direction. Works for a responsive
// grid and horizontal rows without hard-coding a number of columns.
export function moveCardFocus(event) {
  const horizontal = ['ArrowLeft', 'ArrowRight'].includes(event.key);
  if (!horizontal && !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  const from = event.target.closest('[data-card]');
  if (!from || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
  const sign = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1;
  const rect = from.getBoundingClientRect();
  let best;
  let closest = Infinity;
  const scope = from.closest('dialog') || event.currentTarget;
  for (const card of scope.querySelectorAll('[data-card]')) {
    if (card === from) continue;
    const candidate = card.getBoundingClientRect();
    if (!candidate.width || !candidate.height) continue;
    const dx = candidate.left - rect.left;
    const dy = candidate.top - rect.top;
    const forward = sign * (horizontal ? dx : dy);
    const across = Math.abs(horizontal ? dy : dx);
    if (forward < 1 || (horizontal && across >= rect.height / 2)) continue;
    const score = forward + 2 * across;
    if (score < closest) { best = card; closest = score; }
  }
  if (best) {
    event.preventDefault();
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

export function cardAction(open, card = true) {
  return {
    role: 'button', tabIndex: 0, 'data-card': card ? '' : undefined, onClick: open,
    onKeyDown(event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    },
  };
}
