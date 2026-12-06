/* PinSketch — Video tutorials page (tutorials.html) */
'use strict';
(function () {
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var simLink = function (v) { return (v.level === 'beginner' ? 'beginner.html' : 'advanced.html') + '#demo=' + v.id; };
  var groups = { gridBeginner: function (v) { return v.level === 'beginner'; }, gridIC: function (v) { return /^a-/.test(v.id); },
    gridUno: function (v) { return /^u-/.test(v.id); }, gridEsp: function (v) { return /^e-/.test(v.id); } };
  Object.keys(groups).forEach(function (gid) {
    var grid = document.getElementById(gid);
    grid.innerHTML = VIDEOS.filter(groups[gid]).map(function (v) {
      return '<article class="tcard">' +
        '<button class="tthumb" data-v="' + v.id + '" style="background-image:url(videos/' + v.id + '.jpg)" aria-label="Play ' + esc(v.title) + '"><span class="tdur">' + esc(v.dur) + '</span></button>' +
        '<div class="tbody"><span class="tnum">Lesson ' + v.num + '</span><h3>' + esc(v.title) + '</h3><p>' + esc(v.desc) + '</p>' +
        '<div class="tact"><button class="tbtn run" data-v="' + v.id + '">' + icon('play') + 'Play</button><a class="tbtn" href="' + simLink(v) + '">Open in simulator</a></div></div></article>';
    }).join('');
  });
  document.getElementById('vcount').textContent = VIDEOS.length;
  var modal = document.getElementById('vmodal'), player = document.getElementById('vplayer');
  document.getElementById('vsubs').innerHTML = Subs.button(); Subs.label(document.querySelector('#vsubs [data-subs-toggle]'));
  function open(id) {
    var v = VIDEOS.find(function (x) { return x.id === id; }); if (!v) return;
    document.getElementById('vtitle').textContent = (v.level === 'beginner' ? 'Beginner' : 'Advanced') + ' ' + v.num + ' · ' + v.title;
    document.getElementById('vopen').href = simLink(v);
    player.poster = 'videos/' + v.id + '.jpg'; player.src = 'videos/' + v.id + '.mp4';
    Subs.attach(player, v.id);
    modal.classList.add('open'); player.play().catch(function () {});
  }
  function close() { player.pause(); player.removeAttribute('src'); player.load(); modal.classList.remove('open'); }
  document.addEventListener('click', function (e) { var b = e.target.closest('[data-v]'); if (b) open(b.dataset.v); });
  document.getElementById('vclose').addEventListener('click', close);
  modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
})();
