/* Clean Force admin: a simple ERP over the store (bookings board, customers, sales, schedule, prices). */
(function () {
  var CF = window.CF, D = window.CF_DATA;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = CF.esc, money = CF.money;
  var view = $('#view'), drawer = $('#drawer'), dbg = $('#drawerBg'), tip = $('#tip');
  var db, today = CF.today();
  var BK_KEY = 'cf.admin.bk';
  var ui = { bk: { mode: 'board', r: 'upcoming', f: 'upcoming', area: '', team: '', n: 40, q: '', cx: false, lane: 'new', shown: {} }, cu: { sort: 'last', area: '', q: '', n: 50 }, month: today.slice(0, 7) };

  /* the bookings filters survive opening a booking, a reload and coming back (per tab) */
  (function () {
    try {
      var s = JSON.parse(sessionStorage.getItem(BK_KEY) || 'null');
      if (s) ['mode', 'r', 'f', 'area', 'team', 'q', 'cx', 'lane'].forEach(function (k) { if (s[k] !== undefined && s[k] !== null) ui.bk[k] = s[k]; });
    } catch (e) { /* storage blocked: defaults */ }
  })();
  function saveBk() {
    var s = ui.bk;
    try { sessionStorage.setItem(BK_KEY, JSON.stringify({ mode: s.mode, r: s.r, f: s.f, area: s.area, team: s.team, q: s.q, cx: s.cx, lane: s.lane })); } catch (e) { /* nothing to keep */ }
  }

  function load() { db = CF.db(); today = CF.today(); D.teams = CF.crews(db); }
  /* every change goes through CF.api; on success redraw, on failure say why. Resolves the result, or null on failure */
  function act(p, msg, after) {
    return p.then(function (r) { load(); if (msg) toast(typeof msg === 'function' ? msg(r) : msg); if (after) after(r); else route(); return r; },
      function (e) { toast(CF.problem(e)); load(); route(); return null; });
  }
  var STAGE = { booked: 'New request', confirmed: 'Confirmed and paid', cleaning: 'Cleaning on-going', done: 'Cleaning completed' };
  D.statuses.forEach(function (x) { if (STAGE[x.id]) x.name = STAGE[x.id]; });
  var NEXT = { booked: ['confirmed', 'Confirm and paid'], confirmed: ['onway', 'On the way'], onway: ['cleaning', 'Start'], cleaning: ['done', 'Done'] };
  function stepBtn(b) {
    if (b.status === 'cancelled') return '<span class="pill cancelled">Cancelled</span>';
    if (NEXT[b.status]) return '<button class="b b-sm b-step s-' + b.status + '" data-step="' + b.id + '" title="Mark as ' + CF.statusName(NEXT[b.status][0]).toLowerCase() + '">' + NEXT[b.status][1] + '</button>';
    return '';
  }
  function toast(m) { var t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('on'); }, 2600); }
  function cust(b) { return CF.customer(b.customerId, db) || { name: 'Unknown', phone: '', email: '' }; }
  function svcLine(b) { var s = CF.service(b.service), o = CF.option(b.service, b.option); return (s ? s.name : b.service) + (o ? ', ' + o.name : ''); }
  function pill(st) { return '<span class="pill ' + st + '">' + CF.statusName(st) + '</span>'; }
  function payPill(b) {
    if (b.status === 'cancelled') return '<span class="muted small">None</span>';
    if (!CF.due(b)) return '<span class="pill paid">Paid</span>';
    return '<span class="muted small">' + (b.status === 'booked' ? (b.method === 'cash' ? 'Cash' : 'Transfer') : 'No payment recorded') + '</span>';
  }
  function month(iso) { return iso.slice(0, 7); }
  function monthName(ym) { var p = ym.split('-'); return new Date(+p[0], +p[1] - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }); }
  function shiftMonth(ym, n) { var p = ym.split('-'); var d = new Date(+p[0], +p[1] - 1 + n, 1); return d.getFullYear() + '-' + CF.pad(d.getMonth() + 1); }
  function payments(filter) {
    var out = [];
    db.bookings.forEach(function (b) { (b.payments || []).forEach(function (p) { if (!filter || filter(p, b)) out.push({ p: p, b: b }); }); });
    return out;
  }
  function initials(n) { return n.split(' ').map(function (w) { return w[0]; }).slice(0, 2).join('').toUpperCase(); }
  /* active crews, plus the one this job already has even when that crew is off now (saving must not wipe it) */
  function crewOpts(sel) {
    var list = D.teams.slice(), cur = sel && CF.team(sel, db);
    if (cur && !list.some(function (t) { return t.id === sel; })) list.push(cur);
    return list.map(function (t) { return '<option value="' + t.id + '"' + (t.id === sel ? ' selected' : '') + '>' + esc(t.name) + (t.active === false ? ' (off)' : '') + '</option>'; }).join('');
  }
  function teamSel(b) { return '<select class="sel" data-set="team" data-id="' + b.id + '" aria-label="Crew for ' + b.id + '"><option value="">No crew</option>' + crewOpts(b.team) + '</select>'; }
  function areaOpts(sel) { return '<option value="">All areas</option>' + D.areas.map(function (a) { return '<option value="' + a.id + '"' + (sel === a.id ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join(''); }
  function teamOpts(sel) { return '<option value="">All crews</option>' + crewOpts(sel); }
  /* the booking search: CF number, name, phone, email, address */
  function matchQ(b, q) { var c = cust(b); return (b.id + ' ' + c.name + ' ' + c.phone + ' ' + (c.email || '') + ' ' + (c.contact || '') + ' ' + b.address).toLowerCase().indexOf(q) > -1; }
  /* focus the first of these that is on screen (an action re-renders the view) */
  function focusFirst(sels) {
    for (var i = 0; i < sels.length; i++) {
      if (!sels[i]) continue;
      var el = view.querySelector(sels[i]);
      if (el && el.offsetParent !== null) { el.focus({ preventScroll: false }); return true; }
    }
    return false;
  }
  function focusJob(id, alt) {
    focusFirst(['[data-step="' + id + '"]', '[data-pay="' + id + '"]', '[data-open="' + id + '"]',
      alt && '[data-step="' + alt + '"]', alt && '[data-pay="' + alt + '"]', alt && '[data-open="' + alt + '"]', '.ltabs [aria-pressed="true"]']);
  }

  /* ---------- theme: Auto (follow the device), Light or Dark; shared with the website ---------- */
  var THEMES = { auto: 'Auto', light: 'Light', dark: 'Dark' }, ORDER = ['auto', 'light', 'dark'];
  var theme = document.documentElement.dataset.theme === 'light' || document.documentElement.dataset.theme === 'dark' ? document.documentElement.dataset.theme : 'auto';
  function applyTheme(t, keep) {
    theme = THEMES[t] ? t : 'auto';
    if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
    if (!keep) { try { if (theme === 'auto') localStorage.removeItem('cf.theme'); else localStorage.setItem('cf.theme', theme); } catch (e) { /* this tab only */ } }
    var b = $('#themeBtn'); if (b) { b.textContent = 'Theme: ' + THEMES[theme]; b.setAttribute('aria-label', 'Colour theme: ' + THEMES[theme] + '. Change it'); }
  }
  applyTheme(theme, true);
  $('#themeBtn').addEventListener('click', function () { applyTheme(ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]); toast('Theme: ' + THEMES[theme]); });
  window.addEventListener('storage', function (e) { if (e.key === 'cf.theme') applyTheme(e.newValue || 'auto', true); });

  /* ---------- auth ---------- */
  function authed() { return !!CF.auth.staff(); }
  function start() {
    if (!authed()) { $('#login').hidden = false; $('#app').hidden = true; return; }
    $('#login').hidden = true; $('#app').hidden = false;
    var st = CF.auth.staff(); $('#who').textContent = st.name || 'Office';
    route();
  }
  $('#loginForm').addEventListener('submit', function (e) {
    e.preventDefault(); var f = this, btn = f.querySelector('button'); btn.disabled = true; $('#loginErr').hidden = true;
    CF.auth.staffSignIn(f.user.value, f.pass.value).then(function () { return CF.ready('staff'); }).then(function () { btn.disabled = false; start(); },
      function (x) { btn.disabled = false; $('#loginErr').textContent = CF.problem(x); $('#loginErr').hidden = false; });
  });
  $('#logout').addEventListener('click', function () { CF.auth.staffSignOut().then(start); });
  $('#resetBtn').addEventListener('click', function () { if (confirm('Reset all demo data? Bookings made on the website in this browser will be removed.')) act(CF.api.reset(), 'Demo data reset'); });
  $('#pwBtn').addEventListener('click', function () {
    openDrawer('<div class="dr-h"><h2>Change password</h2><button class="x" aria-label="Close">&times;</button></div>' +
      '<form class="dr-b" id="pwf"><p class="muted small">For this staff login. Other devices stay signed in until they sign out.</p>' +
      '<label class="f"><span>New password</span><input name="p1" type="password" minlength="10" autocomplete="new-password" required></label>' +
      '<label class="f"><span>Type it again</span><input name="p2" type="password" minlength="10" autocomplete="new-password" required></label>' +
      '<p class="err" id="pwErr" hidden role="alert"></p></form>' +
      '<div class="dr-f"><button class="b" id="cls">Close</button><button class="b b-pri" id="pwSave">Save password</button></div>');
    var f = $('#pwf'), e = $('#pwErr'), say = function (m) { e.textContent = m; e.hidden = !m; };
    $('#cls').addEventListener('click', closeDrawer);
    var save = function (ev) {
      if (ev) ev.preventDefault();
      if (f.p1.value.length < 10) return say('Use at least 10 characters.');
      if (f.p1.value !== f.p2.value) return say('The two passwords are not the same.');
      var btn = $('#pwSave'); btn.disabled = true; say('');
      CF.auth.changePassword(f.p1.value).then(function () { closeDrawer(); toast('Password changed'); }, function (x) { btn.disabled = false; say(CF.problem(x)); });
    };
    f.addEventListener('submit', save); $('#pwSave').addEventListener('click', save);
  });
  if (!CF.isDemo()) { $('#pwBtn').hidden = false; $('#resetBtn').hidden = true; $('#uLbl').textContent = 'Email'; var lf = $('#loginForm'); lf.user.value = ''; lf.pass.value = ''; lf.user.type = 'email'; $('#demoNote').hidden = true; }

  /* ---------- router ---------- */
  var TITLES = { today: 'Today', bookings: 'Bookings', customers: 'Customers', customer: 'Customer', sales: 'Sales', expenses: 'Expenses', quotes: 'Quotes', invoices: 'Invoices', teams: 'Schedule', crews: 'Crews', prices: 'Prices' };
  function route() {
    load(); tip.hidden = true; closePop();
    var h = (location.hash.slice(1) || 'today').split('/'), v = VIEWS[h[0]] ? h[0] : 'today';
    $$('.snav a').forEach(function (a) { a.classList.toggle('on', a.dataset.v === (v === 'customer' ? 'customers' : v)); if (a.classList.contains('on')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('#title').textContent = TITLES[v];
    document.title = TITLES[v] + ' | Clean Force Admin';
    view.dataset.view = v;
    VIEWS[v](h[1]);
    $('#side').classList.remove('open'); $('#menu').setAttribute('aria-expanded', 'false');
  }
  window.addEventListener('hashchange', function () { route(); view.focus({ preventScroll: true }); window.scrollTo(0, 0); });
  $('#menu').addEventListener('click', function () { var o = $('#side').classList.toggle('open'); this.setAttribute('aria-expanded', o); });
  var typing = function () { var a = document.activeElement; return a && a.matches('textarea, input:not([type=checkbox]):not([type=radio])') && view.contains(a); };
  var pending = false;
  CF.onChange(function () { if (!authed()) return; if (drawer.hidden && !typing() && pop.hidden && !dragId) route(); else { load(); pending = drawer.hidden; } toast('New data from the website'); });
  view.addEventListener('focusout', function () { if (pending) setTimeout(function () { if (!typing() && drawer.hidden) { pending = false; route(); } }, 0); });

  /* inline selects (team / status) */
  view.addEventListener('change', function (e) {
    var t = e.target; if (!t.dataset.set) return;
    var patch = {}; patch[t.dataset.set] = t.value; var id = t.dataset.id, k = t.dataset.set, bk = CF.booking(id, db), cl = k === 'team' && t.value && bk ? clashText(bk, bk.date, bk.slot, t.value) : '';
    act(CF.api.updateBooking(id, patch), id + ': ' + (k === 'team' ? (t.value ? CF.team(t.value).name : 'no crew') + (cl ? '. ' + cl : '') : CF.statusName(t.value)),
      function () { route(); focusFirst(['[data-set="' + k + '"][data-id="' + id + '"]']); });
  });
  view.addEventListener('click', function (e) {
    var el = e.target.closest('[data-open], [data-cust], [data-go], [data-step], [data-add], [data-cellmenu], [data-dayclose], [data-dayopen], [data-more], [data-ltab], [data-doc], [data-exp], [data-crew]');
    if (!el || e.target.closest('select')) return;
    var kc = el.closest('.kc'), nb = kc && (kc.nextElementSibling || kc.previousElementSibling), alt = nb && nb.dataset ? nb.dataset.id : '';
    if (el.dataset.step) {
      load(); var sb = CF.booking(el.dataset.step, db); if (!sb || !NEXT[sb.status]) { route(); return; }
      el.disabled = true; var to = NEXT[sb.status][0];
      act(CF.api.updateBooking(sb.id, { status: to }), sb.id + ': ' + CF.statusName(to), function () { route(); focusJob(sb.id, alt); });
    } else if (el.dataset.doc) openDoc(el.dataset.doc);
    else if (el.dataset.exp) { load(); editExpense(db.expenses.filter(function (x) { return x.id === el.dataset.exp; })[0]); }
    else if (el.dataset.crew) editCrew(el.dataset.crew);
    else if (el.dataset.open) openBooking(el.dataset.open);
    else if (el.dataset.cust) location.hash = 'customer/' + el.dataset.cust;
    else if (el.dataset.go) location.hash = el.dataset.go;
    else if (el.hasAttribute('data-add')) { var c1 = el.closest('.scell'); newBooking(null, c1.dataset.date, c1.dataset.slot); }
    else if (el.hasAttribute('data-cellmenu')) cellMenu(el);
    else if (el.dataset.dayclose) closeForm(el, el.dataset.dayclose, '');
    else if (el.dataset.dayopen) setBlock(el.dataset.dayopen, '', false, '');
    else if (el.dataset.more) { var s = ui.bk; s.shown[el.dataset.more] = (s.shown[el.dataset.more] || 30) + 30; VIEWS.bookings(); }
    else if (el.dataset.ltab) {
      ui.bk.lane = el.dataset.ltab; saveBk();
      $$('.lane', view).forEach(function (l) { l.classList.toggle('m-on', l.dataset.lane === ui.bk.lane); });
      $$('.ltabs button', view).forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.ltab === ui.bk.lane); });
    }
  });
  view.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' && e.target.matches('tr.click')) || ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button][data-open]'))) { e.preventDefault(); e.target.click(); }
  });

  /* ---------- drag and drop: board cards between lanes, schedule jobs between cells ---------- */
  var dragId = null;
  function dropTarget(el) { return el && el.closest ? el.closest('.lane[data-lane], .scell[data-date]') : null; }
  function dropOk(t) {
    load(); var b = CF.booking(dragId, db); if (!b) return false;
    if (t.dataset.lane) return true;
    return t.dataset.date >= today;
  }
  function clearDrag() { $$('.dragging, .over, .no', view).forEach(function (x) { x.classList.remove('dragging', 'over', 'no'); }); }
  view.addEventListener('dragstart', function (e) {
    var k = e.target.closest && e.target.closest('[draggable="true"][data-id]'); if (!k) return;
    dragId = k.dataset.id; closePop();
    try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* old engines */ }
    setTimeout(function () { k.classList.add('dragging'); }, 0);
  });
  view.addEventListener('dragend', function () { dragId = null; clearDrag(); });
  view.addEventListener('dragover', function (e) {
    if (!dragId) return; var t = dropTarget(e.target); if (!t) return;
    e.preventDefault(); // accept, so a refused drop can still say why
    var ok = dropOk(t);
    try { e.dataTransfer.dropEffect = ok ? 'move' : 'none'; } catch (x) { }
    if (!t.classList.contains(ok ? 'over' : 'no')) { clearDragMarks(); t.classList.add(ok ? 'over' : 'no'); }
  });
  function clearDragMarks() { $$('.over, .no', view).forEach(function (x) { x.classList.remove('over', 'no'); }); }
  view.addEventListener('dragleave', function (e) { var t = dropTarget(e.target); if (t && !t.contains(e.relatedTarget)) t.classList.remove('over', 'no'); });
  view.addEventListener('drop', function (e) {
    var t = dropTarget(e.target); if (!t || !dragId) return;
    e.preventDefault(); var id = dragId; dragId = null; clearDrag();
    if (t.dataset.lane) dropLane(id, t.dataset.lane); else dropCell(id, t.dataset.date, t.dataset.slot);
  });

  /* ---------- chart: single series bars, hover tooltip ---------- */
  function barChart(host, data, fmtTip) {
    var W = 760, H = 220, L = 46, R = 8, T = 10, B = 26;
    var max = Math.max.apply(null, data.map(function (d) { return d.v; }).concat([1]));
    var step = Math.pow(10, Math.floor(Math.log10(max / 4))); var nice = [1, 2, 2.5, 5, 10].map(function (m) { return m * step; }).filter(function (s) { return max / s <= 5; })[0] || step * 10;
    var top = Math.ceil(max / nice) * nice, n = data.length, bw = (W - L - R) / n, gap = Math.min(4, bw * .25);
    var y = function (v) { return T + (H - T - B) * (1 - v / top); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Bar chart">';
    s += '<g class="grid">'; for (var g = 0; g <= top; g += nice) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(g) + '" y2="' + y(g) + '"/>'; s += '</g>';
    s += '<g class="ax">'; for (g = 0; g <= top; g += nice) s += '<text x="' + (L - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + (g >= 1000 ? (g / 1000) + 'k' : g) + '</text>';
    var every = Math.ceil(n / (host.clientWidth && host.clientWidth < 500 ? 4 : 8));
    data.forEach(function (d, i) { if (i % every === 0 || (i === n - 1 && (n - 1) % every >= every / 2)) s += '<text x="' + (L + bw * i + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(d.l) + '</text>'; });
    s += '</g>';
    data.forEach(function (d, i) {
      var x = L + bw * i + gap / 2, w = bw - gap, yy = y(d.v), base = y(0), h = base - yy, r = Math.min(4, w / 2, h);
      s += '<g data-i="' + i + '"><rect class="hit" x="' + (L + bw * i) + '" y="' + T + '" width="' + bw + '" height="' + (H - T - B) + '"/>';
      if (d.v > 0) s += '<path class="bar-m" d="M' + x + ',' + base + 'V' + (yy + r) + 'Q' + x + ',' + yy + ' ' + (x + r) + ',' + yy + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + yy + ' ' + (x + w) + ',' + (yy + r) + 'V' + base + 'Z"/>';
      s += '</g>';
    });
    s += '<line class="base" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '"/></svg>';
    host.innerHTML = s; host.classList.add('chart');
    $$('g[data-i]', host).forEach(function (g) {
      g.addEventListener('pointerenter', function () { var d = data[+g.dataset.i]; g.classList.add('on'); tip.hidden = false; tip.innerHTML = fmtTip(d); });
      g.addEventListener('pointermove', function (e) { tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; });
      g.addEventListener('pointerleave', function () { g.classList.remove('on'); tip.hidden = true; });
    });
  }
  function hbars(rows) {
    var max = Math.max.apply(null, rows.map(function (r) { return r.v; }).concat([1]));
    return '<div class="hbars">' + rows.map(function (r) {
      return '<div class="hb"><span>' + esc(r.l) + '</span><span class="tr"><span class="fill" style="display:block;width:' + (r.v / max * 100).toFixed(1) + '%"></span></span><span class="v">' + money(r.v) + (r.s ? '<small>' + esc(r.s) + '</small>' : '') + '</span></div>';
    }).join('') + '</div>';
  }

  var VIEWS = {};

  /* ---------- TODAY ---------- */
  VIEWS.today = function () {
    var ym = month(today), prev = shiftMonth(ym, -1), dayN = +today.slice(8);
    var coll = 0, collPrev = 0;
    income().forEach(function (x) {
      if (month(x.date) === ym) coll += x.amt;
      if (month(x.date) === prev && +x.date.slice(8) <= dayN) collPrev += x.amt;
    });
    var jobs = db.bookings.filter(function (b) { return month(b.date) === ym && b.status === 'done'; }).length;
    var newC = db.customers.filter(function (c) { return month(c.since) === ym; }).length;
    var ch = collPrev ? Math.round((coll - collPrev) / collPrev * 100) : 0;
    var todays = db.bookings.filter(function (b) { return b.date === today && b.status !== 'cancelled'; }).sort(function (a, b) { return a.slot.localeCompare(b.slot); });
    var tomorrow = db.bookings.filter(function (b) { return b.date === CF.addDays(today, 1) && b.status !== 'cancelled'; });
    var unconf = db.bookings.filter(function (b) { return b.status === 'booked' && b.date >= today; });

    view.innerHTML =
      '<div class="g g4">' +
      '<button class="card kpi act" data-go="sales"><span>Sales this month</span><b>' + money(coll) + '</b><small class="' + (ch >= 0 ? 'up' : 'down') + '">' + (ch >= 0 ? '+' : '') + ch + '% on the same days last month</small></button>' +
      '<button class="card kpi act" data-go="bookings"><span>Cleans done this month</span><b>' + jobs + '</b><small>' + todays.length + ' today, ' + tomorrow.length + ' tomorrow</small></button>' +
      '<button class="card kpi act" data-go="bookings"><span>New requests</span><b>' + unconf.length + '</b><small>waiting for payment</small></button>' +
      '<button class="card kpi act" data-go="customers"><span>New customers this month</span><b>' + newC + '</b><small>' + db.customers.length + ' customers in total</small></button></div>' +
      '<div class="g g21 mt"><div class="card"><div class="card-h"><h2>Sales, last 30 days</h2><span class="muted small">Money received per day</span></div><div class="card-b"><div id="ch30"></div></div></div>' +
      '<div class="card"><div class="card-h"><h2>New requests</h2><span class="muted small">' + unconf.length + ' to confirm</span></div><div class="card-b">' +
      (unconf.length ? unconf.slice(0, 3).map(function (b) { var c = cust(b); return '<div class="lrow" style="grid-template-columns:1fr auto"><button class="who" data-open="' + b.id + '"><b>' + esc(c.name) + '</b><small>' + CF.fmtDate(b.date, true) + ', ' + b.slot + ' &middot; ' + esc(svcLine(b)) + '</small></button><a class="b b-sm" href="tel:+960' + c.phone + '">Call</a></div>'; }).join('') : '<p class="empty">All bookings are confirmed.</p>') +
      '</div></div></div>' +
      '<div class="mt"><div class="card"><div class="card-h"><h2>Today, ' + CF.fmtDate(today, true) + '</h2><span class="muted small">' + todays.length + ' jobs</span></div><div class="card-b">' +
      (todays.length ? todays.map(function (b) {
        var c = cust(b);
        return '<div class="lrow job s-' + b.status + '"><span class="t">' + b.slot + '</span><button class="who" data-open="' + b.id + '"><b>' + esc(c.name) + ' ' + pill(b.status) + '</b><small>' + esc(svcLine(b)) + ' &middot; ' + esc(b.address) + ', ' + esc(CF.area(b.area).name) + '</small></button>' + teamSel(b) + stepBtn(b) + '</div>';
      }).join('') : '<p class="empty">No jobs today.</p>') + '</div></div>' +
      '</div>';

    var days = []; for (var i = 29; i >= 0; i--) days.push(CF.addDays(today, -i));
    var by = {}; income().forEach(function (x) { by[x.date] = (by[x.date] || 0) + x.amt; });
    barChart($('#ch30'), days.map(function (d) { return { l: CF.fmtDate(d), v: by[d] || 0, d: d }; }), function (d) { return CF.fmtDate(d.d, true) + '<br><b>' + money(d.v) + '</b>'; });
  };

  /* ---------- BOOKINGS: a board by status (default) or the list ---------- */
  var LANES = [
    { id: 'new', name: 'New Request', st: 'booked' },
    { id: 'confirmed', name: 'Confirmed and Paid', st: 'confirmed' },
    { id: 'onway', name: 'On the way', st: 'onway' },
    { id: 'cleaning', name: 'Cleaning On-going', st: 'cleaning' },
    { id: 'done', name: 'Cleaning completed', st: 'done' },
    { id: 'cancelled', name: 'Cancelled', st: 'cancelled' }
  ];
  var LANE_PAGE = 30;
  function laneOf(b) { return b.status === 'booked' ? 'new' : b.status; }
  function laneById(id) { return LANES.filter(function (l) { return l.id === id; })[0]; }
  /* Upcoming = everything from today on, plus older jobs that are not finished */
  var RANGES = {
    today: ['Today', function (b) { return b.date === today; }],
    tomorrow: ['Tomorrow', function (b) { return b.date === CF.addDays(today, 1); }],
    week: ['This week', function (b) { return b.date >= today && b.date <= CF.addDays(today, 6); }],
    upcoming: ['Upcoming', function (b) { return b.date >= today || b.status === 'booked' || b.status === 'onway' || b.status === 'cleaning'; }],
    past30: ['Past 30 days', function (b) { return b.date >= CF.addDays(today, -30) && b.date <= today; }],
    all: ['All', function () { return true; }]
  };
  function modeSeg(m) {
    return '<div class="seg" role="group" aria-label="View"><button id="bkBoard" data-mode="board" aria-pressed="' + (m === 'board') + '">Board</button><button id="bkList" data-mode="list" aria-pressed="' + (m === 'list') + '">List</button></div>';
  }
  function bindCommon(redraw) {
    var s = ui.bk;
    $$('[data-mode]', view).forEach(function (b) { b.addEventListener('click', function () { s.mode = b.dataset.mode; VIEWS.bookings(); var n = $('[data-mode="' + s.mode + '"]', view); n && n.focus(); }); });
    $('#fArea').addEventListener('change', function () { s.area = this.value; s.shown = {}; redraw(); $('#fArea').focus(); });
    $('#fTeam').addEventListener('change', function () { s.team = this.value; s.shown = {}; redraw(); $('#fTeam').focus(); });
    var fq = $('#fQ'); fq.addEventListener('input', function () { s.q = this.value; s.shown = {}; clearTimeout(fq._t); fq._t = setTimeout(function () { redraw(); var n = $('#fQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); });
  }
  VIEWS.bookings = function () {
    if (!RANGES[ui.bk.r]) ui.bk.r = 'upcoming';
    saveBk();
    if (ui.bk.mode === 'list') listView(); else boardView();
  };

  var SLIP = '<span class="slip" title="Transfer slip uploaded"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/></svg><span class="vh">Slip uploaded</span></span>';
  function cardBtns(b) { return b.status === 'done' ? '' : stepBtn(b); } // confirming a request records its payment
  function card(b, lane) {
    var c = cust(b);
    return '<article class="kc s-' + b.status + '" data-id="' + b.id + '" data-status="' + b.status + '" data-lane="' + lane + '"' + (b.status === 'cancelled' ? '' : ' draggable="true"') + '>' +
      '<div class="kc-b" data-open="' + b.id + '" role="button" tabindex="0" aria-label="Open ' + b.id + ', ' + esc(c.name) + '">' +
      '<div class="kc-1"><b>' + b.id + '</b><span>' + CF.relDay(b.date) + ', ' + b.slot + '</span></div>' +
      '<div class="kc-n"><span>' + esc(c.name) + '</span>' + (c.business ? '<span class="tag">Business</span>' : '') + '</div>' +
      '<div class="kc-s">' + esc(svcLine(b)) + '</div>' +
      '<div class="kc-a">' + esc(CF.area(b.area).name) + ' &middot; ' + esc(b.address) + '</div>' +
      '<div class="kc-p"><b>' + money(b.price) + '</b>' + payPill(b) + (b.slip ? SLIP : '') + '</div></div>' +
      (b.status === 'cancelled' ? '' : '<div class="kc-f">' + teamSel(b) + cardBtns(b) + '</div>') + '</article>';
  }
  function boardView() {
    saveBk();
    var s = ui.bk, q = s.q.trim().toLowerCase(), inR = RANGES[s.r][1];
    var list = db.bookings.filter(function (b) { return inR(b) && (!s.area || b.area === s.area) && (!s.team || b.team === s.team) && (!q || matchQ(b, q)); });
    var by = {}; LANES.forEach(function (l) { by[l.id] = []; });
    list.forEach(function (b) { by[laneOf(b)].push(b); });
    LANES.forEach(function (l) {
      var desc = l.id === 'done' || l.id === 'cancelled';
      by[l.id].sort(function (a, b) { var k = (a.date + a.slot).localeCompare(b.date + b.slot) || a.id.localeCompare(b.id); return desc ? -k : k; });
    });
    var lanes = LANES.filter(function (l) { return l.id !== 'cancelled' || s.cx; });
    if (!lanes.some(function (l) { return l.id === s.lane; })) s.lane = 'new';
    var live = list.filter(function (b) { return b.status !== 'cancelled'; });
    var total = live.reduce(function (t, b) { return t + b.price; }, 0);

    // keep each lane's scroll and the board's sideways scroll across a redraw
    var keep = {}, bx = $('.board', view), bl = bx ? bx.scrollLeft : 0;
    $$('.lane', view).forEach(function (l) { keep[l.id] = $('.lane-b', l).scrollTop; });

    view.innerHTML = '<div class="bar">' + modeSeg('board') +
      '<div class="seg" role="group" aria-label="When">' + Object.keys(RANGES).map(function (k) { return '<button data-r="' + k + '" aria-pressed="' + (s.r === k) + '">' + RANGES[k][0] + '</button>'; }).join('') + '</div>' +
      '<select class="sel" id="fArea" aria-label="Area">' + areaOpts(s.area) + '</select>' +
      '<select class="sel" id="fTeam" aria-label="Crew">' + teamOpts(s.team) + '</select>' +
      '<input class="sel q" id="fQ" type="search" placeholder="CF number, name, phone, email" value="' + esc(s.q) + '" aria-label="Search bookings">' +
      '<label class="chk"><input type="checkbox" id="fCx"' + (s.cx ? ' checked' : '') + '> Show cancelled</label>' +
      '<span class="grow"></span><span class="muted small" id="bkSum">' + live.length + ' bookings &middot; ' + money(total) + '</span></div>' +
      '<div class="ltabs" role="group" aria-label="Lane">' + lanes.map(function (l) { return '<button data-ltab="' + l.id + '" class="l-' + l.id + '" aria-pressed="' + (s.lane === l.id) + '"><i></i>' + l.name + '<span>' + by[l.id].length + '</span></button>'; }).join('') + '</div>' +
      '<div class="board" id="board">' + lanes.map(function (l) {
        var cards = by[l.id], n = s.shown[l.id] || LANE_PAGE;
        var sum = cards.reduce(function (t, b) { return t + (l.id === 'cancelled' ? 0 : b.price); }, 0);
        return '<section class="lane l-' + l.id + (s.lane === l.id ? ' m-on' : '') + '" id="lane-' + l.id + '" data-lane="' + l.id + '" aria-label="' + l.name + ', ' + cards.length + ' bookings">' +
          '<header class="lane-h"><div class="t"><i></i><span>' + l.name + '</span></div>' +
          '<div class="sum"><span>' + (l.id === 'cancelled' ? 'Not counted' : money(sum)) + '</span><span class="n" title="Bookings in this lane">' + cards.length + '</span></div></header>' +
          '<div class="lane-b">' + (cards.length ? cards.slice(0, n).map(function (b) { return card(b, l.id); }).join('') : '<p class="lane-e">Nothing here</p>') +
          (cards.length > n ? '<button class="b b-sm lane-more" data-more="' + l.id + '">Show ' + Math.min(LANE_PAGE, cards.length - n) + ' more</button>' : '') + '</div></section>';
      }).join('') + '</div>' +
      '<p class="muted small hint">Tap a card to open it. Drag a card to another lane, or use its button for the next step.</p>';

    var nb = $('.board', view); if (nb) nb.scrollLeft = bl;
    $$('.lane', view).forEach(function (l) { if (keep[l.id]) $('.lane-b', l).scrollTop = keep[l.id]; });
    bindCommon(boardView);
    $$('[data-r]', view).forEach(function (b) { b.addEventListener('click', function () { s.r = b.dataset.r; s.shown = {}; saveBk(); boardView(); var n = $('[data-r="' + s.r + '"]', view); n && n.focus(); }); });
    $('#fCx').addEventListener('change', function () { s.cx = this.checked; if (!s.cx && s.lane === 'cancelled') s.lane = 'new'; saveBk(); boardView(); $('#fCx').focus(); });
  }
  /* a card dropped on a lane: set that status; Paid also records the full payment */
  function dropLane(id, lane) {
    load(); var b = CF.booking(id, db); if (!b) return;
    var from = laneOf(b); if (from === lane) return;
    var st = laneById(lane).st, p = CF.api.updateBooking(id, { status: st }), msg = id + ': ' + CF.statusName(st);
    act(p, msg, function () { route(); focusJob(id); });
  }

  function listView() {
    saveBk();
    var s = ui.bk;
    var F = {
      upcoming: function (b) { return b.date >= today && b.status !== 'cancelled' && b.status !== 'done'; },
      today: function (b) { return b.date === today; },
      booked: function (b) { return b.status === 'booked'; },
      done: function (b) { return b.status === 'done'; },
      cancelled: function (b) { return b.status === 'cancelled'; },
      all: function () { return true; }
    };
    if (!F[s.f]) s.f = 'upcoming';
    var labels = { upcoming: 'Upcoming', today: 'Today', booked: 'New requests', done: 'Completed', cancelled: 'Cancelled', all: 'All' };
    var q = s.q.trim().toLowerCase();
    var list = db.bookings.filter(F[s.f]).filter(function (b) {
      if (s.area && b.area !== s.area) return false;
      if (s.team && b.team !== s.team) return false;
      return !q || matchQ(b, q);
    });
    list.sort(function (a, b) { var k = (a.date + a.slot).localeCompare(b.date + b.slot); return s.f === 'upcoming' || s.f === 'today' ? k : -k; });
    var total = list.reduce(function (t, b) { return t + (b.status === 'cancelled' ? 0 : b.price); }, 0);

    view.innerHTML = '<div class="bar">' + modeSeg('list') + '<div class="seg" role="group" aria-label="Show">' + Object.keys(F).map(function (k) {
      return '<button aria-pressed="' + (s.f === k) + '" data-f="' + k + '">' + labels[k] + '<span>' + db.bookings.filter(F[k]).length + '</span></button>';
    }).join('') + '</div>' +
      '<select class="sel" id="fArea" aria-label="Area">' + areaOpts(s.area) + '</select>' +
      '<select class="sel" id="fTeam" aria-label="Crew">' + teamOpts(s.team) + '</select>' +
      '<input class="sel q" id="fQ" type="search" placeholder="CF number, name, phone, email" value="' + esc(s.q) + '" aria-label="Search bookings"><span class="grow"></span>' +
      '<span class="muted small">' + list.length + ' bookings &middot; ' + money(total) + '</span></div>' +
      '<div class="card tw"><table class="rt rt-bk"><thead><tr><th>Booking</th><th>When</th><th>Customer</th><th>Service</th><th class="hide-m">Area</th><th class="hide-m">Crew</th><th class="r">Total</th><th>Payment</th><th>Status</th></tr></thead><tbody>' +
      (list.length ? list.slice(0, s.n).map(function (b) {
        var c = cust(b), t = CF.team(b.team);
        return '<tr class="click" tabindex="0" data-open="' + b.id + '"><td><b>' + b.id + '</b><small class="src">' + ({ web: 'Website', phone: 'Phone', whatsapp: 'WhatsApp', walkin: 'Walk-in' }[b.source] || b.source) + '</small></td>' +
          '<td>' + CF.fmtDate(b.date, true) + '<small>' + b.slot + '</small></td><td><b>' + esc(c.name) + '</b><small>' + c.phone + '</small></td>' +
          '<td>' + esc(CF.service(b.service).name) + '<small>' + esc(CF.option(b.service, b.option).name) + '</small></td><td class="hide-m">' + esc(CF.area(b.area).name) + '</td>' +
          '<td class="hide-m">' + (t ? esc(t.name) : '<span class="muted">None</span>') + '</td><td class="r"><b>' + money(b.price) + '</b></td><td>' + payPill(b) + '</td><td>' + pill(b.status) + '</td></tr>';
      }).join('') : '<tr><td colspan="9" class="empty" style="text-align:center">No bookings match.</td></tr>') +
      '</tbody></table>' + (list.length > s.n ? '<div class="more"><button class="b" id="more">Show ' + Math.min(40, list.length - s.n) + ' more</button></div>' : '') + '</div>';

    $$('[data-f]', view).forEach(function (b) { b.addEventListener('click', function () { s.f = b.dataset.f; s.n = 40; saveBk(); listView(); var n = $('[data-f="' + s.f + '"]', view); n && n.focus(); }); });
    bindCommon(listView);
    var m = $('#more'); if (m) m.addEventListener('click', function () { s.n += 40; listView(); });
  }

  /* ---------- CUSTOMERS ---------- */
  function custStats(c) {
    var bs = CF.bookingsOf(c.id, db), spent = 0, owe = 0, jobs = 0, last = '', next = '';
    bs.forEach(function (b) {
      spent += CF.paid(b); 
      if (b.status === 'done') { jobs++; if (b.date > last) last = b.date; }
      if (b.date >= today && b.status !== 'cancelled' && b.status !== 'done' && (!next || b.date < next)) next = b.date;
    });
    return { bs: bs, spent: spent, owe: owe, jobs: jobs, last: last, next: next };
  }
  VIEWS.customers = function () {
    var s = ui.cu, q = s.q.trim().toLowerCase();
    var rows = db.customers.map(function (c) { return { c: c, st: custStats(c) }; }).filter(function (r) {
      if (s.area && r.c.area !== s.area) return false;
      return !q || (r.c.name + ' ' + r.c.phone + ' ' + (r.c.email || '') + ' ' + (r.c.contact || '') + ' ' + r.c.address).toLowerCase().indexOf(q) > -1;
    });
    var sorts = { last: function (a, b) { return (b.st.last || '').localeCompare(a.st.last || ''); }, spent: function (a, b) { return b.st.spent - a.st.spent; }, owe: function (a, b) { return b.st.owe - a.st.owe; }, name: function (a, b) { return a.c.name.localeCompare(b.c.name); }, newest: function (a, b) { return b.c.since.localeCompare(a.c.since); } };
    rows.sort(sorts[s.sort]);
    if (s.sort === 'owe') rows = rows.filter(function (r) { return r.st.owe > 0; });
    var repeat = db.customers.filter(function (c) { return custStats(c).jobs > 1; }).length;
    view.innerHTML = '<div class="bar"><input class="sel q" id="cQ" type="search" placeholder="Name, phone, email or address" value="' + esc(s.q) + '" style="width:250px" aria-label="Find a customer">' +
      '<select class="sel" id="cSort" aria-label="Sort"><option value="last">Last visit</option><option value="spent">Most spent</option><option value="newest">Newest</option><option value="name">Name A to Z</option></select>' +
      '<select class="sel" id="cArea" aria-label="Area">' + areaOpts(s.area) + '</select>' +
      '<span class="grow"></span><span class="muted small">' + rows.length + ' customers &middot; ' + repeat + ' came back more than once</span><button class="b" id="addCust">Add customer</button></div>' +
      '<div class="card tw"><table class="rt rt-cu"><thead><tr><th>Customer</th><th>Phone and email</th><th class="hide-m">Area</th><th class="r">Cleans</th><th class="r">Spent</th><th>Last visit</th><th class="hide-m">Next</th></tr></thead><tbody>' +
      (rows.length ? rows.slice(0, s.n).map(function (r) {
        var c = r.c, st = r.st;
        return '<tr class="click" tabindex="0" data-cust="' + c.id + '"><td><b>' + esc(c.name) + (c.business ? ' <span class="tag">Business</span>' : '') + '</b><small>' + (c.business && c.contact ? 'Ask for ' + esc(c.contact) + ' &middot; ' : '') + 'since ' + CF.fmtDate(c.since) + '</small></td>' +
          '<td class="num ce">' + c.phone + (c.email ? '<small>' + esc(c.email) + '</small>' : '') + '</td><td class="hide-m">' + esc(CF.area(c.area).name) + '</td>' +
          '<td class="r">' + st.jobs + '</td><td class="r"><b>' + money(st.spent) + '</b></td>' +
          '<td>' + (st.last ? CF.fmtDate(st.last) : '<span class="muted">Never</span>') + '</td><td class="hide-m">' + (st.next ? CF.fmtDate(st.next) : '') + '</td></tr>';
      }).join('') : '<tr><td colspan="7" class="empty" style="text-align:center">No customers match.</td></tr>') +
      '</tbody></table>' + (rows.length > s.n ? '<div class="more"><button class="b" id="cMore">Show more</button></div>' : '') + '</div>';
    $('#cSort').value = s.sort;
    $('#cSort').addEventListener('change', function () { s.sort = this.value; VIEWS.customers(); });
    $('#cArea').addEventListener('change', function () { s.area = this.value; VIEWS.customers(); });
    var cq = $('#cQ'); cq.addEventListener('input', function () { s.q = this.value; clearTimeout(cq._t); cq._t = setTimeout(function () { VIEWS.customers(); var n = $('#cQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
    var cm = $('#cMore'); if (cm) cm.addEventListener('click', function () { s.n += 50; VIEWS.customers(); });
    $('#addCust').addEventListener('click', function () { editCustomer(null); });
  };

  VIEWS.customer = function (id) {
    var c = CF.customer(id, db);
    if (!c) { view.innerHTML = '<p class="empty">Customer not found. <a href="#customers">Back to customers</a></p>'; return; }
    $('#title').textContent = c.name;
    var st = custStats(c), bs = st.bs.slice().sort(function (a, b) { return (b.date + b.slot).localeCompare(a.date + a.slot); });
    var valueDone = bs.filter(function (b) { return b.status === 'done'; }).reduce(function (t, b) { return t + b.price; }, 0);
    var fav = {}; bs.forEach(function (b) { if (b.status !== 'cancelled') fav[b.service] = (fav[b.service] || 0) + 1; });
    var favS = Object.keys(fav).sort(function (a, b) { return fav[b] - fav[a]; })[0];
    view.innerHTML = '<button class="back" data-go="customers">&larr; All customers</button><div class="prof">' +
      '<div class="card who"><div class="avatar">' + esc(initials(c.name)) + '</div><h2>' + esc(c.name) + '</h2><p class="muted">' + (c.business ? 'Business customer' : 'Home customer') + ' since ' + CF.fmtDate(c.since) + '</p>' +
      '<dl class="kv">' + (c.business ? '<dt>Contact</dt><dd>' + (c.contact ? esc(c.contact) : '<span class="muted">Not set</span>') + '</dd>' : '') +
      '<dt>Phone</dt><dd class="num">+960 ' + c.phone + '</dd><dt>Email</dt><dd>' + (c.email ? '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a>' : '<span class="muted">Not set</span>') + '</dd>' +
      '<dt>Area</dt><dd>' + esc(CF.area(c.area).name) + '</dd><dt>Address</dt><dd>' + esc(c.address) + '</dd>' + (favS ? '<dt>Usually books</dt><dd>' + esc(CF.service(favS).name) + '</dd>' : '') + '</dl>' +
      '<div class="acts"><a class="b" href="tel:+960' + c.phone + '">Call</a><a class="b" href="https://wa.me/960' + c.phone + '" target="_blank" rel="noopener">WhatsApp</a><button class="b" id="editC">Edit</button><button class="b b-pri" id="bookC">New booking</button></div>' +
      '<label class="f" style="margin-top:18px"><span>Notes</span><textarea id="cNotes" placeholder="Keys, pets, preferences">' + esc(c.notes || '') + '</textarea></label></div>' +
      '<div><div class="g g4"><div class="card kpi"><span>Paid in total</span><b>' + money(st.spent) + '</b></div><div class="card kpi"><span>Cleans done</span><b>' + st.jobs + '</b></div>' +
      '<div class="card kpi"><span>Average clean</span><b>' + money(st.jobs ? valueDone / st.jobs : 0) + '</b></div><div class="card kpi"><span>Upcoming</span><b>' + (st.next ? CF.fmtDate(st.next) : 'None') + '</b></div></div>' +
      '<div class="card mt"><div class="card-h"><h2>History</h2><span class="muted small">' + bs.length + ' bookings</span></div><div class="card-b"><ul class="hist">' +
      (bs.length ? bs.map(function (b) {
        return '<li data-open="' + b.id + '" tabindex="0"><span class="dot ' + b.status + '"></span><span><b>' + esc(svcLine(b)) + '</b><small>' + CF.fmtDate(b.date, true) + ', ' + b.slot + ' &middot; ' + b.id + (CF.team(b.team, db) ? ' &middot; ' + esc(CF.team(b.team, db).name) : '') + '</small>' + (b.notes ? '<small>' + esc(b.notes) + '</small>' : '') + '</span>' +
          '<span class="r"><b>' + money(b.price) + '</b><br>' + (b.status === 'done' ? payPill(b) : pill(b.status)) + '</span></li>';
      }).join('') : '<li class="empty">No bookings yet.</li>') + '</ul></div></div></div></div>';
    $('#cNotes').addEventListener('change', function () { var v = this.value; act(CF.api.saveCustomer({ id: c.id, name: c.name, phone: c.phone, notes: v }), 'Notes saved', function () { }); });
    $('#editC').addEventListener('click', function () { editCustomer(c); });
    $('#bookC').addEventListener('click', function () { newBooking(c); });
    $$('.hist li[data-open]').forEach(function (li) { li.addEventListener('keydown', function (e) { if (e.key === 'Enter') li.click(); }); });
  };

  /* ---------- periods: day, month, quarter, year (shared by Sales and Expenses) ---------- */
  var PER = { day: 'Daily', month: 'Monthly', quarter: 'Quarterly', year: 'Annually' };
  ui.per = { k: 'month', at: today };
  function eom(y, m) { return y + '-' + CF.pad(m) + '-' + CF.pad(new Date(y, m, 0).getDate()); }
  function period() {
    var k = ui.per.k, at = ui.per.at, y = +at.slice(0, 4), m = +at.slice(5, 7), q0 = Math.floor((m - 1) / 3) * 3 + 1;
    var r = k === 'day' ? { from: at, to: at, label: CF.relDay(at) + (CF.relDay(at) === CF.fmtDate(at, true) ? '' : ', ' + CF.fmtDate(at)), file: at }
      : k === 'month' ? { from: at.slice(0, 7) + '-01', to: eom(y, m), label: monthName(at.slice(0, 7)), file: at.slice(0, 7) }
      : k === 'quarter' ? { from: y + '-' + CF.pad(q0) + '-01', to: eom(y, q0 + 2), label: 'Q' + ((q0 + 2) / 3) + ' ' + y, file: y + '-Q' + ((q0 + 2) / 3) }
      : { from: y + '-01-01', to: y + '-12-31', label: String(y), file: String(y) };
    r.has = function (d) { return d >= r.from && d <= r.to; };
    r.buckets = [];
    var i, d;
    if (k === 'day') for (i = 6; i >= 0; i--) { d = CF.addDays(at, -i); r.buckets.push({ l: CF.fmtDate(d), k: d }); }
    else if (k === 'month') for (d = r.from; d <= r.to; d = CF.addDays(d, 1)) r.buckets.push({ l: String(+d.slice(8)), k: d });
    else for (i = k === 'year' ? 1 : q0; i <= (k === 'year' ? 12 : q0 + 2); i++) { var ym = y + '-' + CF.pad(i); r.buckets.push({ l: monthName(ym).slice(0, 3), k: ym }); }
    return r;
  }
  function shiftPer(n) {
    var k = ui.per.k;
    if (k === 'day') { ui.per.at = CF.addDays(ui.per.at, n); return; }
    ui.per.at = shiftMonth(ui.per.at.slice(0, 7), n * (k === 'month' ? 1 : k === 'quarter' ? 3 : 12)) + '-01';
  }
  function perBar(r, extra) {
    return '<div class="bar"><div class="seg" id="perSeg" role="group" aria-label="Period">' + Object.keys(PER).map(function (k) { return '<button data-per="' + k + '" aria-pressed="' + (ui.per.k === k) + '">' + PER[k] + '</button>'; }).join('') + '</div>' +
      '<button class="b" id="pPrev" aria-label="Earlier">&larr;</button><h2 id="perLabel">' + esc(r.label) + '</h2><button class="b" id="pNext" aria-label="Later"' + (r.to >= today ? ' disabled' : '') + '>&rarr;</button>' +
      '<input class="sel" type="date" id="pAt" value="' + ui.per.at + '" max="' + today + '" aria-label="Go to date"><span class="grow"></span>' + extra + '</div>';
  }
  function bindPer(redraw) {
    $('#perSeg').addEventListener('click', function (e) { var b = e.target.closest('[data-per]'); if (!b) return; if (period().has(today)) ui.per.at = today; ui.per.k = b.dataset.per; ui.payN = 0; redraw(); $('[data-per="' + ui.per.k + '"]').focus(); });
    $('#pPrev').addEventListener('click', function () { shiftPer(-1); ui.payN = 0; redraw(); $('#pPrev').focus(); });
    $('#pNext').addEventListener('click', function () { shiftPer(1); if (ui.per.at > today) ui.per.at = today; ui.payN = 0; redraw(); });
    $('#pAt').addEventListener('change', function () { if (this.value) { ui.per.at = this.value > today ? today : this.value; redraw(); } });
  }
  function series(r, rows) { // rows: [{date, amt}]
    return r.buckets.map(function (b) { return { l: b.l, d: b.k, v: rows.reduce(function (t, x) { return t + (x.date.slice(0, b.k.length) === b.k ? x.amt : 0); }, 0) }; });
  }
  function tipOf(x) { return (x.d.length === 10 ? CF.fmtDate(x.d, true) : monthName(x.d)) + '<br><b>' + money(x.v) + '</b>'; }
  function csvOut(name, lines) {
    var csv = lines.map(function (r) { return r.map(function (v) { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v) && isNaN(+v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('CSV downloaded');
  }
  function report(o) { CF.pdf.report(o).then(function () { toast(o.file + ' downloaded'); }, function (x) { toast(CF.problem(x)); }); }
  /* money in: booking payments, plus paid invoices that are not for a booking */
  function income() {
    return payments().map(function (x) { return { date: x.p.date, amt: x.p.amt, method: x.p.method, ref: x.b.id, open: 'data-open="' + x.b.id + '"', name: cust(x.b).name, what: CF.service(x.b.service).name, area: CF.area(x.b.area).name }; })
      .concat((db.docs || []).filter(function (d) { return d.kind === 'invoice' && !d.bookingId && d.status === 'paid'; }).map(function (d) { return { date: d.paidOn, amt: CF.docTotal(d), method: d.method || 'cash', ref: d.id, open: 'data-doc="' + d.id + '"', name: d.name, what: d.items[0].d, area: '' }; }));
  }

  /* ---------- SALES ---------- */
  VIEWS.sales = function () {
    var r = period(), all = income(), pays = all.filter(function (x) { return r.has(x.date); }), coll = pays.reduce(function (t, x) { return t + x.amt; }, 0);
    var exp = db.expenses.filter(function (x) { return r.has(x.date); }), spent = exp.reduce(function (t, x) { return t + x.amt; }, 0);
    var jobs = db.bookings.filter(function (b) { return r.has(b.date) && b.status === 'done'; });
    var bySvc = {}, cnt = {}, byArea = {}, byM = { cash: 0, transfer: 0 };
    jobs.forEach(function (b) { bySvc[b.service] = (bySvc[b.service] || 0) + b.price; cnt[b.service] = (cnt[b.service] || 0) + 1; byArea[b.area] = (byArea[b.area] || 0) + b.price; });
    pays.forEach(function (x) { byM[x.method] += x.amt; });
    var n = ui.payN || 15;
    view.innerHTML = perBar(r, '<button class="b" id="pdfR">PDF report</button><button class="b" id="csv">Export CSV</button><button class="b" id="prt">Print</button>') +
      '<div class="g g4"><div class="card kpi"><span>Sales received</span><b id="kIn">' + money(coll) + '</b><small>' + pays.length + ' payments</small></div>' +
      '<button class="card kpi act" data-go="expenses"><span>Expenses</span><b id="kOut">' + money(spent) + '</b><small>' + exp.length + ' entries</small></button>' +
      '<div class="card kpi"><span>Profit</span><b id="kNet" style="color:var(--' + (coll - spent < 0 ? 'bad' : 'good') + ')">' + money(coll - spent) + '</b><small>sales less expenses</small></div>' +
      '<div class="card kpi"><span>Cleans done</span><b>' + jobs.length + '</b><small>average ' + money(jobs.length ? jobs.reduce(function (t, b) { return t + b.price; }, 0) / jobs.length : 0) + '</small></div></div>' +
      '<div class="g g2 mt"><div class="card"><div class="card-h"><h2>Sales received</h2><span class="muted small">' + (ui.per.k === 'day' ? 'Last 7 days' : esc(r.label)) + '</span></div><div class="card-b"><div id="chIn"></div></div></div>' +
      '<div class="card"><div class="card-h"><h2>Expenses</h2><span class="muted small">' + (ui.per.k === 'day' ? 'Last 7 days' : esc(r.label)) + '</span></div><div class="card-b"><div id="chOut"></div></div></div></div>' +
      '<div class="g g2 mt"><div class="card"><div class="card-h"><h2>By service</h2><span class="muted small">Cleans done</span></div><div class="card-b">' +
      (jobs.length ? hbars(Object.keys(bySvc).sort(function (a, b) { return bySvc[b] - bySvc[a]; }).map(function (k) { return { l: CF.service(k).name, v: bySvc[k], s: cnt[k] + ' cleans' }; })) : '<p class="empty">No cleans in this period.</p>') + '</div></div>' +
      '<div class="card"><div class="card-h"><h2>By area</h2><span class="muted small">Cleans done</span></div><div class="card-b">' +
      (jobs.length ? hbars(D.areas.map(function (a) { return { l: a.name, v: byArea[a.id] || 0 }; }).sort(function (a, b) { return b.v - a.v; })) : '<p class="empty">No cleans in this period.</p>') +
      '<h2 style="font-size:16px;margin:22px 0 12px">How customers paid</h2>' + hbars([{ l: 'Bank transfer', v: byM.transfer }, { l: 'Cash', v: byM.cash }]) + '</div></div></div>' +
      '<div class="card mt tw"><div class="card-h"><h2>Payments</h2></div><div class="card-b" style="padding:8px 0 0"><table class="rt rt-pay"><thead><tr><th>Date</th><th>Booking</th><th>Customer</th><th class="hide-m">For</th><th>Method</th><th class="r">Amount</th></tr></thead><tbody>' +
      (pays.length ? pays.sort(function (a, b) { return b.date.localeCompare(a.date); }).slice(0, n).map(function (x) { return '<tr class="click" tabindex="0" ' + x.open + '><td>' + CF.fmtDate(x.date) + '</td><td>' + x.ref + '</td><td><b>' + esc(x.name) + '</b></td><td class="hide-m">' + esc(x.what) + '</td><td>' + (x.method === 'cash' ? 'Cash' : 'Transfer') + '</td><td class="r"><b>' + money(x.amt) + '</b></td></tr>'; }).join('') : '<tr><td colspan="6" class="empty" style="text-align:center">No payments in this period.</td></tr>') +
      '</tbody></table>' + (pays.length > n ? '<div class="more"><button class="b" id="payMore">Show all ' + pays.length + '</button></div>' : '') + '</div></div>';
    barChart($('#chIn'), series(r, all), tipOf); barChart($('#chOut'), series(r, db.expenses), tipOf);
    bindPer(VIEWS.sales);
    $('#prt').addEventListener('click', function () { window.print(); });
    $('#pdfR').addEventListener('click', function () {
      report({ title: 'Sales report', sub: r.label, file: 'Clean-Force-sales-' + r.file + '.pdf', kpis: [['Sales received', money(coll)], ['Expenses', money(spent)], ['Profit', money(coll - spent)], ['Cleans done', String(jobs.length)]], head: ['Date', 'Reference', 'Name', 'For', 'Method', 'Amount'], w: [22, 24, 44, 42, 18, 24], right: [5],
        rows: pays.map(function (x) { return [CF.fmtDate(x.date), x.ref, x.name, x.what, x.method === 'cash' ? 'Cash' : 'Transfer', money(x.amt)]; }).concat(exp.map(function (x) { return [CF.fmtDate(x.date), 'Expense', x.vendor, x.category, x.method === 'cash' ? 'Cash' : 'Transfer', '-' + money(x.amt)]; })) });
    });
    var pm = $('#payMore'); if (pm) pm.addEventListener('click', function () { ui.payN = 9999; VIEWS.sales(); });
    $('#csv').addEventListener('click', function () {
      csvOut('clean-force-sales-' + r.file + '.csv', [['Type', 'Date', 'Reference', 'Name', 'For', 'Method', 'Amount MVR']].concat(pays.map(function (x) { return ['Sale', x.date, x.ref, x.name, x.what, x.method, x.amt]; }), exp.map(function (x) { return ['Expense', x.date, '', x.vendor, x.category, x.method, -x.amt]; })));
    });
  };

  /* ---------- EXPENSES ---------- */
  var CATS = ['Supplies', 'Transport', 'Salaries', 'Equipment', 'Rent', 'Utilities', 'Marketing', 'Other'];
  VIEWS.expenses = function () {
    var r = period(), cat = ui.cat || '', inP = db.expenses.filter(function (x) { return r.has(x.date); }), by = {};
    inP.forEach(function (x) { by[x.category] = (by[x.category] || 0) + x.amt; });
    var list = inP.filter(function (x) { return !cat || x.category === cat; }).sort(function (a, b) { return b.date.localeCompare(a.date) || (+b.id - +a.id); }), total = list.reduce(function (t, x) { return t + x.amt; }, 0);
    view.innerHTML = perBar(r, '<select class="sel" id="xCat" aria-label="Category"><option value="">All categories</option>' + CATS.map(function (c) { return '<option' + (c === cat ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select><button class="b" id="pdfR">PDF report</button><button class="b" id="csv">Export CSV</button><button class="b b-pri" id="addX">Add expense</button>') +
      '<div class="g g2"><div class="card"><div class="card-h"><h2>Expenses</h2><b id="xTotal">' + money(total) + '</b></div><div class="card-b"><div id="chX"></div></div></div>' +
      '<div class="card"><div class="card-h"><h2>By category</h2><span class="muted small">' + esc(r.label) + '</span></div><div class="card-b">' + (inP.length ? hbars(Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).map(function (k) { return { l: k, v: by[k] }; })) : '<p class="empty">No expenses in this period.</p>') + '</div></div></div>' +
      '<div class="card mt tw"><table class="rt rt-x"><thead><tr><th>Date</th><th>Category</th><th>Paid to</th><th class="hide-m">Note</th><th>Method</th><th class="r">Amount</th></tr></thead><tbody>' +
      (list.length ? list.map(function (x) { return '<tr class="click" tabindex="0" data-exp="' + x.id + '"><td>' + CF.fmtDate(x.date) + '</td><td><b>' + esc(x.category) + '</b></td><td>' + esc(x.vendor) + '</td><td class="hide-m">' + esc(x.note) + '</td><td>' + (x.method === 'cash' ? 'Cash' : 'Transfer') + '</td><td class="r"><b>' + money(x.amt) + '</b></td></tr>'; }).join('') : '<tr><td colspan="6" class="empty" style="text-align:center">No expenses. Add the first one.</td></tr>') + '</tbody></table></div>';
    barChart($('#chX'), series(r, db.expenses.filter(function (x) { return !cat || x.category === cat; })), tipOf);
    bindPer(VIEWS.expenses);
    $('#xCat').addEventListener('change', function () { ui.cat = this.value; VIEWS.expenses(); });
    $('#pdfR').addEventListener('click', function () { report({ title: 'Expenses' + (cat ? ', ' + cat : ''), sub: r.label, file: 'Clean-Force-expenses-' + r.file + '.pdf', kpis: [['Total', money(total)], ['Entries', String(list.length)]], head: ['Date', 'Category', 'Paid to', 'Note', 'Method', 'Amount'], w: [22, 28, 44, 38, 18, 24], right: [5], rows: list.map(function (x) { return [CF.fmtDate(x.date), x.category, x.vendor, x.note, x.method === 'cash' ? 'Cash' : 'Transfer', money(x.amt)]; }) }); });
    $('#addX').addEventListener('click', function () { editExpense(null); });
    $('#csv').addEventListener('click', function () { csvOut('clean-force-expenses-' + r.file + '.csv', [['Date', 'Category', 'Paid to', 'Note', 'Method', 'Amount MVR']].concat(list.map(function (x) { return [x.date, x.category, x.vendor, x.note, x.method, x.amt]; }))); });
  };
  function editExpense(x) {
    openDrawer('<div class="dr-h"><div><h2 id="drTitle">' + (x ? 'Edit expense' : 'Add expense') + '</h2></div><button class="x" aria-label="Close">&times;</button></div><form class="dr-b" id="xf" novalidate><div class="row2">' +
      '<label class="f"><span>Amount (MVR)</span><input type="number" name="amt" min="1" step="1" value="' + (x ? x.amt : '') + '" required></label><label class="f"><span>Date</span><input type="date" name="date" max="' + today + '" value="' + (x ? x.date : today) + '" required></label>' +
      '<label class="f"><span>Category</span><select name="category">' + CATS.map(function (c) { return '<option' + (x && x.category === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label><label class="f"><span>Method</span><select name="method"><option value="cash">Cash</option><option value="transfer"' + (x && x.method === 'transfer' ? ' selected' : '') + '>Bank transfer</option></select></label>' +
      '<label class="f full"><span>Paid to</span><input name="vendor" value="' + (x ? esc(x.vendor) : '') + '" placeholder="Shop, person or company"></label><label class="f full"><span>Note</span><textarea name="note">' + (x ? esc(x.note) : '') + '</textarea></label></div><p class="err" id="xErr" hidden>Add an amount and a date.</p></form>' +
      '<div class="dr-f">' + (x ? '<button class="b b-danger" id="xDel" style="margin-right:auto">Delete</button>' : '') + '<button class="b" id="cls">Close</button><button class="b b-pri" id="sv">Save expense</button></div>');
    var f = $('#xf'); $('#cls').addEventListener('click', closeDrawer);
    f.addEventListener('submit', function (e) { e.preventDefault(); $('#sv').click(); });
    $('#sv').addEventListener('click', function () {
      if (!(+f.amt.value > 0) || !f.date.value) { $('#xErr').hidden = false; return; }
      this.disabled = true;
      act(CF.api.saveExpense({ id: x ? x.id : '', amt: f.amt.value, date: f.date.value, category: f.category.value, method: f.method.value, vendor: f.vendor.value.trim(), note: f.note.value.trim() }), 'Expense saved', function () { closeDrawer(); route(); });
    });
    var del = $('#xDel'); if (del) del.addEventListener('click', function () { if (confirm('Delete this expense?')) act(CF.api.deleteExpense(x.id), 'Expense deleted', function () { closeDrawer(); route(); }); });
  }

  /* ---------- QUOTES AND INVOICES ---------- */
  function docById(id) { return (db.docs || []).filter(function (d) { return d.id === id; })[0]; }
  function docView(d) { return CF.docView(d, db); }
  function docPill(v) { var late = (v.status === 'unpaid' || v.status === 'sent') && v.due < today; return '<span class="pill ' + ({ paid: 'paid', accepted: 'paid', unpaid: 'unpaid', declined: 'cancelled', void: 'cancelled', sent: 'confirmed', draft: 'booked' }[v.status]) + '">' + (late ? (v.kind === 'quote' ? 'Expired' : 'Overdue') : v.status.charAt(0).toUpperCase() + v.status.slice(1)) + '</span>'; }
  function docList(kind) {
    var isQ = kind === 'quote', f = ui['df' + kind] || '', q = (ui['dq' + kind] || '').toLowerCase();
    var all = db.docs.filter(function (d) { return d.kind === kind; }).map(docView), sts = isQ ? ['draft', 'sent', 'accepted', 'declined'] : ['unpaid', 'paid', 'void'];
    var list = all.filter(function (v) { return (!f || v.status === f) && (!q || (v.id + ' ' + v.name + ' ' + v.email + ' ' + v.phone + ' ' + v.bookingId).toLowerCase().indexOf(q) > -1); }).sort(function (a, b) { return b.date.localeCompare(a.date) || (+b.id.replace(/\D/g, '') - +a.id.replace(/\D/g, '')); });
    var owe = list.reduce(function (t, v) { return t + (isQ ? v.total : v.due2); }, 0);
    view.innerHTML = '<div class="bar"><div class="seg" role="group" aria-label="Status"><button data-df="" aria-pressed="' + !f + '">All</button>' + sts.map(function (s) { return '<button data-df="' + s + '" aria-pressed="' + (f === s) + '">' + s.charAt(0).toUpperCase() + s.slice(1) + '</button>'; }).join('') + '</div><input class="sel" id="dQ" placeholder="Number, name or phone" value="' + esc(ui['dq' + kind] || '') + '" aria-label="Find"><span class="grow"></span><span class="muted small">' + list.length + ' &middot; ' + money(owe) + (isQ ? '' : ' due') + '</span><button class="b b-pri" id="newDoc">' + (isQ ? 'New quote' : 'New invoice') + '</button></div>' +
      '<div class="card tw"><table class="rt rt-doc"><thead><tr><th>' + (isQ ? 'Quote' : 'Invoice') + '</th><th>Date</th><th>Customer</th><th class="hide-m">' + (isQ ? 'Valid until' : 'Due') + '</th><th>Status</th><th class="r">Total</th></tr></thead><tbody>' +
      (list.length ? list.map(function (v) { return '<tr class="click" tabindex="0" data-doc="' + v.id + '"><td><b>' + v.id + '</b>' + (v.bookingId ? '<small>' + v.bookingId + '</small>' : '') + '</td><td>' + CF.fmtDate(v.date) + '</td><td><b>' + esc(v.name) + '</b></td><td class="hide-m">' + CF.fmtDate(v.due) + '</td><td>' + docPill(v) + '</td><td class="r"><b>' + money(v.total) + '</b></td></tr>'; }).join('') : '<tr><td colspan="6" class="empty" style="text-align:center">' + (isQ ? 'No quotes yet.' : 'No invoices yet.') + '</td></tr>') + '</tbody></table></div>';
    $$('[data-df]', view).forEach(function (b) { b.addEventListener('click', function () { ui['df' + kind] = b.dataset.df; docList(kind); }); });
    var dq = $('#dQ'); dq.addEventListener('input', function () { ui['dq' + kind] = this.value; clearTimeout(dq._t); dq._t = setTimeout(function () { docList(kind); var n = $('#dQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); });
    $('#newDoc').addEventListener('click', function () { editDoc({ kind: kind }); });
  }
  VIEWS.quotes = function () { docList('quote'); };
  VIEWS.invoices = function () { docList('invoice'); };

  function paper(v) {
    var isQ = v.kind === 'quote';
    return '<div class="paper"><div class="pp-h"><img src="../assets/brand/logo-light-full.svg" alt="Clean Force"><div><h1>' + (isQ ? 'Quotation' : 'Invoice') + '</h1><b>' + v.id + '</b></div></div>' +
      '<div class="pp-2"><div><small>' + (isQ ? 'For' : 'Bill to') + '</small><b>' + esc(v.name) + '</b>' + (v.address ? '<br>' + esc(v.address) : '') + (v.phone ? '<br>+960 ' + esc(v.phone) : '') + (v.email ? '<br>' + esc(v.email) : '') + '</div>' +
      '<div><small>From</small><b>' + esc(D.bank.holder) + '</b><br>Malé, Maldives<br>+960 ' + D.phone + '</div><div><small>Date</small><b>' + CF.fmtDate(v.date) + '</b><br><small>' + (isQ ? 'Valid until' : 'Due') + '</small><b>' + CF.fmtDate(v.due) + '</b></div></div>' +
      '<table><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>' + v.items.map(function (i) { return '<tr><td>' + esc(i.d) + '</td><td class="r">' + i.q + '</td><td class="r">' + money(i.p) + '</td><td class="r">' + money(i.q * i.p) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<dl class="pp-t">' + (v.discount ? '<dt>Discount</dt><dd>&minus; ' + money(v.discount) + '</dd>' : '') + '<dt class="big">Total</dt><dd class="big">' + money(v.total) + '</dd>' + (!isQ && v.paid ? '<dt>Paid</dt><dd>&minus; ' + money(v.paid) + '</dd><dt class="big">Balance</dt><dd class="big">' + money(v.due2) + '</dd>' : '') + '</dl>' +
      (v.status === 'void' ? '<p class="pp-n"><b>VOID</b></p>' : '') + (v.notes ? '<p class="pp-n">' + esc(v.notes) + '</p>' : '') +
      (CF.hasBank() ? '<p class="pp-n"><small>Bank transfer</small>' + esc(D.bank.name) + ', ' + esc(D.bank.holder) + '<br><b>' + esc(D.bank.account) + '</b><br>Put ' + v.id + ' in the remarks.</p>' : '') + '</div>';
  }
  function openDoc(id) {
    load(); var d = docById(id); if (!d) return;
    var v = docView(d), isQ = v.kind === 'quote', ph = CF.normPhone(v.phone);
    var msg = 'Clean Force ' + (isQ ? 'quotation ' : 'invoice ') + v.id + '\n' + v.items.map(function (i) { return i.q + ' x ' + i.d + ': ' + money(i.q * i.p); }).join('\n') + (v.discount ? '\nDiscount: ' + money(v.discount) : '') + '\nTotal: ' + money(v.total) + (isQ ? '\nValid until ' : '\nBalance: ' + money(v.due2) + '\nDue ') + CF.fmtDate(v.due) + (CF.hasBank() ? '\n' + D.bank.name + ' ' + D.bank.account + ', ' + D.bank.holder : '');
    openDrawer('<div class="dr-h"><div><h2 id="drTitle">' + v.id + '</h2><p>' + docPill(v) + '</p></div><button class="x" aria-label="Close">&times;</button></div><div class="dr-b"><div class="doc-acts"><button class="b b-pri" id="dDl">Download PDF</button>' + (CF.pdf.canShare() ? '<button class="b" id="dShare">Share PDF</button>' : '') + '<button class="b" id="dPdf">Print</button>' +
      (CF.validPhone(ph) ? '<a class="b" target="_blank" rel="noopener" href="https://wa.me/960' + ph + '?text=' + encodeURIComponent(msg) + '">WhatsApp</a>' : '') + (v.email ? '<a class="b" href="mailto:' + encodeURIComponent(v.email) + '?subject=' + encodeURIComponent('Clean Force ' + (isQ ? 'quotation ' : 'invoice ') + v.id) + '&body=' + encodeURIComponent(msg) + '">Email</a>' : '') +
      (v.status !== 'void' ? '<button class="b" id="dEdit">Edit</button>' : '') + '</div>' + paper(v) + '</div><div class="dr-f doc-f">' +
      (isQ ? ['sent', 'accepted', 'declined'].filter(function (s) { return s !== v.status; }).map(function (s) { return '<button class="b" data-dst="' + s + '">Mark ' + s + '</button>'; }).join('') + '<button class="b" id="dBook">Make booking</button><button class="b b-pri" id="dInv">Make invoice</button>'
        : v.status === 'void' ? '' : '<button class="b b-danger" id="dVoid" style="margin-right:auto">Void</button>' + (v.bookingId ? '<button class="b" id="dOpenB">Open ' + v.bookingId + '</button>' : '') + (v.due2 ? '<select class="sel" id="dM" aria-label="Paid by"><option value="cash">Cash</option><option value="transfer">Bank transfer</option></select><button class="b b-good" id="dPaid">Mark paid</button>' : '')) + '</div>');
    var save = function (patch, m) { var x = {}; for (var k in d) x[k] = d[k]; for (k in patch) x[k] = patch[k]; return act(CF.api.saveDoc(x), m, function () { route(); openDoc(id); }); };
    $('#dPdf').addEventListener('click', function () { var pr = $('#printArea'); pr.innerHTML = paper(v); document.body.classList.add('printing'); var t = document.title; document.title = v.id + ' Clean Force'; window.print(); document.title = t; document.body.classList.remove('printing'); });
    var on = function (sel, fn) { var el = $(sel); if (el) el.addEventListener('click', fn); };
    on('#dEdit', function () { editDoc(d); });
    on('#dDl', function () {
      if (!CF.pdf.ok(v)) { toast('This one has letters the PDF cannot hold. Use Print and save as PDF.'); $('#dPdf').click(); return; }
      var btn = this; btn.disabled = true;
      CF.pdf.download(v).then(function () { btn.disabled = false; toast(CF.pdf.name(v) + ' downloaded'); }, function (x) { btn.disabled = false; toast(CF.problem(x)); });
    });
    on('#dShare', function () { CF.pdf.file(v).then(function (file) { return navigator.share({ files: [file], title: v.id, text: 'Clean Force ' + v.id }); }).catch(function (x) { if (!x || x.name !== 'AbortError') toast('Could not share. Download it instead.'); }); });
    $$('[data-dst]', drawer).forEach(function (b) { b.addEventListener('click', function () { save({ status: b.dataset.dst }, id + ' ' + b.dataset.dst); }); });
    on('#dBook', function () { var c = d.customerId && CF.customer(d.customerId, db); newBooking(c || { name: d.name, phone: d.phone, email: d.email, address: d.address, area: 'hulhumale', business: false, contact: '' }); });
    on('#dInv', function () { editDoc({ kind: 'invoice', customerId: d.customerId, name: d.name, email: d.email, phone: d.phone, address: d.address, items: d.items, discount: d.discount, notes: d.notes }); });
    on('#dVoid', function () { if (confirm('Void ' + id + '?')) save({ status: 'void' }, id + ' voided'); });
    on('#dOpenB', function () { openBooking(d.bookingId); });
    on('#dPaid', function () {
      var m = $('#dM').value; this.disabled = true;
      if (d.bookingId) act(CF.api.addPayment(d.bookingId, { amt: CF.due(CF.booking(d.bookingId, db)), method: m }), id + ' paid', function () { route(); openDoc(id); });
      else save({ status: 'paid', paidOn: today, method: m }, id + ' paid');
    });
  }
  function editDoc(d) {
    var isQ = d.kind === 'quote', linked = !!d.bookingId, items = (d.items && d.items.length ? d.items : [{ d: '', q: 1, p: '' }]).map(function (i) { return { d: i.d, q: i.q, p: i.p }; });
    var svc = []; D.services.forEach(function (s) { s.options.forEach(function (o) { svc.push({ d: s.name + ', ' + o.name, p: CF.price(s.id, o.id, db) }); }); }); D.addons.forEach(function (a) { svc.push({ d: a.name, p: a.price }); });
    openDrawer('<div class="dr-h"><div><h2 id="drTitle">' + (d.id ? 'Edit ' + d.id : isQ ? 'New quote' : 'New invoice') + '</h2>' + (linked ? '<p>The lines come from booking ' + d.bookingId + '.</p>' : '') + '</div><button class="x" aria-label="Close">&times;</button></div><form class="dr-b" id="df" novalidate><datalist id="dlC">' + db.customers.map(function (c) { return '<option value="' + esc(c.name) + '">' + c.phone + '</option>'; }).join('') + '</datalist><datalist id="dlS">' + svc.map(function (s) { return '<option value="' + esc(s.d) + '">' + money(s.p) + '</option>'; }).join('') + '</datalist>' +
      '<div><p class="sec-t">Customer</p><div class="row2"><label class="f full"><span>Name</span><input name="name" list="dlC" autocomplete="off" value="' + esc(d.name || '') + '" required></label><label class="f"><span>Phone</span><input name="phone" inputmode="tel" value="' + esc(d.phone || '') + '"></label><label class="f"><span>Email</span><input name="email" type="email" value="' + esc(d.email || '') + '"></label><label class="f full"><span>Address</span><input name="address" value="' + esc(d.address || '') + '"></label></div></div>' +
      (linked ? '' : '<div><p class="sec-t">Lines</p><div id="dLines"></div><button class="b b-sm" type="button" id="dAdd">Add line</button></div>') +
      '<div class="row2">' + (linked ? '' : '<label class="f"><span>Discount (MVR)</span><input type="number" name="discount" min="0" step="1" value="' + (d.discount || 0) + '"></label><div class="f"><span>Total</span><b class="num" id="dTot" style="font-size:22px"></b></div>') + '<label class="f"><span>Date</span><input type="date" name="date" value="' + (d.date || today) + '"></label><label class="f"><span>' + (isQ ? 'Valid until' : 'Due') + '</span><input type="date" name="due" value="' + (d.due || CF.addDays(today, 14)) + '"></label><label class="f full"><span>Notes</span><textarea name="notes">' + esc(d.notes || '') + '</textarea></label></div><p class="err" id="dfErr" hidden>Add a name, and a description and price for every line.</p></form><div class="dr-f"><button class="b" id="cls">Close</button><button class="b b-pri" id="sv">' + (d.id ? 'Save' : isQ ? 'Create quote' : 'Create invoice') + '</button></div>');
    var f = $('#df'), cid = d.customerId || ''; $('#cls').addEventListener('click', closeDrawer);
    function read() { $$('.dl', f).forEach(function (r, i) { items[i] = { d: r.querySelector('[data-k=d]').value.trim(), q: Math.round(+r.querySelector('[data-k=q]').value || 0), p: r.querySelector('[data-k=p]').value === '' ? '' : Math.round(+r.querySelector('[data-k=p]').value) }; }); }
    function tot() { if (linked) return; read(); $('#dTot').textContent = money(CF.docTotal({ items: items, discount: Math.max(0, +f.discount.value || 0) })); }
    function lines() {
      if (linked) return;
      $('#dLines').innerHTML = items.map(function (i, n) { return '<div class="dl"><input data-k="d" list="dlS" autocomplete="off" placeholder="Service or item" aria-label="Description" value="' + esc(i.d) + '"><input data-k="q" type="number" min="1" aria-label="Quantity" value="' + i.q + '"><input data-k="p" type="number" min="0" placeholder="MVR" aria-label="Price" value="' + i.p + '"><button type="button" class="b b-sm" data-rm="' + n + '" aria-label="Remove line">&times;</button></div>'; }).join(''); tot();
    }
    lines();
    f.addEventListener('submit', function (e) { e.preventDefault(); });
    f.addEventListener('input', function (e) {
      var r = e.target.closest('.dl'); if (r && e.target.dataset.k === 'd') { var hit = svc.filter(function (s) { return s.d === e.target.value; })[0]; if (hit) r.querySelector('[data-k=p]').value = hit.p; }
      if (e.target.name === 'name') { var cs = db.customers.filter(function (c) { return c.name === e.target.value; }), c = cs.length === 1 ? cs[0] : null; cid = c ? c.id : ''; if (c) { f.phone.value = c.phone; f.email.value = c.email || ''; f.address.value = c.address; } }
      tot();
    });
    f.addEventListener('click', function (e) { var b = e.target.closest('[data-rm]'); if (b) { read(); items.splice(+b.dataset.rm, 1); if (!items.length) items.push({ d: '', q: 1, p: '' }); lines(); } });
    var add = $('#dAdd'); if (add) add.addEventListener('click', function () { read(); items.push({ d: '', q: 1, p: '' }); lines(); var r = $$('.dl', f).pop(); r.querySelector('input').focus(); });
    $('#sv').addEventListener('click', function () {
      tot();
      var bad = items.some(function (i) { return i.p === '' || !(i.p >= 0); });
      var x = { id: d.id || '', kind: d.kind, customerId: cid, bookingId: d.bookingId || '', name: f.name.value.trim(), phone: CF.normPhone(f.phone.value), email: CF.normEmail(f.email.value), address: f.address.value.trim(), date: f.date.value, due: f.due.value, items: items, discount: linked ? 0 : Math.max(0, Math.round(+f.discount.value || 0)), notes: f.notes.value.trim(), status: d.status || (isQ ? 'draft' : 'unpaid'), paidOn: d.paidOn || '', method: d.method || '' };
      if (bad || !CF.cleanDoc(x)) { $('#dfErr').hidden = false; return; }
      this.disabled = true;
      act(CF.api.saveDoc(x), function (r) { return r.id + ' saved'; }, function (r) { route(); openDoc(r.id); });
    });
  }
  /* the invoice of a booking: open it, or make it */
  function bookingInvoice(id) {
    load(); var have = db.docs.filter(function (d) { return d.kind === 'invoice' && d.bookingId === id && d.status !== 'void'; })[0]; if (have) return openDoc(have.id);
    var b = CF.booking(id, db), c = cust(b);
    act(CF.api.saveDoc({ id: '', kind: 'invoice', customerId: c.id, bookingId: id, name: c.name, email: c.email || '', phone: c.phone, address: b.address, date: today, due: CF.addDays(today, 14), items: [{ d: svcLine(b), q: 1, p: b.price }], discount: 0, notes: '', status: 'unpaid', paidOn: '', method: '' }), function (r) { return r.id + ' created'; }, function (r) { route(); openDoc(r.id); });
  }

  /* ---------- SCHEDULE: start times down the side, 7 days across; book, move and close from here ---------- */
  var WARN = { friday: D.fridayFrom >= '24:00' ? 'We are closed on Fridays' : 'Friday visits normally start at ' + D.fridayFrom, closed: 'That time is closed', full: 'Every crew is busy then (the job and the gap after it)' };
  // a crew's other jobs that meet this one, for a warning: 'Crew 1 has CF-123456 09:00 – 13:00'
  function clashText(b, date, slot, team) {
    var x = CF.crewClash({ id: b.id, team: team == null ? b.team : team, service: b.service, option: b.option, minutes: b.minutes }, db, date, slot)[0];
    return x ? CF.team(x.team, db).name + ' has ' + x.id + ' ' + CF.bookingTime(x, db) + (CF.gap(db) ? ' (and ' + CF.durText(CF.gap(db)) + ' after)' : '') : '';
  }
  function crewTag(id) { var t = CF.team(id, db); return t ? (/\d+/.exec(t.name) || [t.name.charAt(0).toUpperCase()])[0] : '?'; }
  function when(d, sl) { return CF.fmtDate(d, true) + (sl ? ', ' + sl : ''); }
  function chip(b) {
    var c = cust(b), t = CF.team(b.team), mov = b.status !== 'done' && b.date >= today, sv = CF.service(b.service);
    var title = b.id + ', ' + c.name + ', ' + svcLine(b) + ', ' + (t ? t.name + (t.members ? ' (' + t.members + ')' : '') : 'no crew yet') + ', ' + CF.statusName(b.status);
    return '<div class="jb s-' + b.status + '" role="button" tabindex="0" data-open="' + b.id + '" data-id="' + b.id + '"' + (mov ? ' draggable="true"' : '') + ' title="' + esc(title) + '" aria-label="' + esc(title) + '">' +
      '<i class="tl' + (b.team ? '' : ' none') + '">' + esc(crewTag(b.team)) + '</i><b>' + esc(c.name.split(' ')[0]) + '</b><small>' + esc(sv ? sv.name.split(' ')[0] : b.service) + '</small></div>';
  }
  VIEWS.teams = function () {
    var start = ui.wk || today, days = []; for (var i = 0; i < 7; i++) days.push(CF.addDays(start, i));
    var cap = D.teams.length;
    var jobs = db.bookings.filter(function (b) { return b.date >= days[0] && b.date <= days[6] && b.status !== 'cancelled'; });
    var unassigned = jobs.filter(function (b) { return !b.team; }).length;
    var head = '<div class="sh corner"></div>' + days.map(function (d) {
      var shut = CF.dayClosed(d, db), n = jobs.filter(function (b) { return b.date === d; }).length;
      return '<div class="sh' + (d === today ? ' now' : '') + (shut ? ' closed' : '') + '" data-day="' + d + '"><b>' + CF.fmtDate(d, true) + '</b><small>' + (shut ? 'Closed' : n + (n === 1 ? ' job' : ' jobs')) + '</small>' +
        (d >= today ? (shut ? '<button class="dbtn" data-dayopen="' + d + '">Reopen day</button>' : '<button class="dbtn" data-dayclose="' + d + '">Close day</button>') : '') + '</div>';
    }).join('');
    var body = D.slots.map(function (sl) {
      return '<div class="sr">' + sl + '</div>' + days.map(function (d) {
        var list = jobs.filter(function (b) { return b.date === d && b.slot === sl; }).sort(function (a, b) { return (a.team || 'Z').localeCompare(b.team || 'Z'); });
        var blk = CF.blocked(d, sl, db), fri = CF.isFriday(d) && sl < D.fridayFrom, past = d < today, full = list.length >= cap;
        var cls = 'scell' + (d === today ? ' now' : '') + (blk ? ' closed' : fri ? ' fri' : full ? ' full' : '') + (past ? ' past' : '');
        return '<div class="' + cls + '" data-date="' + d + '" data-slot="' + sl + '"><div class="ch"><span class="cap">' + (fri && !list.length ? 'Friday prayer' : (list.length > cap ? '<b style="color:var(--bad)">' + list.length + ' jobs, ' + cap + (cap === 1 ? ' crew' : ' crews') + '</b>' : list.length >= cap ? 'Booked' : list.length ? (cap - list.length) + ' free' : 'Free')) + '</span>' +
          (past ? '' : '<button class="cbtn" data-add aria-label="New booking ' + when(d, sl) + '">+</button><button class="cbtn" data-cellmenu aria-label="Options for ' + when(d, sl) + '" aria-haspopup="dialog">&#8943;</button>') + '</div>' +
          (blk ? '<span class="cst closed">Closed' + (blk.note ? ': ' + esc(blk.note) : '') + '</span>' : fri && list.length ? '<span class="cst fri">Friday prayer</span>' : '') +
          list.map(chip).join('') + '</div>';
      }).join('');
    }).join('');
    view.innerHTML = '<div class="bar"><button class="b" id="wPrev" aria-label="Previous week">&larr;</button><h2 class="wk">' + CF.fmtDate(days[0]) + ' to ' + CF.fmtDate(days[6]) + '</h2><button class="b" id="wNext" aria-label="Next week">&rarr;</button>' +
      (start !== today ? '<button class="b" id="wToday">This week</button>' : '') + '<span class="grow"></span><span class="muted small">' + jobs.length + ' jobs' + (unassigned ? ' &middot; <b style="color:var(--warn)">' + unassigned + ' without a crew</b>' : '') + '</span></div>' +
      '<div class="card tw" id="schedWrap"><div class="sched" style="--n:7">' + head + body + '</div></div>' +
      '<div class="legend"><span><i class="jb s-booked"></i>New</span><span><i class="jb s-confirmed"></i>Confirmed</span><span><i class="jb s-onway"></i>On the way or cleaning</span><span><i class="jb s-done"></i>Done</span><span><i class="lg closed"></i>Closed</span><span><b class="tl">1</b>Crew</span></div>' +
      '<p class="muted small hint">Tap a job to open it. Drag a job to another time to move it. Use + to book a time, and &#8943; to close or reopen it.</p>';
    $('#wPrev').addEventListener('click', function () { ui.wk = CF.addDays(start, -7); VIEWS.teams(); });
    $('#wNext').addEventListener('click', function () { ui.wk = CF.addDays(start, 7); VIEWS.teams(); });
    var wt = $('#wToday'); if (wt) wt.addEventListener('click', function () { ui.wk = ''; VIEWS.teams(); });
  };
  function dropCell(id, date, slot) {
    load(); var b = CF.booking(id, db); if (!b) return;
    if (b.date === date && b.slot === slot) return;
    if (date < today) { toast('Pick today or a later day.'); return; }
    if (b.status === 'done') { toast(id + ' is done. Open it to change the date.'); return; }
    var why = CF.slotProblem(date, slot, b.id, db, CF.bookingMinutes(b, db)), clash = clashText(b, date, slot);
    act(CF.api.updateBooking(id, { date: date, slot: slot }), id + ' moved to ' + when(date, slot) + (why ? '. ' + WARN[why] : clash ? '. ' + clash : ''),
      function () { route(); focusFirst(['[data-open="' + id + '"]']); });
  }
  function setBlock(date, slot, closed, note) {
    var label = slot ? when(date, slot) : CF.fmtDate(date, true);
    act(CF.api.setBlock(date, slot, closed, note), (closed ? 'Closed ' : 'Reopened ') + label, function () {
      route();
      focusFirst(slot ? ['.scell[data-date="' + date + '"][data-slot="' + slot + '"] [data-cellmenu]'] : ['[data-day="' + date + '"] .dbtn']);
    });
  }

  /* ---------- small popover (close a slot or a day, with an optional note) ---------- */
  var pop = document.createElement('div'); pop.className = 'pop'; pop.id = 'pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'false');
  document.body.appendChild(pop);
  var popFrom = null;
  function openPop(anchor, html, label) {
    popFrom = anchor; pop.innerHTML = html; pop.setAttribute('aria-label', label); pop.hidden = false;
    var r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    var left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    pop.style.left = (left + window.scrollX) + 'px'; pop.style.top = (top + window.scrollY) + 'px';
    var f = pop.querySelector('input, button'); f && f.focus();
    $$('[data-popx]', pop).forEach(function (x) { x.addEventListener('click', function () { closePop(true); }); });
  }
  function closePop(refocus) {
    if (pop.hidden) return; pop.hidden = true; pop.innerHTML = '';
    if (refocus && popFrom && document.contains(popFrom)) popFrom.focus();
    popFrom = null;
  }
  document.addEventListener('mousedown', function (e) { if (!pop.hidden && !pop.contains(e.target) && e.target !== popFrom) closePop(false); });
  window.addEventListener('resize', function () { closePop(false); });
  function closeForm(anchor, date, slot) {
    var label = slot ? when(date, slot) : CF.fmtDate(date, true);
    openPop(anchor, '<form class="pop-f" id="blkForm"><p class="pop-t">Close ' + (slot ? '' : 'the whole day, ') + label + '</p>' +
      '<label class="f"><span>Note (optional)</span><input name="note" maxlength="80" placeholder="' + (slot ? 'Crew meeting' : 'Public holiday') + '" autocomplete="off"></label>' +
      '<p class="muted small">The website shows this time as closed. Jobs already booked stay.</p>' +
      '<div class="pop-a"><button type="button" class="b b-sm" data-popx>Cancel</button><button type="submit" class="b b-sm b-bad">' + (slot ? 'Close slot' : 'Close day') + '</button></div></form>', 'Close ' + label);
    $('#blkForm').addEventListener('submit', function (e) { e.preventDefault(); var note = this.note.value.trim(); closePop(false); setBlock(date, slot, true, note); });
  }
  function cellMenu(btn) {
    var cell = btn.closest('.scell'), d = cell.dataset.date, sl = cell.dataset.slot;
    load();
    var dayBlk = CF.dayClosed(d, db) ? CF.blocked(d, '', db) : null;
    var slotBlk = (db.blocks || []).filter(function (x) { return x.date === d && x.slot === sl; })[0];
    if (dayBlk) {
      openPop(btn, '<div class="pop-f"><p class="pop-t">' + CF.fmtDate(d, true) + ' is closed</p>' + (dayBlk.note ? '<p class="small">' + esc(dayBlk.note) + '</p>' : '') +
        '<div class="pop-a"><button type="button" class="b b-sm" data-popx>Cancel</button><button type="button" class="b b-sm b-pri" id="popOpen">Reopen day</button></div></div>', 'Options for ' + when(d, sl));
      $('#popOpen').addEventListener('click', function () { closePop(false); setBlock(d, '', false, ''); });
    } else if (slotBlk) {
      openPop(btn, '<div class="pop-f"><p class="pop-t">' + when(d, sl) + ' is closed</p>' + (slotBlk.note ? '<p class="small">' + esc(slotBlk.note) + '</p>' : '') +
        '<div class="pop-a"><button type="button" class="b b-sm" data-popx>Cancel</button><button type="button" class="b b-sm b-pri" id="popOpen">Reopen</button></div></div>', 'Options for ' + when(d, sl));
      $('#popOpen').addEventListener('click', function () { closePop(false); setBlock(d, sl, false, ''); });
    } else closeForm(btn, d, sl);
  }

  /* ---------- CREWS: how many jobs can run at once. Customers never see them ---------- */
  VIEWS.crews = function () {
    var all = db.teams || [];
    view.innerHTML = '<div class="bar"><span class="muted">Each active crew takes one job per start time. Customers never see crews.</span><span class="grow"></span><button class="b b-pri" id="addCrew">Add crew</button></div>' +
      '<div class="card tw"><table class="rt rt-cw"><thead><tr><th>Crew</th><th>Members</th><th class="r">Jobs ahead</th><th>Status</th></tr></thead><tbody>' + all.map(function (t) {
        var n = db.bookings.filter(function (b) { return b.team === t.id && b.date >= today && b.status !== 'cancelled' && b.status !== 'done'; }).length;
        return '<tr class="click" tabindex="0" data-crew="' + t.id + '"><td><b>' + esc(t.name) + '</b></td><td>' + (t.members ? esc(t.members) : '<span class="muted">Not set</span>') + '</td><td class="r">' + n + '</td><td>' + (t.active ? '<span class="pill paid">Active</span>' : '<span class="pill cancelled">Off</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    $('#addCrew').addEventListener('click', function () { editCrew(''); });
  };
  function editCrew(id) {
    load(); var t = id && db.teams.filter(function (x) { return x.id === id; })[0];
    openDrawer('<div class="dr-h"><div><h2 id="drTitle">' + (t ? 'Edit crew' : 'Add crew') + '</h2></div><button class="x" aria-label="Close">&times;</button></div><form class="dr-b" id="cwf" novalidate><label class="f"><span>Name</span><input name="name" value="' + (t ? esc(t.name) : 'Crew ' + (db.teams.length + 1)) + '" required></label><label class="f"><span>Members</span><textarea name="members" placeholder="Names, separated by commas">' + (t ? esc(t.members || '') : '') + '</textarea></label><label class="f chk"><input type="checkbox" name="active"' + (!t || t.active ? ' checked' : '') + '><span>Active, takes bookings</span></label><p class="err" id="cwErr" hidden></p></form><div class="dr-f"><button class="b" id="cls">Close</button><button class="b b-pri" id="sv">Save crew</button></div>');
    var f = $('#cwf'); $('#cls').addEventListener('click', closeDrawer); f.addEventListener('submit', function (e) { e.preventDefault(); $('#sv').click(); });
    $('#sv').addEventListener('click', function () {
      var err = $('#cwErr');
      if (!f.name.value.trim()) { err.textContent = 'Add a name.'; err.hidden = false; return; }
      if (!f.active.checked && !db.teams.some(function (x) { return x.id !== id && x.active; })) { err.textContent = 'Keep at least one crew active, or close days on the schedule.'; err.hidden = false; return; }
      this.disabled = true;
      act(CF.api.saveTeam({ id: t ? t.id : '', name: f.name.value.trim(), members: f.members.value.trim(), active: f.active.checked }), function (x) { return x.name + ' saved'; }, function () { closeDrawer(); route(); });
    });
  }

  /* ---------- PRICES ---------- */
  VIEWS.prices = function () {
    view.innerHTML = '<div class="bar"><span class="muted">Change a price or a time and save. The website uses it straight away. 0 means Ask for a price.</span><span class="grow"></span><button class="b" id="pReset">Back to list prices</button><button class="b b-pri" id="pSave">Save</button></div>' +
      '<div class="card" style="margin-bottom:14px"><label class="f" style="max-width:420px"><span>Gap after every job (minutes)</span><input type="number" id="pGap" min="0" max="240" step="15" value="' + CF.gap(db) + '"></label>' +
      '<p class="small muted" style="margin-top:8px">A job keeps its crew for its time, then this gap. Customers only see start times when a crew is free for the whole clean. Jobs already booked keep their time.</p></div>' +
      '<div class="card tw"><table class="ptable"><thead><tr><th>Service</th><th>Option</th><th class="r">List price</th><th class="r">Price now (MVR)</th><th class="r">Time (hours)</th></tr></thead><tbody>' +
      D.services.map(function (s) {
        return s.options.map(function (o, i) {
          return '<tr><td>' + (i ? '' : '<b>' + esc(s.name) + '</b>' + (s.monthly ? '<small>per month</small>' : '')) + '</td><td>' + esc(o.name) + '</td><td class="r muted">' + CF.priceText(o.price) + '</td>' +
            '<td class="r"><input type="number" min="0" step="10" data-s="' + s.id + '" data-o="' + o.id + '" value="' + CF.price(s.id, o.id, db) + '" aria-label="' + esc(s.name + ', ' + o.name) + ' price"></td>' +
            '<td class="r"><input type="number" min="0.25" max="12" step="0.25" data-ms="' + s.id + '" data-mo="' + o.id + '" value="' + CF.minutes(s.id, o.id, db) / 60 + '" aria-label="' + esc(s.name + ', ' + o.name) + ' time in hours"></td></tr>';
        }).join('');
      }).join('') + '</tbody></table></div>';
    $$('.ptable input[data-s]', view).forEach(function (i) { i.addEventListener('input', function () { i.classList.toggle('changed', +i.value !== CF.price(i.dataset.s, i.dataset.o, db)); }); });
    $$('.ptable input[data-ms]', view).forEach(function (i) { i.addEventListener('input', function () { i.classList.toggle('changed', Math.round(+i.value * 60) !== CF.minutes(i.dataset.ms, i.dataset.mo, db)); }); });
    $('#pSave').addEventListener('click', function () {
      load(); var map = JSON.parse(JSON.stringify(db.prices || {}));
      $$('.ptable input[data-s]', view).forEach(function (i) { if (i.value.trim() === '' || isNaN(+i.value) || +i.value < 0) return; var v = Math.round(+i.value); var list = CF.option(i.dataset.s, i.dataset.o).price; map[i.dataset.s] = map[i.dataset.s] || {}; if (v === list) delete map[i.dataset.s][i.dataset.o]; else map[i.dataset.s][i.dataset.o] = v; });
      // times: every size, in minutes (15 minutes to 12 hours); the gap 0 to 4 hours
      var mins = {}, bad = false;
      $$('.ptable input[data-ms]', view).forEach(function (i) { var v = Math.round(+i.value * 60); if (!(v >= 15 && v <= 720)) { bad = true; return; } (mins[i.dataset.ms] = mins[i.dataset.ms] || {})[i.dataset.mo] = v; });
      var gap = Math.round(+$('#pGap').value);
      if (bad || !(gap >= 0 && gap <= 240)) { toast('Times are 0.25 to 12 hours, and the gap 0 to 240 minutes.'); return; }
      act(CF.api.setPrices(map).then(function () { return CF.api.setDurations(mins, gap); }), 'Saved. The website is updated.', function () { route(); });
    });
    $('#pReset').addEventListener('click', function () { act(CF.api.setPrices({}), 'Prices back to the list'); });
  };

  /* ---------- drawer ---------- */
  var lastFocus = null;
  function refocus(id) { var el = view.querySelector('[data-open="' + id + '"]'); if (el) { if (!el.matches('button, a, [tabindex]')) el.tabIndex = -1; el.focus(); } }
  function openDrawer(html) {
    closePop(false);
    if (drawer.hidden || !drawer.contains(document.activeElement)) lastFocus = document.activeElement;
    drawer.innerHTML = html; drawer.hidden = false; dbg.hidden = false; document.body.style.overflow = 'hidden';
    $('.main').inert = true; $('#side').inert = true;
    var f = drawer.querySelector('input, select, textarea, button:not(.x)') || drawer.querySelector('.x'); f && f.focus();
    drawer.querySelector('.x').addEventListener('click', closeDrawer);
  }
  function closeDrawer() {
    drawer.hidden = true; dbg.hidden = true; document.body.style.overflow = ''; $('.main').inert = false; $('#side').inert = false;
    if (lastFocus && document.contains(lastFocus) && lastFocus !== document.body) lastFocus.focus(); else if (drawer._id) refocus(drawer._id);
  }
  dbg.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!pop.hidden) { closePop(true); return; }
    if (!drawer.hidden) closeDrawer();
  });

  function openBooking(id) {
    load();
    var b = CF.booking(id, db); if (!b) return;
    drawer._id = id;
    var c = cust(b), due = CF.due(b);
    var base = b.price - b.addons.reduce(function (t, a) { return t + CF.addon(a).price; }, 0);
    openDrawer('<div class="dr-h"><div><h2 id="drTitle">' + b.id + ' &middot; ' + esc(CF.service(b.service).name) + '</h2><p>Booked ' + CF.fmtDate(b.created) + ' via ' + ({ web: 'website', phone: 'phone', whatsapp: 'WhatsApp', walkin: 'walk-in' }[b.source] || b.source) + '</p></div><button class="x" aria-label="Close">&times;</button></div>' +
      '<form class="dr-b" id="bf">' +
      '<div class="box cbox"><div class="cb-t"><b style="color:var(--ink)">' + esc(c.name) + '</b>' + (c.business ? ' <span class="tag">Business</span>' : '') +
      (c.business && c.contact ? '<br><span class="small">Ask for ' + esc(c.contact) + '</span>' : '') +
      '<br><span class="muted small">+960 ' + c.phone + (c.email ? ' &middot; ' + esc(c.email) : '') + '</span><br><span class="muted small">' + esc(b.address) + ', ' + esc(CF.area(b.area).name) + '</span></div>' +
      '<div class="cb-a"><a class="b b-sm" href="tel:+960' + c.phone + '">Call</a><button class="b b-sm" type="button" id="toCust">Profile</button></div></div>' +
      (c.notes ? '<p class="small notecall">' + esc(c.notes) + '</p>' : '') +
      '<div><p class="sec-t">Job</p><div class="row2">' +
      '<label class="f"><span>Status</span><select name="status">' + D.statuses.map(function (s) { return '<option value="' + s.id + '"' + (s.id === b.status ? ' selected' : '') + '>' + s.name + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Crew</span><select name="team"><option value="">No crew yet</option>' + crewOpts(b.team) + '</select></label>' +
      '<label class="f"><span>Date</span><input type="date" name="date" value="' + b.date + '"></label>' +
      '<label class="f"><span>Start</span><select name="slot">' + D.slots.map(function (s) { return '<option' + (s === b.slot ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
      '<p class="small muted full" id="bEnd"></p><p class="warnline full" id="bWarn" role="status" hidden></p>' +
      '<label class="f full"><span>Service</span><input value="' + esc(svcLine(b)) + (b.addons.length ? ' + ' + esc(CF.addonText(b.addons)) : '') + '" disabled></label>' +
      '<label class="f full"><span>Job notes</span><textarea name="notes">' + esc(b.notes || '') + '</textarea></label></div></div>' +
      '<div><p class="sec-t">Payment</p><div class="box">' +
      '<div class="payline"><span>' + esc(svcLine(b)) + '</span><span class="num">' + money(base) + '</span></div>' +
      CF.addonCounts(b.addons).map(function (x) { return '<div class="payline"><span>' + esc(x.n > 1 ? x.n + ' \u00d7 ' + x.a.name : x.a.name) + '</span><span class="num">' + money(x.a.price * x.n) + '</span></div>'; }).join('') +
      '<div class="payline tot"><span>Total</span><span class="num">' + money(b.price) + '</span></div>' +
      (b.payments.length ? b.payments.map(function (p) { return '<div class="payline" style="color:var(--good)"><span>Paid ' + CF.fmtDate(p.date) + ', ' + (p.method === 'cash' ? 'cash' : 'transfer') + '</span><span class="num">&minus; ' + money(p.amt) + '</span></div>'; }).join('') : '') +
      '<div class="payline tot"><span>' + (due ? 'To confirm' : 'Paid') + '</span><span class="num" style="color:' + (due ? 'var(--bad)' : 'var(--good)') + '">' + money(due) + '</span></div>' +
      (b.slip ? '<p class="small slipline" id="slipLine">' + SLIP + ' Transfer slip uploaded <a id="slipLink" target="_blank" rel="noopener" hidden>View slip</a></p>' : '') + '</div>' +
      (due && b.status !== 'cancelled' ? '<div class="row2" style="margin-top:10px;align-items:end"><label class="f"><span>Amount</span><input type="number" name="amt" value="' + due + '" min="1" max="' + due + '"></label><label class="f"><span>Method</span><select name="pm"><option value="cash"' + (b.method === 'cash' ? ' selected' : '') + '>Cash</option><option value="transfer"' + (b.method === 'transfer' ? ' selected' : '') + '>Bank transfer</option></select></label>' +
        '<button class="b b-good full" type="button" id="recPay">Record payment</button></div>' : '') + (b.payments.length ? '<button class="b b-sm" type="button" id="undoPay" style="margin-top:10px">Remove payment (refund or mistake)</button>' : '') + '</div></form>' +
      '<div class="dr-f">' + (b.status !== 'cancelled' ? '<button class="b b-danger" id="cxl" style="margin-right:auto">Cancel booking</button>' : '') + (b.status !== 'cancelled' ? '<button class="b" id="bInv">Invoice</button>' : '') + '<button class="b" id="cls">Close</button><button class="b b-pri" id="sv">Save changes</button></div>');
    var bi = $('#bInv'); if (bi) bi.addEventListener('click', function () { bookingInvoice(b.id); });
    if (b.slip && CF.api.slipUrl) {
      CF.api.slipUrl(b.id).then(function (url) {
        var a = $('#slipLink'); if (!url || !a || drawer.hidden || drawer._id !== b.id) return;
        a.href = url; a.hidden = false;
      }, function () { /* no link: the text stays */ });
    }
    var f = $('#bf');
    // when the job ends, and whether its time or its crew clash with another job (staff may still save)
    var bm = CF.bookingMinutes(b, db), bWarn = function () {
      $('#bEnd').textContent = 'Ends ' + CF.slotEnd(f.slot.value, bm) + ' (' + CF.durText(bm) + ')' + (CF.gap(db) ? '. The crew is free again at ' + CF.slotEnd(f.slot.value, bm + CF.gap(db)) + '.' : '.');
      var d = f.date.value || b.date, why = f.status.value === 'cancelled' ? '' : CF.slotProblem(d, f.slot.value, b.id, db, bm), cl = f.status.value === 'cancelled' ? '' : clashText(b, d, f.slot.value, f.team.value), w = $('#bWarn');
      w.textContent = why === 'full' || why === 'friday' ? WARN[why] + (cl ? '. ' + cl : '') + '.' : cl ? cl + '.' : '';
      w.hidden = !w.textContent;
    };
    ['date', 'slot', 'team', 'status'].forEach(function (k) { f[k].addEventListener('change', bWarn); }); bWarn();
    $('#toCust').addEventListener('click', function () { closeDrawer(); location.hash = 'customer/' + c.id; });
    $('#cls').addEventListener('click', closeDrawer);
    // only what was changed here: a visit the customer moved or cancelled meanwhile must not be put back
    var was = { status: b.status, team: b.team || '', date: b.date, slot: b.slot, notes: b.notes || '' };
    var patch = function () {
      var now = { status: f.status.value, team: f.team.value, date: f.date.value || was.date, slot: f.slot.value, notes: f.notes.value }, out = {};
      Object.keys(now).forEach(function (k) { if (now[k] !== was[k]) out[k] = now[k]; });
      return out;
    };
    $('#sv').addEventListener('click', function () {
      var p = patch(); if (!Object.keys(p).length) { closeDrawer(); return; }
      this.disabled = true; act(CF.api.updateBooking(b.id, p), b.id + ' saved', function () { closeDrawer(); route(); refocus(b.id); });
    });
    var up = $('#undoPay'); if (up) up.addEventListener('click', function () { if (confirm('Remove ' + money(CF.paid(b)) + ' from ' + b.id + '? It leaves your sales.')) act(CF.api.clearPayments(b.id), 'Payment removed from ' + b.id, function () { route(); openBooking(b.id); }); });
    var rp = $('#recPay');
    if (rp) rp.addEventListener('click', function () {
      var amt = Math.min(due, Math.max(0, Math.round(+f.amt.value || 0))); if (!amt) return; rp.disabled = true;
      // moving on to Confirmed records the whole balance, so the typed amount goes in first and the status follows once it is paid
      var p = patch(), st = p.status; delete p.status;
      act((Object.keys(p).length ? CF.api.updateBooking(b.id, p) : Promise.resolve()).then(function () { return CF.api.addPayment(b.id, { amt: amt, method: f.pm.value }); })
        .then(function (nb) { return st && !CF.due(nb) && nb.status !== st ? CF.api.updateBooking(b.id, { status: st }) : nb; }),
        function (nb) { return money(amt) + ' recorded on ' + b.id + (CF.due(nb) ? ', ' + money(CF.due(nb)) + ' left to pay' : ''); }, function () { route(); openBooking(b.id); });
    });
    var cx = $('#cxl');
    if (cx) cx.addEventListener('click', function () { if (!confirm('Cancel ' + b.id + '?')) return; act(CF.api.updateBooking(b.id, { status: 'cancelled' }), b.id + ' cancelled', function () { closeDrawer(); route(); refocus(b.id); }); });
  }

  /* ---------- new booking (phone, WhatsApp, walk-in, or a time picked on the schedule) ---------- */
  function newBooking(pre, date, slot) {
    load();
    var days = []; for (var i = 0; i <= 30; i++) days.push(CF.addDays(today, i));
    if (date && days.indexOf(date) < 0) { days.push(date); days.sort(); }
    var pick = date || today;
    openDrawer('<div class="dr-h"><div><h2 id="drTitle">New booking</h2><p>' + (date ? 'For ' + when(date, slot) + '.' : 'For a call, a WhatsApp message or a walk-in.') + '</p></div><button class="x" aria-label="Close">&times;</button></div>' +
      '<form class="dr-b" id="nf" novalidate><div><p class="sec-t">Customer</p><div class="row2">' +
      '<label class="f"><span>Phone</span><input name="phone" inputmode="tel" placeholder="7xxxxxx" value="' + (pre ? pre.phone : '') + '" required></label>' +
      '<label class="f"><span>Email (optional)</span><input name="email" type="email" inputmode="email" autocomplete="off" placeholder="name@example.com" value="' + (pre ? esc(pre.email || '') : '') + '"></label>' +
      '<label class="f full"><span>Name</span><input name="name" value="' + (pre ? esc(pre.name) : '') + '" required></label>' +
      '<div class="full" id="hit"></div>' +
      '<label class="f"><span>Area</span><select name="area">' + D.areas.map(function (a) { return '<option value="' + a.id + '"' + (pre && pre.area === a.id ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Building and flat</span><input name="address" value="' + (pre ? esc(pre.address) : '') + '" placeholder="Hiya Tower 7, Flat 12-04" required></label></div></div>' +
      '<div><p class="sec-t">Job</p><div class="row2">' +
      '<label class="f"><span>Service</span><select name="service">' + D.services.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Size</span><select name="option"></select></label>' +
      '<label class="f"><span>Date</span><select name="date">' + days.map(function (d) { return '<option value="' + d + '"' + (d === pick ? ' selected' : '') + '>' + CF.fmtDate(d, true) + (d === today ? ' (today)' : '') + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Start</span><select name="slot">' + D.slots.map(function (s) { return '<option' + (s === slot ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
      '<p class="warnline full" id="slotWarn" role="status" hidden></p>' +
      '<label class="f"><span>Crew</span><select name="team"><option value="">Decide later</option>' + crewOpts('') + '</select></label>' +
      '<label class="f"><span>Came in by</span><select name="source"><option value="phone">Phone</option><option value="whatsapp">WhatsApp</option><option value="walkin">Walk-in</option></select></label>' +
      '<label class="f"><span>Payment</span><select name="method"><option value="cash">Cash</option><option value="transfer">Bank transfer</option></select></label>' +
      '<label class="f full chk"><input type="checkbox" name="paid"><span>Paid already. Book it as confirmed and paid</span></label>' +
      '<label class="f"><span>Price (MVR)</span><input type="number" name="price" min="0" step="10"></label>' +
      '<label class="f full"><span>Notes</span><textarea name="notes"></textarea></label></div></div><p class="err" id="nErr" hidden>Add a 7 digit phone, a name and the address.</p></form>' +
      '<div class="dr-f"><button class="b" id="cls">Close</button><button class="b b-pri" id="sv">Create booking</button></div>');
    var f = $('#nf');
    var opts = function () { var s = CF.service(f.service.value); f.option.innerHTML = s.options.map(function (o) { return '<option value="' + o.id + '">' + esc(o.name) + ' (' + money(CF.price(s.id, o.id, db)) + ', ' + CF.hours(s.id, o.id) + ')</option>'; }).join(''); price(); };
    var price = function () { f.price.value = CF.price(f.service.value, f.option.value, db); };
    f.service.addEventListener('change', opts); f.option.addEventListener('change', price); opts();
    /* staff may book a full or closed time; say so */
    var warn = function () {
      var why = CF.slotProblem(f.date.value, f.slot.value, null, db, CF.minutes(f.service.value, f.option.value, db)), w = $('#slotWarn'), blk = CF.blocked(f.date.value, f.slot.value, db);
      var cl = f.team.value ? clashText({ id: '', service: f.service.value, option: f.option.value }, f.date.value, f.slot.value, f.team.value) : '';
      w.hidden = !why && !cl;
      w.textContent = why || cl ? (why ? (why === 'closed' ? 'Closed then' + (blk && blk.note ? ': ' + blk.note : '') : WARN[why]) + '. ' : '') + (cl ? cl + '. ' : '') + 'You can still book it.' : '';
    };
    f.date.addEventListener('change', warn); f.slot.addEventListener('change', warn); f.service.addEventListener('change', warn); f.option.addEventListener('change', warn); f.team.addEventListener('change', warn); warn();
    var look = function (fill) {
      var typed = CF.validEmail(f.email.value) ? f.email.value : '', em = typed ? CF.customerByEmail(typed, db) : null;
      var c = em || (CF.normPhone(f.phone.value).length === 7 ? CF.staffMatch({ phone: f.phone.value, email: typed, name: f.name.value }, db) : null);
      if (c) {
        var st = custStats(c);
        $('#hit').innerHTML = '<p class="cust-hit">Existing customer' + (em ? ' (email)' : '') + ': <b>' + esc(c.name) + '</b>' + (c.business ? ', business' : '') + ', ' + st.jobs + ' cleans' + '</p>';
        if (!fill) return;
        if (!f.name.value) f.name.value = c.name; if (!f.address.value) { f.address.value = c.address; f.area.value = c.area; }
        if (!f.phone.value) f.phone.value = c.phone; if (!f.email.value && c.email) f.email.value = c.email;
      } else {
        // a phone that is only on self-made accounts: staff pick the person by email, never by phone alone
        var ph = CF.normPhone(f.phone.value), own = ph.length === 7 ? db.customers.filter(function (x) { return x.login && x.phone === ph; }) : [];
        $('#hit').innerHTML = own.length ? '<p class="cust-hit">This phone is on ' + (own.length > 1 ? own.length + ' online accounts' : 'the online account of <b>' + esc(own[0].name) + '</b>') + '. To book for them, type the email on their account.</p>' : '';
      }
    };
    f.phone.addEventListener('input', function () { look(true); }); f.email.addEventListener('input', function () { look(true); }); f.name.addEventListener('input', function () { look(false); }); look(true);
    $('#cls').addEventListener('click', closeDrawer);
    $('#sv').addEventListener('click', function () {
      var ph = CF.normPhone(f.phone.value), em = f.email.value.trim(), btn = this;
      if (!/^[3-9]\d{6}$/.test(ph) || !f.name.value.trim() || !f.address.value.trim()) { $('#nErr').textContent = 'Add a 7 digit phone, a name and the address.'; $('#nErr').hidden = false; return; }
      if (em && !CF.validEmail(em)) { $('#nErr').textContent = 'Check the email address, or leave it empty.'; $('#nErr').hidden = false; return; }
      btn.disabled = true;
      var name = f.name.value.trim();
      act(CF.api.createBooking({ byStaff: true, phone: ph, email: em ? CF.normEmail(em) : '', name: name, area: f.area.value, address: f.address.value.trim(), service: f.service.value, option: f.option.value, addons: [],
        price: Math.max(0, Math.round(+f.price.value || 0)), date: f.date.value, slot: f.slot.value, team: f.team.value, method: f.method.value, source: f.source.value,
        paid: f.paid.checked, notes: f.notes.value.trim() }), null, function (b) { closeDrawer(); toast(b.id + ' created for ' + name); route(); focusFirst(['[data-open="' + b.id + '"]']); })
        .then(function (r) { if (!r && document.contains(btn)) btn.disabled = false; });
    });
  }
  $('#newBtn').addEventListener('click', function () { newBooking(null); });

  function editCustomer(c) {
    var biz = !!(c && c.business);
    openDrawer('<div class="dr-h"><div><h2 id="drTitle">' + (c ? 'Edit customer' : 'Add customer') + '</h2></div><button class="x" aria-label="Close">&times;</button></div>' +
      '<form class="dr-b" id="ef" novalidate><div class="row2">' +
      '<div class="f full"><span id="eKindL">Account</span><div class="seg seg-r" role="radiogroup" aria-labelledby="eKindL">' +
      '<label><input type="radio" name="kind" value="home"' + (biz ? '' : ' checked') + '>Home</label><label><input type="radio" name="kind" value="business"' + (biz ? ' checked' : '') + '>Business</label></div></div>' +
      '<label class="f full"><span id="eNameL">' + (biz ? 'Business name' : 'Name') + '</span><input name="name" value="' + (c ? esc(c.name) : '') + '" required></label>' +
      '<label class="f full" id="eContact"' + (biz ? '' : ' hidden') + '><span>Contact person</span><input name="contact" value="' + (c ? esc(c.contact || '') : '') + '" placeholder="Who to ask for"></label>' +
      '<label class="f"><span>Phone</span><input name="phone" inputmode="tel" value="' + (c ? c.phone : '') + '" required></label>' +
      '<label class="f"><span>Email</span><input name="email" type="email" inputmode="email" autocomplete="off" value="' + (c ? esc(c.email || '') : '') + '" placeholder="For signing in"></label>' +
      '<label class="f"><span>Area</span><select name="area">' + D.areas.map(function (a) { return '<option value="' + a.id + '"' + (c && c.area === a.id ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Building and flat</span><input name="address" value="' + (c ? esc(c.address) : '') + '"></label>' +
      '</div><p class="err" id="eErr" role="alert" hidden></p></form>' +
      '<div class="dr-f"><button class="b" id="cls">Close</button><button class="b b-pri" id="sv">Save</button></div>');
    var f = $('#ef');
    var kind = function () { var b = f.querySelector('[name=kind]:checked').value === 'business'; $('#eNameL').textContent = b ? 'Business name' : 'Name'; $('#eContact').hidden = !b; };
    $$('[name=kind]', f).forEach(function (r) { r.addEventListener('change', kind); });
    $('#cls').addEventListener('click', closeDrawer);
    var err = function (m) { $('#eErr').hidden = false; $('#eErr').textContent = m; };
    $('#sv').addEventListener('click', function () {
      var ph = CF.normPhone(f.phone.value), em = f.email.value.trim(), isBiz = f.querySelector('[name=kind]:checked').value === 'business';
      if (!f.name.value.trim() || !CF.validPhone(ph)) { err('Add a name and a 7 digit phone.'); return; }
      if (em && !CF.validEmail(em)) { err('Check the email address, or leave it empty.'); return; }
      CF.api.saveCustomer({ id: c ? c.id : '', name: f.name.value.trim(), phone: ph, email: CF.normEmail(em), area: f.area.value, address: f.address.value.trim(), business: isBiz, contact: isBiz ? f.contact.value.trim() : '' }).then(function (x) {
        load(); toast('Customer saved'); closeDrawer(); location.hash = 'customer/' + x.id; route();
      }, function (x) { err(x && x.code === 'email_taken' ? 'That email belongs to ' + (x.other ? x.other.name : 'another customer') + '.' : CF.problem(x)); });
    });
  }

  /* ---------- global search ---------- */
  var qi = $('#q'), sr = $('#sres');
  qi.addEventListener('input', function () {
    var q = qi.value.trim().toLowerCase(); if (q.length < 2) { sr.hidden = true; return; }
    var cs = db.customers.filter(function (c) { return (c.name + ' ' + c.phone + ' ' + (c.email || '') + ' ' + (c.contact || '')).toLowerCase().indexOf(q) > -1; }).slice(0, 6);
    var bs = db.bookings.filter(function (b) { return b.id.toLowerCase().indexOf(q) > -1; }).slice(-4).reverse();
    sr.innerHTML = cs.map(function (c) { return '<button data-c="' + c.id + '"><span><b>' + esc(c.name) + '</b><br><small>' + c.phone + (c.email ? ' &middot; ' + esc(c.email) : ' &middot; ' + esc(CF.area(c.area).name)) + '</small></span><small>' + (c.business ? 'Business' : 'Customer') + '</small></button>'; }).join('') +
      bs.map(function (b) { return '<button data-b="' + b.id + '"><span><b>' + b.id + '</b><br><small>' + esc(cust(b).name) + ' &middot; ' + CF.fmtDate(b.date) + '</small></span><small>Booking</small></button>'; }).join('') +
      (cs.length + bs.length ? '' : '<p class="none">Nothing found.</p>');
    sr.hidden = false;
  });
  sr.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    sr.hidden = true; qi.value = '';
    if (t.dataset.c) location.hash = 'customer/' + t.dataset.c; else openBooking(t.dataset.b);
  });
  qi.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { var f = sr.querySelector('button'); f && f.focus(); e.preventDefault(); } if (e.key === 'Escape') { sr.hidden = true; } });
  sr.addEventListener('keydown', function (e) {
    var bs = $$('button', sr), i = bs.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' && bs[i + 1]) { bs[i + 1].focus(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { (bs[i - 1] || qi).focus(); e.preventDefault(); }
    if (e.key === 'Escape') { sr.hidden = true; qi.focus(); }
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.search')) sr.hidden = true; });

  CF.ready('staff').then(start, function () { $('#login').hidden = false; $('#loginErr').textContent = 'Could not reach the database. Check the connection.'; $('#loginErr').hidden = false; });
})();
