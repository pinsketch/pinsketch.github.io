/* PinSketch — anonymous usage analytics (Supabase)
 * Sends small events such as "lesson opened" or "first wire drawn" to the
 * `events` table (see supabase/schema.sql). No names, emails, IP addresses or
 * circuit contents: only a random id per browser tab session.
 * Off when: no key is set, Do Not Track is on, or the page runs locally
 * (add ?track=1 to the URL to test locally; events are also logged to the console).
 */
'use strict';

const ANALYTICS = {
  url: 'https://auweozxcfzowxxxhmlbv.supabase.co',
  key: 'sb_publishable_A-ZleVFQ_pal3oqHc032qQ_aO9UlOSj', // Supabase → Project Settings → API Keys → publishable (anon) key. Safe to publish: the table only accepts inserts.
};

const track = (() => {
  const local = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const debug = /[?&]track=1\b/.test(location.search);
  const dnt = navigator.doNotTrack === '1' || window.doNotTrack === '1';
  const on = !!ANALYTICS.key && !dnt && (!local || debug);
  let sid;
  try { sid = sessionStorage.getItem('pinsketch-sid'); } catch (e) { /* storage blocked */ }
  if (!sid) { sid = Math.random().toString(36).slice(2, 12); try { sessionStorage.setItem('pinsketch-sid', sid); } catch (e) { /* ignore */ } }
  const base = {
    page: location.pathname.split('/').pop() || 'index.html',
    device: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse',
    width: Math.round(innerWidth / 100) * 100,
  };
  const once = new Set();
  return function track(event, data, opts) {
    if (opts && opts.once) { if (once.has(event)) return; once.add(event); }
    const row = { session_id: sid, event, page: base.page, lesson: (data && data.lesson) || null, data: Object.assign({ device: base.device, width: base.width }, data || {}) };
    if (debug) console.log('[track]', event, row);
    if (!on) return;
    try {
      fetch(ANALYTICS.url + '/rest/v1/events', {
        method: 'POST', keepalive: true,
        headers: { apikey: ANALYTICS.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(row),
      }).catch(() => { /* analytics must never break the app */ });
    } catch (e) { /* ignore */ }
  };
})();

track('page_view', { level: document.body && document.body.dataset.level || null, ref: document.referrer ? new URL(document.referrer).hostname : null });
// any tutorial video, on the tutorials page or in a lesson panel
document.addEventListener('play', e => {
  const m = e.target && /videos\/([\w-]+)\.mp4/.exec(e.target.currentSrc || e.target.src || '');
  if (m) track('video_play', { lesson: m[1] });
}, true);
