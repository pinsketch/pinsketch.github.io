/* PinSketch — "My progress" page (progress.html) */
'use strict';
(function () {
  const $ = s => document.querySelector(s);
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const store = () => cleanStore(read(PROGRESS_KEY, {}));
  const msg = t => { $('#pgMsg').textContent = t; };
  const pct = (a, b) => b ? Math.round(100 * a / b) : 0;

  function render() {
    const p = computeProgress(store()), got = earnedBadges(p);
    const stat = (label, a, b, cls) => `<div class="pg-stat ${cls || ''}"><div class="pg-num">${a}<span>/${b}</span></div><div class="pg-lbl">${label}</div><div class="pg-bar"><i style="width:${pct(a, b)}%"></i></div></div>`;
    $('#pgStats').innerHTML = stat('Lessons complete', p.all.complete, p.all.total, 'big') + stat('Beginner', p.beginner.complete, p.beginner.total)
      + stat('Advanced', p.advanced.complete, p.advanced.total) + stat('Challenges', p.challengesSum.complete, p.challengesSum.total) + stat('Badges', got.length, BADGES.length);
    $('#badgeCount').textContent = `${got.length} of ${BADGES.length}`;
    $('#pgBadges').innerHTML = BADGES.map(b => { const on = got.includes(b.id); return `<div class="pg-badge ${on ? 'on' : ''}" title="${esc(b.how)}"><div class="pg-bic">${icon(on ? b.icon : 'lock', on ? 'lg' : '')}</div><b>${esc(b.name)}</b><span>${on ? 'Earned' : esc(b.how)}</span></div>`; }).join('');
    const li = l => {
      const st = l.complete ? `<i class="dstat ok">${icon('circle-check', 'sm')}</i>` : l.started ? `<i class="dstat part">${l.done}/${l.goals}</i>` : '<i class="dstat none">·</i>';
      return `<li class="${l.complete ? 'ok' : ''}"><a href="${l.level}.html#demo=${encodeURIComponent(l.id)}">${esc((t => t.charAt(0).toUpperCase() + t.slice(1))(l.title.replace(/^Challenge: /, '')))}</a>${st}</li>`;
    };
    const weeks = ['beginner', 'advanced'].map(lv => weeklyChallenge(lv)).filter(Boolean).map(d => d.id);
    let h = `<h2>Challenges</h2><p class="muted">Build it yourself from an almost empty canvas. A new one is picked each week for each level (marked This week).</p>`;
    for (const level of ['beginner', 'advanced']) {
      const cs = p.challenges.filter(l => l.level === level);
      h += `<div class="pg-group"><div class="pg-gh"><b>${level === 'beginner' ? 'Beginner' : 'Advanced'} challenges</b><span>${cs.filter(l => l.complete).length}/${cs.length}</span></div><ul>`
        + cs.map(l => li(l).replace('</a>', weeks.includes(l.id) ? '</a><i class="dweek">This week</i>' : '</a>')).join('') + '</ul></div>';
    }
    for (const level of ['beginner', 'advanced']) {
      h += `<h2>${level === 'beginner' ? 'Beginner' : 'Advanced'} lessons</h2>`;
      for (const g of p.groups.filter(x => x.level === level)) {
        h += `<div class="pg-group"><div class="pg-gh"><b>${esc(g.name)}</b><span>${g.complete}/${g.total}</span></div><ul>`;
        for (const l of g.lessons) h += li(l);
        h += '</ul></div>';
      }
    }
    $('#pgLessons').innerHTML = h;
    const name = $('#pgName').value.trim();
    $('#printLine').textContent = `${name ? name + ' · ' : ''}${p.all.complete} of ${p.all.total} lessons complete · ${p.challengesSum.complete} challenges solved · ${got.length} badges · ${new Date().toLocaleDateString()}`;
  }

  // name for the printout
  $('#pgName').value = read('pinsketch-name', '') || '';
  $('#pgName').addEventListener('input', e => { write('pinsketch-name', e.target.value.slice(0, 60)); render(); });

  // move progress: link, file, print, reset
  const code = () => encodeProgress(store(), $('#pgName').value.trim());
  $('#btnLink').addEventListener('click', () => {
    const url = location.href.split('#')[0] + '#p=' + code();
    const done = () => msg('Link copied. Open it on your other device (send it to yourself by WhatsApp or email).');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => prompt('Copy this link:', url));
    else prompt('Copy this link:', url);
    track('progress_export', { how: 'link' });
  });
  $('#btnSave').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ app: 'pinsketch-progress', code: code() }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'pinsketch-progress.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    msg('Saved pinsketch-progress.json. Keep it somewhere safe.');
    track('progress_export', { how: 'file' });
  });
  $('#btnOpen').addEventListener('click', () => $('#pgFile').click());
  $('#pgFile').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { try { const d = JSON.parse(rd.result); offer(d && d.code, 'file'); } catch (err) { msg('That is not a PinSketch progress file.'); } };
    rd.readAsText(f); e.target.value = '';
  });
  $('#btnPrint').addEventListener('click', () => { render(); window.print(); });
  const acct = () => (typeof Account !== 'undefined' && Account) && Account.signedIn;
  $('#btnReset').addEventListener('click', () => {
    const q = acct() ? 'Delete all your lesson progress and badges, on this device and in your account?'
      : 'Delete all lesson progress and badges saved on this device?\n\nTip: download a progress file first if you might want it back.';
    if (!confirm(q)) return;
    write(PROGRESS_KEY, {}); render();
    if (acct()) { Account.pushProgress({ replace: true }); msg('Your progress was reset, here and in your account.'); } else msg('Progress on this device was reset.');
  });
  // signed in: progress lives in the account; the page follows sync results
  function accountView() {
    const on = acct();
    $('#pgLead').innerHTML = on
      ? `Saved to your account (<b>${esc(Account.name())}</b>), so it follows you to any device where you sign in.`
      : 'Saved in this browser on this device. <button class="linkbtn" data-account-open>Sign in</button> to keep it in an account and continue on any device, or use <b>Move my progress</b> below.';
    $('#btnReset').textContent = on ? 'Reset all my progress' : 'Reset all my progress on this device';
    if (on && !$('#pgName').value.trim()) $('#pgName').value = Account.name();
  }
  if (typeof Account !== 'undefined' && Account) {
    Account.on(what => { if (what === 'progress') render(); if (what === 'auth') { accountView(); render(); } });
    document.addEventListener('click', e => { if (e.target.closest('[data-account-open]')) Account.open(); });
    accountView();
  }

  // a progress link or file: show what it holds, add it only when the student agrees
  function offer(c, how) {
    const box = $('#pgNotice');
    let r;
    try { r = decodeProgress(c); } catch (err) { box.hidden = false; box.innerHTML = `<b>${esc(err.message)}.</b> Copy the whole link again from the other device.`; return; }
    const incoming = computeProgress(r.store), merged = mergeStores(store(), r.store), after = computeProgress(merged);
    const gain = after.all.complete - computeProgress(store()).all.complete;
    box.hidden = false;
    box.innerHTML = `<div><b>Progress${r.name ? ' for ' + esc(r.name) : ''}:</b> ${incoming.all.complete} lessons complete, ${incoming.goalsDone} goals ticked.
      ${gain > 0 ? `Adding it gives you <b>${gain}</b> more finished lesson${gain > 1 ? 's' : ''}.` : 'You already have all of it on this device.'}</div>
      <div class="btnrow"><button class="tbtn run" id="pgAdd">Add to my progress</button><button class="tbtn" id="pgNo">Not now</button></div>`;
    $('#pgAdd').onclick = () => {
      write(PROGRESS_KEY, merged);
      if (acct()) Account.pushProgress();
      if (r.name && !$('#pgName').value.trim()) { $('#pgName').value = r.name; write('pinsketch-name', r.name); }
      box.hidden = true; render(); msg('Progress added.');
      track('progress_import', { how, lessons: incoming.all.complete });
    };
    $('#pgNo').onclick = () => { box.hidden = true; };
  }
  function fromHash() {
    const m = /[#&]p=([\w.-]+)/.exec(location.hash || '');
    if (!m) return;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    offer(m[1], 'link');
  }
  fromHash();
  window.addEventListener('hashchange', fromHash); // link pasted into a tab that already shows this page

  render();
  window.addEventListener('storage', e => { if (e.key === PROGRESS_KEY) render(); }); // another tab finished a goal
})();
