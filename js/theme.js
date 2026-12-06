/* PinSketch — light / dark theme
 * Loaded in <head> on every page so the right theme is set before the page draws.
 * Choice order: what the visitor picked (localStorage) → their device setting → dark.
 * Any element with [data-theme-toggle] switches the theme; CSS shows the matching icon.
 */
'use strict';
// Another website must not show PinSketch inside its own page (clickjacking: tricking someone into
// clicking Delete or Sign out through a disguised frame). In a foreign frame, show only a link.
(function () {
  let foreign = false;
  try { foreign = window.top !== window.self && window.top.location.origin !== window.location.origin; } catch (e) { foreign = true; }
  if (!foreign) return;
  document.documentElement.style.display = 'none';
  document.addEventListener('DOMContentLoaded', () => {
    document.body.textContent = '';
    const a = document.createElement('a');
    a.href = location.href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Open PinSketch in its own tab';
    a.style.cssText = 'font:16px system-ui,sans-serif;display:block;padding:24px';
    document.body.appendChild(a);
    document.documentElement.style.display = '';
  });
})();
(function () {
  const KEY = 'pinsketch-theme', root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
  const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  root.dataset.theme = saved === 'light' || saved === 'dark' ? saved : prefersLight ? 'light' : 'dark';
  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('[data-theme-toggle]')) return;
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = next;
    try { localStorage.setItem(KEY, next); } catch (err) { /* ignore */ }
    if (typeof track === 'function') track('theme', { theme: next });
  });
})();
