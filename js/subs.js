/* PinSketch — Urdu subtitles for the video tutorials
 * Every tutorial video has videos/<id>.ur.vtt (made by tools/video-maker/make_subs.py).
 * Subtitles start off; the "اردو" button turns them on for every video and is remembered.
 * Note: browsers only load subtitle files over http(s), not from a file:// page.
 */
'use strict';
const Subs = {
  KEY: 'pinsketch-subs',
  on() { try { return localStorage.getItem(this.KEY) === 'ur'; } catch (e) { return false; } },
  set(on) {
    try { localStorage.setItem(this.KEY, on ? 'ur' : 'off'); } catch (e) { /* ignore */ }
    document.querySelectorAll('video[data-subs]').forEach(v => this.apply(v));
    document.querySelectorAll('[data-subs-toggle]').forEach(b => this.label(b));
    if (typeof track === 'function') track('subtitles', { lang: on ? 'ur' : 'off' });
  },
  // give a <video> the Urdu track for lesson `id`
  attach(video, id) {
    video.querySelectorAll('track').forEach(t => t.remove());
    const t = document.createElement('track');
    t.kind = 'subtitles'; t.srclang = 'ur'; t.label = 'اردو (Urdu)'; t.src = 'videos/' + id + '.ur.vtt';
    video.appendChild(t);
    video.dataset.subs = id;
    this.apply(video);
  },
  apply(video) { const tt = video.textTracks && video.textTracks[0]; if (tt) tt.mode = this.on() ? 'showing' : 'hidden'; },
  label(b) { const on = this.on(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.title = on ? 'Urdu subtitles are on. Click to turn them off.' : 'Turn on Urdu subtitles'; },
  button() { return '<button class="tbtn subbtn" data-subs-toggle type="button" lang="ur">اردو <span>سب ٹائٹل</span></button>'; },
};
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-subs-toggle]')) Subs.set(!Subs.on()); });
