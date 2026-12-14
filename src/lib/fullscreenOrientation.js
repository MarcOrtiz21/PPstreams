// Only request landscape for this player's actual fullscreen session.
// A delayed lock must also be released if the user left before it resolved.
export function watchFullscreenOrientation(root, signal, doc = document, orientation = window.screen?.orientation) {
  if (!orientation?.lock || !orientation.unlock || signal.aborted) return;
  let active = false;
  let owned = false;
  let pending = false;
  const release = () => {
    if (!owned) return;
    owned = false;
    try { orientation.unlock(); } catch { /* The browser may already have unlocked. */ }
  };
  const change = async () => {
    const element = doc.fullscreenElement || doc.webkitFullscreenElement;
    active = Boolean(element && (element === root || root.contains(element)));
    if (!active) return release();
    if (pending || owned) return;
    pending = true;
    try {
      await orientation.lock('landscape');
      owned = true;
      if (!active || signal.aborted) release();
    } catch { /* Rotation is optional: never interrupt playback or force a CSS rotation. */ }
    finally { pending = false; }
  };
  doc.addEventListener('fullscreenchange', change, { signal });
  doc.addEventListener('webkitfullscreenchange', change, { signal });
  signal.addEventListener('abort', () => { active = false; release(); }, { once: true });
}
