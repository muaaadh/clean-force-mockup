/* Clean Force: behaviour shared by every public page. Plain JS, no libraries. */
(function () {
  var CF = window.CF;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  CF.$ = $; CF.$$ = $$;

  /* ---------- header: turns solid once you scroll, hides while scrolling down ---------- */
  var hdr = $('#hdr'), lastY = 0;
  function onScroll() {
    var y = window.scrollY;
    hdr.classList.toggle('solid', y > 24);
    if (y > 500 && y > lastY + 6 && !document.body.classList.contains('menu-open')) hdr.classList.add('away');
    else if (y < lastY - 6 || y < 500) hdr.classList.remove('away');
    lastY = y;
  }
  if (hdr) { window.addEventListener('scroll', onScroll, { passive: true }); onScroll(); hdr.addEventListener('focusin', function () { hdr.classList.remove('away'); }); }

  /* WhatsApp button stays out of the way on the home hero */
  var wa = $('.wa-float'), hero = $('#hero');
  if (wa && hero) { var waTick = function () { wa.classList.toggle('away', window.scrollY < hero.offsetHeight * .7); }; window.addEventListener('scroll', waTick, { passive: true }); waTick(); }

  /* ---------- mobile menu ---------- */
  var mnav = $('#mnav'), mbtn = $('#menuBtn');
  if (mnav && mbtn) {
    var setMenu = function (open) {
      mnav.classList.toggle('open', open); mbtn.setAttribute('aria-expanded', open);
      document.body.classList.toggle('menu-open', open); document.body.style.overflow = open ? 'hidden' : '';
      [$('#main'), $('.ftr'), $('.mini-ftr'), wa, hdr].forEach(function (el) { if (el) el.inert = open; });
      if (open) $('#menuClose').focus(); else mbtn.focus();
    };
    mbtn.addEventListener('click', function () { setMenu(true); });
    $('#menuClose').addEventListener('click', function () { setMenu(false); });
    $$('a', mnav).forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && mnav.classList.contains('open')) setMenu(false); });
  }

  /* ---------- headings rise word by word ---------- */
  CF.split = function (el) {
    if (el.querySelector('.w')) return;
    var i = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            var w = document.createElement('span'); w.className = 'w';
            var s = document.createElement('span'); s.textContent = part; s.style.setProperty('--i', i++);
            w.appendChild(s); frag.appendChild(w);
          });
          n.parentNode.replaceChild(frag, n);
        } else if (n.nodeType === 1) walk(n);
      });
    })(el);
    if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
  };
  $$('[data-split]').forEach(CF.split);

  /* ---------- reveal on scroll ---------- */
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
  }, { threshold: .12, rootMargin: '0px 0px -6% 0px' }) : null;
  CF.reveal = function (root) { $$('[data-reveal], [data-mask], [data-split], [data-pimg]', root).forEach(function (el) { if (io) io.observe(el); else el.classList.add('in'); }); };
  CF.reveal(document);
  // the hero is on screen from the start: show all of it, even what sits low on a phone screen
  var heroEl = $('#hero');
  if (heroEl) requestAnimationFrame(function () { requestAnimationFrame(function () { $$('[data-reveal], [data-split]', heroEl).forEach(function (el) { el.classList.add('in'); if (io) io.unobserve(el); }); }); });

  /* ---------- gentle parallax on marked elements ---------- */
  var para = $$('[data-par]');
  if (!reduce && para.length) {
    var ticking = false;
    var frame = function () {
      ticking = false; var vh = window.innerHeight;
      para.forEach(function (el) {
        var r = el.getBoundingClientRect(); if (r.bottom < -100 || r.top > vh + 100) return;
        el.style.transform = 'translate3d(0,' + ((r.top + r.height / 2 - vh / 2) * -(+el.dataset.par)).toFixed(1) + 'px,0)';
      });
    };
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
    frame();
  }

  /* ---------- cursor ring, labels, photo peek, bubbles ---------- */
  if (fine && !reduce) {
    var cur = $('#cur'), lbl = $('#curLbl'), peek = $('#peek'), peekCache = {};
    var mx = -100, my = -100, cx = -100, cy = -100, px = -100, py = -100;
    (function loop() {
      cx += (mx - cx) * .22; cy += (my - cy) * .22; px += (mx - px) * .12; py += (my - py) * .12;
      if (cur) cur.style.transform = 'translate3d(' + cx + 'px,' + cy + 'px,0)';
      if (lbl) { lbl.style.left = cx + 'px'; lbl.style.top = cy + 'px'; }
      if (peek) { peek.style.left = px + 'px'; peek.style.top = py + 'px'; }
      requestAnimationFrame(loop);
    })();
    document.addEventListener('pointermove', function (e) { mx = e.clientX; my = e.clientY; if (cur) cur.classList.add('on'); }, { passive: true });
    document.documentElement.addEventListener('pointerleave', function () { if (cur) cur.classList.remove('on'); });
    document.addEventListener('pointerover', function (e) {
      var t = e.target && e.target.closest ? e.target : document.body;
      var lab = t.closest('[data-cursor]');
      if (cur) { cur.classList.toggle('big', !!lab); cur.classList.toggle('dark', !!t.closest('.panel-navy, .cta, .t3, .mnav, .visit')); }
      if (lbl) { lbl.classList.toggle('on', !!lab); if (lab) lbl.textContent = lab.dataset.cursor; }
      if (peek) {
        var row = t.closest('[data-img]');
        if (!row) { peek.classList.remove('on'); return; }
        var src = row.dataset.img;
        if (!peekCache[src]) { var im = new Image(); im.src = src; im.alt = ''; peekCache[src] = im; peek.appendChild(im); }
        $$('img', peek).forEach(function (im) { im.style.display = im === peekCache[src] ? '' : 'none'; });
        peek.classList.add('on');
      }
    });
    // the logo's bubbles rise from the pointer over the hero
    if (hero) {
      var lx = 0, ly = 0, live = 0;
      hero.addEventListener('pointermove', function (e) {
        if (Math.hypot(e.clientX - lx, e.clientY - ly) < 44 || live > 14) return; lx = e.clientX; ly = e.clientY;
        var b = document.createElement('span'), s = 8 + Math.random() * 18;
        b.className = 'trail'; b.style.cssText = 'left:' + (e.clientX - s / 2 + (Math.random() - .5) * 18) + 'px;top:' + (e.clientY - s / 2) + 'px;width:' + s + 'px;height:' + s + 'px;animation-duration:' + (1.1 + Math.random() * .8) + 's';
        document.body.appendChild(b); live++;
        b.addEventListener('animationend', function () { if (b.parentNode) b.parentNode.removeChild(b); live--; });
      });
    }
  }
  /* ---------- videos: load and play only while on screen; a button pauses; still pictures with reduced motion ---------- */
  // the smaller HEVC file where the device plays it (iPhones, Macs), else the H.264 one
  CF.videoSrc = function (v) { var ok = false; try { ok = !!v.dataset.hevc && v.canPlayType('video/mp4; codecs="hvc1.1.6.L123.B0"') === 'probably'; } catch (e) { } return ok ? v.dataset.hevc : v.dataset.src; };
  var vids = $$('.vid');
  if (vids.length) {
    var setV = function (box) { var v = $('video', box), on = !v.paused; box.classList.toggle('on', on); $('.vp', box).setAttribute('aria-label', (on ? 'Pause' : 'Play') + ' video'); };
    var playV = function (box) { var v = $('video', box); if (!v.src) v.src = CF.videoSrc(v); var p = v.play(); if (p && p.catch) p.catch(function () { }); };
    vids.forEach(function (box) {
      var v = $('video', box); ['play', 'pause'].forEach(function (e) { v.addEventListener(e, function () { setV(box); }); });
      $('.vp', box).addEventListener('click', function () { if (v.paused) { box._off = false; playV(box); } else { box._off = true; v.pause(); } });
    });
    // videos wait until the page has loaded, so they never hold up the text, pictures and prices
    var watchV = function () { if ('IntersectionObserver' in window) { var vo = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { if (!e.target._off && !reduce) playV(e.target); } else { var v = $('video', e.target); if (!v.paused) v.pause(); } }); }, { threshold: .3 }); vids.forEach(function (b) { vo.observe(b); }); } };
    if (document.readyState === 'complete') watchV(); else window.addEventListener('load', function () { setTimeout(watchV, 150); });
  }

  /* ---------- the film in the hero: a muted loop plays; "Watch with sound" plays the whole film
     (in the card on a computer, full screen on a phone), then the loop comes back ---------- */
  var fv = $('#filmV'), fp = $('#filmPlay'), fbox = $('#filmBox'), fc = $('#filmClose');
  if (fv && fp && fbox) {
    var loopV = $('video.loop', fbox), lay = null, back = null;
    var phone = function () { return window.matchMedia('(max-width: 900px)').matches; };
    var openFilm = function (e) {
      if (e) e.preventDefault();
      if (loopV && !loopV.paused) loopV.pause();
      fbox._off = true; fbox.classList.add('playing'); fp.hidden = true; fv.hidden = false; fv.controls = true; fv.muted = false;
      if (phone() && fc) {
        back = e && e.currentTarget;
        lay = document.createElement('div'); lay.className = 'film-lay'; lay.setAttribute('role', 'dialog'); lay.setAttribute('aria-modal', 'true'); lay.setAttribute('aria-label', 'Clean Force film');
        lay.appendChild(fv); lay.appendChild(fc); fc.hidden = false; document.body.appendChild(lay); document.body.style.overflow = 'hidden';
      }
      var p = fv.play(); if (p && p.catch) p.catch(function () { });
      (lay ? fc : fv).focus();
    };
    var closeFilm = function () {
      fv.pause(); fv.controls = false; fv.hidden = true; fbox.classList.remove('playing'); fp.hidden = false;
      if (lay) { fbox.insertBefore(fv, $('.vp', fbox)); fc.hidden = true; fbox.appendChild(fc); lay.remove(); lay = null; document.body.style.overflow = ''; if (back) back.focus(); }
      try { fv.currentTime = 0; } catch (x) { }
      fbox._off = false;
      if (loopV && !reduce) { if (!loopV.src) loopV.src = CF.videoSrc(loopV); var q = loopV.play(); if (q && q.catch) q.catch(function () { }); }
    };
    fp.addEventListener('click', openFilm);
    $$('[data-film]').forEach(function (b) { b.addEventListener('click', openFilm); });
    if (fc) fc.addEventListener('click', closeFilm);
    fv.addEventListener('ended', closeFilm);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fbox.classList.contains('playing')) closeFilm(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { if (!es[0].isIntersecting && !fv.paused && !lay) fv.pause(); }, { threshold: .1 }).observe(fbox);
  }

  /* ---------- dark mode: follows the device until the visitor picks one (shared with the admin) ---------- */
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function isDark() { var t = document.documentElement.dataset.theme; return t ? t === 'dark' : mq.matches; }
  function syncTheme() {
    var d = isDark();
    $$('[data-theme-toggle]').forEach(function (b) { b.setAttribute('aria-pressed', d); if (b.classList.contains('mnav-theme')) b.textContent = d ? 'Light mode' : 'Dark mode'; else b.setAttribute('aria-label', d ? 'Light mode' : 'Dark mode'); });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-theme-toggle]')) return;
    var next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('cf.theme', next); } catch (x) { }
    syncTheme();
  });
  if (mq.addEventListener) mq.addEventListener('change', syncTheme);
  syncTheme();

  window.CF_READY = true;
})();
