/* Clean Force home page: price list, before / after, price picker, live status and timeline. */
(function () {
  var CF = window.CF, D = window.CF_DATA, $ = CF.$, $$ = CF.$$, esc = CF.esc;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var A = CF.icon.arr;

  /* ---------- before / after (static photos, no data needed) ---------- */
  var ROOMS = [
    { k: 'living', name: 'Living room', cap: 'Deep cleaning, 2 bedrooms', svc: 'deep' },
    { k: 'kitchen', name: 'Kitchen', cap: 'Grease, hob and cupboards', svc: 'bath' },
    { k: 'bathroom', name: 'Bathroom', cap: 'Scale, mould and grout', svc: 'bath' },
    { k: 'bedroom', name: 'Bedroom', cap: 'Home cleaning, tidy and dust', svc: 'home' },
    { k: 'sofa', name: 'Sofa', cap: 'Shampoo and stains, 3 seats', svc: 'sofa' }
  ];
  var ba = $('#ba'), slider = CF.slider(ba), roomsEl = $('#rooms');
  roomsEl.innerHTML = ROOMS.map(function (r, i) {
    return '<button class="room" role="tab" aria-selected="' + (i === 0) + '" tabindex="' + (i ? -1 : 0) + '" data-k="' + r.k + '"><img src="assets/img/' + r.k + '-after.jpg" alt="" loading="lazy">' + r.name + '<span class="arrow">' + A.replace('<svg', '<svg width="18" height="18"') + '</span></button>';
  }).join('');
  var tabs = $$('.room', roomsEl);
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () {
      var r = ROOMS[i], bi = $('.before', ba), ai = $('.after', ba);
      tabs.forEach(function (x) { x.setAttribute('aria-selected', x === t); x.tabIndex = x === t ? 0 : -1; });
      ba.style.opacity = .4;
      var n = 0, done = function () { if (++n === 2) { ba.style.opacity = 1; slider.sweep(); } };
      bi.onload = ai.onload = done;
      bi.src = 'assets/img/ba/' + r.k + '-before.jpg'; ai.src = 'assets/img/ba/' + r.k + '-after.jpg';
      bi.alt = r.name + ' before cleaning'; ai.alt = 'The same ' + r.name.toLowerCase() + ' after cleaning';
      if (bi.complete && ai.complete) { n = 0; done(); done(); }
      $('#baCap').innerHTML = '<b>' + r.name + '</b> &middot; ' + r.cap;
      $('#baBook').href = 'book.html?service=' + r.svc;
    });
    t.addEventListener('keydown', function (e) {
      var j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : null;
      if (j === null) return; e.preventDefault(); j = (j + tabs.length) % tabs.length; tabs[j].focus(); tabs[j].click();
    });
  });
  ba.style.transition = 'opacity .3s';
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es, o) { if (es[0].isIntersecting) { o.disconnect(); setTimeout(slider.sweep, 400); } }, { threshold: .5 }).observe(ba);
  // the other rooms' photos load when someone is about to pick that room, not on every visit
  var warm = function (k) { if (warm[k]) return; warm[k] = 1; new Image().src = 'assets/img/ba/' + k + '-before.jpg'; new Image().src = 'assets/img/ba/' + k + '-after.jpg'; };
  tabs.forEach(function (t) { ['pointerenter', 'touchstart', 'focus'].forEach(function (ev) { t.addEventListener(ev, function () { warm(t.dataset.k); }, { passive: true }); }); });

  /* ---------- areas ---------- */
  $('#areaList').innerHTML = D.areas.map(function (a, i) {
    return '<a class="area" href="book.html?area=' + a.id + '" data-reveal style="--d:' + (i * .08) + 's"><img src="' + a.img + '" alt="' + esc(a.name) + ' from above" loading="lazy"><span class="nm"><b>' + esc(a.name) + '</b><span class="ic">' + A + '</span></span></a>';
  }).join('');
  CF.reveal($('#areaList'));

  /* ---------- everything below reads prices and bookings ---------- */
  CF.ready('public').then(function () {
    var db = CF.db();

    // price rows
    $('#rows').innerHTML = CF.catalogue(db).map(function (s, i) {
      return '<a class="cgc srow" href="' + (CF.fromPrice(s.id, db) ? 'book.html?service=' + s.id : 'services.html#' + s.id) + '" data-reveal style="--d:' + (i * .05) + 's"><span class="ph"><img src="' + s.img + '" alt="" loading="lazy"></span>' +
        '<span class="bd"><h3>' + esc(s.label || s.name) + '</h3><span class="s">' + esc(s.short) + '</span>' + (CF.fromPrice(s.id, db) ? '<span class="hr">' + CF.ico('clock') + CF.hoursRange(s.id) + (s.monthly ? ' a visit' : '') + '</span>' : '') +
        '<span class="p"><span><small>' + (CF.fromPrice(s.id, db) ? s.monthly ? 'from, a month' : 'from' : '&nbsp;') + '</small>' + CF.priceText(CF.fromPrice(s.id, db)) + '</span><span class="ic">' + A + '</span></span></span></a>';
    }).join('') + '<a class="cgc ask" href="https://wa.me/' + D.phoneIntl + '" target="_blank" rel="noopener" data-reveal><span class="bd"><h3>Not sure?</h3><span class="s">Tell us about the place and we will help you pick.</span><span class="p"><span>WhatsApp us</span><span class="ic">' + A + '</span></span></span></a>';
    CF.reveal($('#rows'));
    $('#monthlyFrom').textContent = CF.priceText(CF.fromPrice('monthly', db));
    $('#officeFrom').textContent = CF.priceText(CF.fromPrice('office', db));
    var froms = D.services.map(function (s) { return CF.fromPrice(s.id, db); }).filter(Boolean);
    $('#mFrom').textContent = CF.priceText(froms.length ? Math.min.apply(null, froms) : 0);

    // price picker
    var st = { s: 'deep', o: '2br', add: [] };
    var NAMES = { home: 'Home', deep: 'Deep', move: 'Move out', sofa: 'Sofa', bath: 'Bathroom', monthly: 'Monthly', office: 'Business', mattress: 'Mattress', ac: 'AC' };
    var can = D.services.filter(function (s) { return CF.fromPrice(s.id, db); });
    if (can.length && !CF.fromPrice(st.s, db)) st.s = can[0].id;
    $('#cSvc').innerHTML = can.map(function (s) { return '<button type="button" data-s="' + s.id + '" aria-pressed="' + (s.id === st.s) + '">' + CF.ico(s.id) + (NAMES[s.id] || s.name) + '</button>'; }).join('');
    function drawSizes() {
      var s = CF.service(st.s), sizes = CF.priced(s.id, db);
      if (!sizes.length) sizes = s.options;
      if (!sizes.some(function (o) { return o.id === st.o; })) st.o = sizes[Math.min(1, sizes.length - 1)].id;
      $('#cSize').classList.toggle('four', sizes.length === 4); $('#cSize').innerHTML = sizes.map(function (o) {
        return '<button type="button" class="size" data-o="' + o.id + '" aria-pressed="' + (o.id === st.o) + '"><span class="sz-row">' + CF.sizeIcon(s.id, o.id) + '</span><b>' + esc(o.name) + '</b><small>' + CF.money(CF.price(s.id, o.id, db)) + ' &middot; ' + CF.hours(s.id, o.id) + '</small></button>';
      }).join('');
      var ads = CF.addonsFor(s.id).filter(function (a) { return !a.per; }); // the quick price picker leaves out counted extras (dining chairs)
      $('#cAdd').hidden = !ads.length;
      var flat = ads.length > 0;
      if (!flat) st.add = [];
      $('#cAdd').innerHTML = flat ? ads.map(function (a) { return '<label><input type="checkbox" value="' + a.id + '"' + (st.add.indexOf(a.id) > -1 ? ' checked' : '') + '><span>' + CF.ico(a.id) + esc(a.name) + ' <small>+' + a.price + '</small></span></label>'; }).join('') : '';
    }
    function out() {
      var s = CF.service(st.s), o = CF.option(st.s, st.o), total = CF.quote(st.s, st.o, st.add, db);
      $('#cLbl').textContent = s.name + ', ' + o.name.toLowerCase() + ', ' + CF.hours(s.id, o.id) + (st.add.length ? ' + ' + st.add.length + ' extra' + (st.add.length > 1 ? 's' : '') : '');
      CF.tween($('#cPrice'), total, function (v) { return v.toLocaleString('en-US'); });
      $('.out .big small').textContent = s.monthly ? 'MVR a month' : 'MVR';
      $('#cIncl').innerHTML = (s.incl || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
      $('#cBook').href = 'book.html?service=' + st.s + '&option=' + st.o + (st.add.length ? '&addons=' + st.add.join(',') : '');
    }
    $('#cSvc').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      st.s = b.dataset.s; $$('#cSvc button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); drawSizes(); out();
    });
    $('#cSize').addEventListener('click', function (e) {
      var b = e.target.closest('.size'); if (!b) return;
      st.o = b.dataset.o; $$('#cSize .size').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); out();
    });
    $('#cAdd').addEventListener('change', function () { st.add = $$('#cAdd input:checked').map(function (x) { return x.value; }); out(); });
    drawSizes(); out();

    // live status, next free time, timeline
    function hm(h) { var hh = Math.floor(h), mm = Math.round((h - hh) * 60); if (mm === 60) { hh++; mm = 0; } return CF.pad(hh % 24) + ':' + CF.pad(mm); }
    function nextFree() {
      var t = CF.today();
      for (var d = 1; d <= D.bookAhead; d++) {
        var date = CF.addDays(t, d);
        for (var k = 0; k < D.slots.length; k++) if (!CF.slotProblem(date, D.slots[k], null, CF.db())) return { date: date, slot: D.slots[k] };
      }
      return null;
    }
    function live() {
      var now = CF.mvNow(), h = now.getHours() + now.getMinutes() / 60, t = CF.today();
      // first window 9 am, the last ends 9 pm; closed on Fridays (fridayFrom '24:00'), or open from 2 pm if fridayFrom is '14:00'
      var shut = D.fridayFrom >= '24:00', fri = CF.isFriday(t), friNext = CF.isFriday(CF.addDays(t, 1));
      var startH = fri ? (shut ? 99 : 14) : 9, open = h >= startH && h < 21;
      var T, S;
      if (open) { T = 'Out cleaning now'; S = 'Until 9 pm today'; }
      else if (fri && shut) { T = 'Closed on Fridays'; S = 'Out again tomorrow at 9 am'; }
      else if (h < startH) { T = 'Out from ' + (startH === 9 ? '9\u00a0am' : '2\u00a0pm'); S = 'Booking online is open'; }
      else { T = 'Done for today'; S = friNext ? (shut ? 'Closed tomorrow, Friday. Back on Saturday at 9 am' : 'Out again tomorrow at 2 pm') : 'Out again tomorrow at 9 am'; }
      [['#liveDot', '#liveT', '#liveS'], ['#ctaDot', '#ctaT', '#ctaS']].forEach(function (ids) {
        $(ids[0]).classList.toggle('off', !open); $(ids[1]).textContent = T; $(ids[2]).textContent = S;
      });
      $('#ctaDot').style.background = open ? 'var(--cyan)' : 'rgba(255,255,255,.4)';

      var nf = nextFree();
      if (nf) {
        $('#nextT').textContent = CF.relDay(nf.date) + ', ' + CF.slotLabel(nf.slot);
        $('#nextTile').href = 'book.html?date=' + nf.date + '&slot=' + nf.slot;
      }
      // timeline: book now, paid and confirmed within half an hour in office hours, then the next free time
      var nowH = h, confirmH = nowH + .5, cDay = t;
      confirmH = Math.ceil(confirmH * 12) / 12;
      if (nowH < 9) { confirmH = 9.25; } else if (confirmH >= 22) { confirmH = 9.25; cDay = CF.addDays(t, 1); }
      $('#t1d').textContent = 'Now'; $('#t1').textContent = hm(nowH);
      $('#t2d').textContent = CF.relDay(cDay); $('#t2').textContent = hm(confirmH);
      if (nf) { $('#t3d').textContent = CF.relDay(nf.date); $('#t3').textContent = nf.slot; }
    }
    live(); setInterval(live, 60000);
    CF.onChange(function () { live(); });
  }, function () { var cp = $('#cPrice'); if (cp) cp.innerHTML = '<a href="services.html">See our prices</a>'; }); // offline: point to the price list

  /* ---------- timeline arc draws in as you scroll ---------- */
  var prog = $('#arcProg'), tl = $('#tl');
  if (prog && prog.getTotalLength) {
    var L = prog.getTotalLength();
    prog.style.strokeDasharray = L; prog.style.strokeDashoffset = L;
    var drawArc = function () {
      var r = tl.getBoundingClientRect(), vh = window.innerHeight;
      var p = reduce ? 1 : Math.max(0, Math.min(1, (vh * .9 - r.top) / (r.height + vh * .3)));
      prog.style.strokeDashoffset = L * (1 - p);
    };
    window.addEventListener('scroll', drawArc, { passive: true }); drawArc();
  }
})();
