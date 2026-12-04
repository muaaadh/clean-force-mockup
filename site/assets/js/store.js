/* Clean Force data layer.

   Pages never touch storage directly. They:
     1. wait for   CF.ready(scope)        scope: 'public' | 'book' | 'customer' | 'staff'
     2. read from  CF.db()                a synchronous snapshot { customers, bookings, prices, minutes, gap, blocks, slotFit? }
     3. change data only through CF.api.* and CF.auth.*  (all return Promises)
     4. redraw on  CF.onChange(fn)

   Shapes
     customer  { id, name, email, phone, area, address, business, contact, since, notes }
               business = a company account; then name is the business name and contact the person to ask for
     booking   { id, customerId, service, option, addons[], price, date, slot, area, address, status, team,
                 method, payments[{amt,date,method}], source, created, notes, slip }
     block     { date, slot, note }   slot '' closes the whole day; the public schedule shows it as closed

   Customers sign in with a code sent to their EMAIL (sent by Resend in live mode). The first sign in of a new email
   has no customer yet: CF.auth.verifyCode resolves null and the page asks CF.api.register(...) for the details.

   Two drivers implement the same contract:
     local     (this file)                   demo data in this browser's localStorage, seeded around today
     supabase  (assets/js/store-supabase.js) the live database, loaded when CF_CONFIG.backend = 'supabase'

   Errors reject with an Error whose .code is one of:
     no_customer, bad_code, bad_login, email_taken, exists, prove, weak, sign_in, not_changeable, friday, full, closed, past, invalid, not_found, network */
(function () {
  var D = window.CF_DATA;
  var CONF = window.CF_CONFIG || { backend: 'local' };
  var CF = window.CF = window.CF || {};
  var SCRIPT_BASE = (function () { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^/]*$/, '') : 'assets/js/'; })();

  /* ---------- dates, money, text ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  /* the business runs on Maldives time (UTC+5), whatever the visitor's device says */
  function mvNow() { var d = new Date(); return new Date(d.getTime() + d.getTimezoneOffset() * 60000 + 5 * 3600000); }
  function todayIso() { return iso(mvNow()); }
  function parse(isoStr) { var p = isoStr.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(isoStr, n) { var d = parse(isoStr); d.setDate(d.getDate() + n); return iso(d); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function fmtDate(isoStr, withDay) {
    if (!isoStr) return '';
    var d = parse(isoStr);
    return (withDay ? DAY[d.getDay()] + ' ' : '') + d.getDate() + ' ' + MON[d.getMonth()] + (d.getFullYear() !== mvNow().getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function relDay(isoStr) {
    var t = todayIso();
    if (isoStr === t) return 'Today';
    if (isoStr === addDays(t, 1)) return 'Tomorrow';
    if (isoStr === addDays(t, -1)) return 'Yesterday';
    return fmtDate(isoStr, true);
  }
  function money(n) { return (Math.round(n) || 0).toLocaleString('en-US') + ' MVR'; }
  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }

  CF.iso = iso; CF.today = todayIso; CF.mvNow = mvNow; CF.addDays = addDays; CF.parse = parse;
  CF.fmtDate = fmtDate; CF.relDay = relDay; CF.money = money; CF.pad = pad; CF.err = err;
  CF.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); };

  /* ---------- catalogue lookups (names and images live in data.js) ---------- */
  CF.service = function (id) { return D.services.filter(function (s) { return s.id === id; })[0]; };
  CF.option = function (sid, oid) { var s = CF.service(sid); return s && s.options.concat(s.old || []).filter(function (o) { return o.id === oid; })[0]; };
  CF.sells = function (sid, oid) { var s = CF.service(sid); return !!s && s.options.some(function (o) { return o.id === oid; }); };
  CF.addon = function (id) { return D.addons.concat(D.oldAddons || []).filter(function (a) { return a.id === id; })[0] || { id: id, name: id, price: 0 }; };
  // extras grouped: ['chair','chair','fridge'] -> [{ a: Dining chair, n: 2 }, { a: Inside fridge, n: 1 }]
  CF.addonCounts = function (ids) { var m = {}, order = []; (ids || []).forEach(function (id) { if (!m[id]) { m[id] = 0; order.push(id); } m[id]++; }); return order.map(function (id) { return { a: CF.addon(id), n: m[id] }; }); };
  CF.addonText = function (ids) { return CF.addonCounts(ids).map(function (x) { return x.n > 1 ? x.n + ' ' + x.a.name.toLowerCase() + 's' : x.a.name; }).join(', '); };
  CF.addonsFor = function (sid) { return D.addons.filter(function (a) { return a.for ? a.for.indexOf(sid) > -1 : ['home', 'deep', 'move', 'monthly'].indexOf(sid) > -1; }); };
  CF.area = function (id) { return D.areas.filter(function (a) { return a.id === id; })[0] || { id: id, name: id }; };
  /* crews are for staff only; the public never sees them */
  CF.crews = function (db) { db = db || CF.db(); return (db.teams || D.teams).filter(function (t) { return t.active !== false; }); };
  CF.team = function (id, db) { db = db || CF.db(); return (db.teams || D.teams).filter(function (t) { return t.id === id; })[0]; };
  function hrs(h) { return h.length ? h[0] + ' to ' + h[1] + ' hours' : h === 1 ? '1 hour' : h + ' hours'; }
  CF.hours = function (sid, oid) { var o = CF.option(sid, oid); return o && o.h ? hrs(o.h) : ''; };
  /* how long a job keeps its crew (client, 3 Dec 2026). Minutes per size: the office's own (admin, Prices), else the most hours in data.js.
     After every job the crew has a gap (D.gap, 1 hour) before it can start another. A booking keeps the minutes it was made with. */
  CF.minutes = function (sid, oid, db) {
    db = db || CF.db();
    var m = db.minutes && db.minutes[sid] && db.minutes[sid][oid]; if (m) return m;
    var o = CF.option(sid, oid), h = o && o.h; if (!h) return D.defaultMinutes || 180;
    return Math.round((h.length ? h[h.length - 1] : h) * 60);
  };
  CF.gap = function (db) { db = db || CF.db(); return db.gap != null ? db.gap : D.gap != null ? D.gap : 60; };
  CF.bookingMinutes = function (b, db) { return b && (b.minutes || CF.minutes(b.service, b.option, db)) || D.defaultMinutes || 180; };
  CF.toMin = function (s) { var p = String(s || '').split(':'); return (+p[0] || 0) * 60 + (+p[1] || 0); };
  CF.fromMin = function (m) { return pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60); };
  CF.durText = function (m) { var h = Math.floor(m / 60), r = m % 60; return (h ? h + (h === 1 ? ' hour' : ' hours') : '') + (h && r ? ' ' : '') + (r ? r + ' min' : ''); };
  // a start time and, when the job is known, when it ends: '09:00' -> '09:00 \u2013 12:00'
  CF.slotEnd = function (s, min) { return CF.fromMin(CF.toMin(s) + (min || (D.slotHours || 2) * 60)); };
  CF.slotLabel = function (s, min) { return s ? (min ? s + ' \u2013 ' + CF.slotEnd(s, min) : s) : ''; };
  CF.bookingTime = function (b, db) { return CF.slotLabel(b.slot, CF.bookingMinutes(b, db)); };
  CF.hoursRange = function (sid) { var h = [].concat.apply([], CF.service(sid).options.map(function (o) { return o.h; })), a = Math.min.apply(null, h), b = Math.max.apply(null, h); return a === b ? hrs(a) : a + ' to ' + b + ' hours'; };
  /* what a customer sees: Booked, Confirmed and paid, We clean */
  CF.STAGES = ['Booked', 'Confirmed and paid', 'We clean'];
  CF.stage = function (b) { return b.status === 'booked' ? 0 : b.status === 'confirmed' ? 1 : 2; };
  CF.stageName = function (b) { return b.status === 'cancelled' ? 'Cancelled' : { booked: 'Booked, waiting for payment', confirmed: 'Confirmed and paid', onway: 'On the way', cleaning: 'Cleaning now', done: 'Done' }[b.status]; };
  CF.statusName = function (id) { var s = D.statuses.filter(function (x) { return x.id === id; })[0]; return s ? s.name : id; };
  CF.normPhone = function (p) { return String(p || '').replace(/\D/g, '').replace(/^960(?=\d{7}$)/, '').slice(-7); };
  CF.validPhone = function (p) { return /^[3-9]\d{6}$/.test(CF.normPhone(p)); };
  CF.normEmail = function (e) { return String(e || '').trim().toLowerCase(); };
  CF.validEmail = function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(CF.normEmail(e)); };

  /* ---------- reads over the snapshot ---------- */
  CF.price = function (sid, oid, db) {
    db = db || CF.db();
    var p = db.prices && db.prices[sid] && db.prices[sid][oid];
    if (p != null) return p;
    var o = CF.option(sid, oid); return o ? o.price : 0;
  };
  CF.fromPrice = function (sid, db) {
    var s = CF.service(sid); db = db || CF.db();
    var p = s.options.map(function (o) { return CF.price(sid, o.id, db); }).filter(Boolean); return p.length ? Math.min.apply(null, p) : 0; // 0 = not priced yet
  };
  /* the sizes a customer can book: those with a price */
  CF.priced = function (sid, db) { db = db || CF.db(); return CF.service(sid).options.filter(function (o) { return CF.price(sid, o.id, db); }); };
  /* bank details come from the database in live mode; until the office has set them nothing is shown */
  CF.hasBank = function () { return !!(D.bank && D.bank.account); };
  CF.bankLater = 'We send you our bank details once we have your request.';
  /* priced services first, the ones to ask about last */
  CF.catalogue = function (db) { return D.services.filter(function (s) { return CF.fromPrice(s.id, db); }).concat(D.services.filter(function (s) { return !CF.fromPrice(s.id, db); })); };
  CF.ask = 'Ask for a price';
  CF.priceText = function (n) { return n ? money(n) : CF.ask; };
  CF.askHref = function (what) { return 'https://wa.me/' + D.phoneIntl + '?text=' + encodeURIComponent('Hi Clean Force, what is the price for ' + what + '?'); };
  CF.quote = function (sid, oid, addons, db) {
    db = db || CF.db();
    return CF.price(sid, oid, db) + (addons || []).reduce(function (t, a) { return t + CF.addon(a).price; }, 0);
  };
  CF.customerByPhone = function (phone, db) { db = db || CF.db(); var p = CF.normPhone(phone); return db.customers.filter(function (c) { return c.phone === p; })[0]; };
  CF.customerByEmail = function (email, db) { db = db || CF.db(); var e = CF.normEmail(email); return e ? db.customers.filter(function (c) { return c.email === e; })[0] : undefined; };
  /* who a staff booking is for: that email, else that phone. Two people may share a phone, so a different email with a
     different name is someone else; with no email the name picks the right one. Same rule as create_booking() */
  CF.staffMatch = function (v, db) {
    db = db || CF.db();
    var byEmail = CF.customerByEmail(v.email, db); if (byEmail) return byEmail;
    var p = CF.normPhone(v.phone), em = CF.normEmail(v.email), nm = String(v.name || '').trim().toLowerCase();
    var same = function (c) { return c.name.trim().toLowerCase() === nm; };
    var hits = db.customers.filter(function (c) { return c.phone === p && !c.login && (!em || !c.email || same(c)); }); // a login's phone is whatever its owner typed: match those by email
    return hits.filter(same)[0] || hits[0];
  };
  CF.customer = function (id, db) { db = db || CF.db(); return db.customers.filter(function (c) { return c.id === id; })[0]; };
  CF.normId = function (id) { id = String(id || '').toUpperCase().replace(/\s/g, ''); if (/^\d+$/.test(id)) id = 'CF-' + id; if (/^CF\d+$/.test(id)) id = 'CF-' + id.slice(2); return id; };
  CF.booking = function (id, db) { db = db || CF.db(); id = CF.normId(id); return db.bookings.filter(function (b) { return b.id === id; })[0]; };
  CF.paid = function (b) { return (b.payments || []).reduce(function (t, p) { return t + p.amt; }, 0); };
  CF.due = function (b) { return b.status === 'cancelled' ? 0 : Math.max(0, b.price - CF.paid(b)); };
  CF.bookingsOf = function (cid, db) { db = db || CF.db(); return db.bookings.filter(function (b) { return b.customerId === cid; }); };
  CF.changeable = function (b) { return b.date > todayIso() && (b.status === 'booked' || b.status === 'confirmed'); };

  /* the office can close a whole day or one slot (holidays, training); the schedule shows it as closed */
  CF.blocked = function (date, slot, db) {
    db = db || CF.db();
    return (db.blocks || []).filter(function (x) { return x.date === date && (!x.slot || x.slot === slot); })[0] || null;
  };
  CF.dayClosed = function (date, db) { db = db || CF.db(); return (db.blocks || []).some(function (x) { return x.date === date && !x.slot; }); };

  /* free times (client, 3 Dec 2026): a job keeps a crew from its start until its minutes and the gap have passed.
     A job of m minutes can start at a time when, over that whole stretch, fewer jobs than active crews are running.
     Requests still waiting for approval count. CF.slotFit gives the longest job that fits (720 = no limit); the database
     has the same rule (slot_fit) and checks again when a booking is made or moved.
     Staff and demo snapshots hold every booking; the public snapshot only holds slotFit from the database (slot_full). */
  CF.slotFit = function (date, slot, selfId, db) {
    db = db || CF.db();
    if (db.slotFit) { // public and customer pages
      var f = db.slotFit[date + ' ' + slot];
      return f == null ? 720 : f; // a customer moving a booking first asks for times without it (CF.api.freeTimes)
    }
    var gap = CF.gap(db), cap = CF.crews(db).length, t = CF.toMin(slot);
    var iv = db.bookings.filter(function (b) { return b.date === date && b.status !== 'cancelled' && b.id !== selfId; })
      .map(function (b) { var a = CF.toMin(b.slot); return [a, a + CF.bookingMinutes(b, db) + gap]; });
    var pts = [t].concat(iv.map(function (x) { return x[0]; }).filter(function (a) { return a > t; })).sort(function (x, y) { return x - y; });
    for (var i = 0; i < pts.length; i++) {
      var n = iv.filter(function (x) { return x[0] <= pts[i] && pts[i] < x[1]; }).length;
      if (n >= cap) return Math.max(0, pts[i] - t - gap);
    }
    return 720;
  };
  CF.isFriday = function (date) { return parse(date).getDay() === 5; };
  /* why a job of `min` minutes cannot start then ('' = it can). Without min: a clean of D.defaultMinutes */
  CF.slotProblem = function (date, slot, selfId, db, min) {
    if (CF.isFriday(date) && slot < D.fridayFrom) return 'friday';
    if (CF.blocked(date, slot, db)) return 'closed';
    if ((min || D.defaultMinutes || 180) > CF.slotFit(date, slot, selfId, db)) return 'full';
    return '';
  };
  /* staff: the crew's other jobs that meet this one (its time and the gap, either way) */
  CF.crewClash = function (b, db, date, slot) {
    db = db || CF.db(); date = date || b.date; slot = slot || b.slot;
    if (!b.team) return [];
    var gap = CF.gap(db), a = CF.toMin(slot), e = a + CF.bookingMinutes(b, db) + gap;
    return db.bookings.filter(function (x) {
      if (x.id === b.id || x.team !== b.team || x.date !== date || x.status === 'cancelled') return false;
      var xa = CF.toMin(x.slot), xe = xa + CF.bookingMinutes(x, db) + gap;
      return xa < e && a < xe;
    });
  };
  /* quotes and invoices: a total, and what is needed before one can be saved */
  CF.docTotal = function (d) { return Math.max(0, (d.items || []).reduce(function (t, i) { return t + Math.round(i.q * i.p); }, 0) - (d.discount || 0)); };
  CF.cleanDoc = function (d) { return !!(d && d.name && d.date && d.due && d.items && d.items.length && d.items.every(function (i) { return i.d && i.q > 0 && i.p >= 0; })); };
  CF.newTeamId = function (db) { var n = 2; while ((db.teams || []).some(function (t) { return t.id === 'T' + n; })) n++; return 'T' + n; };
  CF.problemText = {
    friday: D.fridayFrom >= '24:00' ? 'We are closed on Fridays. Pick another day.' : 'Friday visits start at ' + D.fridayFrom + '.', full: 'That time is full. Pick another.', closed: 'We are closed then. Pick another time.', past: 'Pick a day from tomorrow.',
    not_changeable: 'This visit can no longer be changed online. Call ' + D.phone + '.', network: 'No connection. Try again.', invalid: 'Check the details and try again.',
    no_customer: 'No account with this email yet.', bad_code: 'That code is not right, or it has expired.', bad_login: 'Wrong email or password.', exists: 'This email already has an account. Sign in instead.', prove: 'This email already has bookings. Add one of your booking numbers and the phone on it.', weak: 'Pick a stronger password, at least 10 characters.', sign_in: 'This email has an account. Sign in to book with it.', send_failed: 'We could not email a code. Sign in with your password, or WhatsApp ' + D.phone + '.', email_taken: 'That email belongs to another customer.', not_found: 'Not found.',
    slow: 'Too many tries. Wait an hour and try again, or WhatsApp ' + D.phone + '.', too_many: 'You have 3 requests waiting for us to confirm. To book more, call or WhatsApp ' + D.phone + '.', slip_file: 'Upload a photo or a PDF of the slip, up to 10 MB.', same_pw: 'That is the current password. Pick a new one.'
  };
  CF.problem = function (e) { return (e && CF.problemText[e.code]) || 'Something went wrong. Try again.'; };

  CF.photoPair = function (sid, id) {
    var map = { home: 'living', deep: 'kitchen', move: 'bedroom', sofa: 'sofa', bath: 'bathroom', monthly: 'living', office: 'living' };
    var k = map[sid] || 'living';
    if (sid === 'deep' && id && +id.slice(-1) % 2) k = 'bathroom';
    return { before: 'ba/' + k + '-before.jpg', after: 'ba/' + k + '-after.jpg' };
  };

  /* =====================================================================
     LOCAL DRIVER: demo data in localStorage
     ===================================================================== */
  var KEY = 'cleanforce.demo.v8', SKEY = 'cleanforce.session.v5', AKEY = 'cleanforce.admin';
  var mem = null, lastRaw = null, lastDb = null;

  function readRaw() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function read() {
    var raw = readRaw();
    if (raw == null) return mem;
    if (raw === lastRaw) return lastDb;
    try { lastDb = JSON.parse(raw); lastRaw = raw; } catch (e) { lastDb = null; }
    return lastDb;
  }
  function write(db) {
    mem = db;
    try { var raw = JSON.stringify(db); localStorage.setItem(KEY, raw); lastRaw = raw; lastDb = db; } catch (e) { /* private mode: memory only */ }
  }

  function rng(seed) { return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }
  var FIRST_F = ['Aishath', 'Fathimath', 'Mariyam', 'Aminath', 'Hawwa', 'Khadheeja', 'Shifa', 'Nasha', 'Zoona', 'Liusha', 'Shaheema', 'Raufa'];
  var FIRST_M = ['Mohamed', 'Ahmed', 'Ibrahim', 'Hussain', 'Ali', 'Hassan', 'Abdulla', 'Ismail', 'Yoosuf', 'Moosa', 'Shiyam', 'Naseem'];
  var LAST = ['Rasheed', 'Naseer', 'Shareef', 'Waheed', 'Zahir', 'Faisal', 'Latheef', 'Manik', 'Saeed', 'Areef', 'Nashid', 'Didi', 'Hameed', 'Rifau'];
  var BIZ = ['Sea Breeze Inn', 'Coral Point Office', 'Lagoon Suites Guesthouse', 'Boduthakurufaanu Clinic', 'Islandia Travel', 'Ocean Reef Apartments'];
  function address(area, r) {
    var n = function (a, b) { return a + Math.floor(r() * (b - a + 1)); };
    switch (area) {
      case 'hulhumale2': return 'Hiya Tower ' + n(1, 16) + ', Flat ' + pad(n(2, 25)) + '-' + pad(n(1, 8));
      case 'hulhumale': return r() < .5 ? 'Lot ' + n(10050, 11990) + ', ' + ['Nirolhu Magu', 'Kaani Magu', 'Huvandhumaa Hingun', 'Dhoshimeyna Goalhi'][n(0, 3)] : 'Fahi Dhiriulhun, Block ' + n(1, 12) + ', Flat ' + n(101, 1204);
      case 'vilimale': return 'Vilimalé, ' + ['Rehendhi', 'Saima', 'Mariyam Villa', 'Fehi Villa', 'Ujaalaa'][n(0, 4)] + ' ' + n(1, 9) + 'F';
      default: return ['H. ', 'M. ', 'Ma. ', 'G. '][n(0, 3)] + ['Sea View', 'Javaahiru Villa', 'Fenfiyaz', 'Thaazaa', 'Kanmathee', 'Dhonveli', 'Maagiri', 'Anbaree'][n(0, 7)] + ', ' + (function (f) { return f + (f === 2 ? 'nd' : f === 3 ? 'rd' : 'th'); })(n(2, 9)) + ' floor';
    }
  }

  /* deterministic demo data around "today"; tools/export-seed.mjs reuses it for the database seed */
  function seed(today, hourNow) {
    var r = rng(78016);
    var pick = function (a) { return a[Math.floor(r() * a.length)]; };
    today = today || todayIso();
    if (hourNow == null) hourNow = mvNow().getHours() + mvNow().getMinutes() / 60;
    var customers = [];
    var areaW = ['hulhumale2', 'hulhumale2', 'hulhumale2', 'hulhumale', 'hulhumale', 'male', 'male', 'vilimale'];
    for (var i = 0; i < 62; i++) {
      var isBiz = i % 13 === 7, female = r() < .55, area = pick(areaW);
      customers.push({
        id: 'C' + (100 + i),
        name: isBiz ? BIZ[(i / 13 | 0) % BIZ.length] : (female ? pick(FIRST_F) : pick(FIRST_M)) + ' ' + pick(LAST),
        phone: String(pick([7, 9])) + String(Math.floor(100000 + r() * 899999)),
        area: area, address: address(area, r), business: isBiz,
        since: addDays(today, -Math.floor(20 + r() * 260)), notes: ''
      });
    }
    customers[0].name = 'Aishath Shifa'; customers[0].phone = '7771234'; customers[0].area = 'hulhumale2'; customers[0].address = 'Hiya Tower 7, Flat 12-04';
    customers[0].notes = 'Has a cat. Keys with the guard if not home.';
    // sample emails on the reserved example.com domain, so nothing can ever reach a real inbox
    var seen = {};
    customers.forEach(function (c, k) {
      var base = c.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.');
      if (seen[base]) base += k; seen[base] = 1;
      c.email = (c.business ? 'office.' : '') + base + '@example.com';
      c.contact = c.business ? (k % 2 ? FIRST_F[k % FIRST_F.length] : FIRST_M[k % FIRST_M.length]) : '';
    });
    customers[0].email = 'aishath@example.com';

    var day9 = addDays(today, parse(addDays(today, 9)).getDay() === 5 ? 10 : 9);
    var blocks = [{ date: addDays(today, 4), slot: '16:00', note: 'Team meeting' }, { date: day9, slot: '', note: 'Team training day' }];
    var used = {}; // jobs per day and slot, so the sample data never books more crews than there are
    function slotOk(date, sl) {
      if (parse(date).getDay() === 5 && sl < D.fridayFrom) return false;
      if (blocks.some(function (x) { return x.date === date && (!x.slot || x.slot === sl); })) return false;
      return (used[date + ' ' + sl] || 0) < D.teams.length;
    }
    var bookings = [];
    var weights = { home: 5, deep: 3, move: 1, sofa: 2, bath: 2, monthly: 1, office: 1 };
    var svcBag = [];
    D.services.filter(function (s) { return s.options[0].price; }).forEach(function (s) { for (var k = 0; k < (weights[s.id] || 1); k++) svcBag.push(s); });

    function make(c, date, forceStatus) {
      var s = c.business ? D.services.filter(function (x) { return x.id === 'office' || x.id === 'deep'; })[r() < .7 ? 0 : 1] : pick(svcBag);
      var o = pick(s.options), adds = [];
      var gen = D.addons.filter(function (a) { return !a.for; }); // extras for every service only (keeps the sample data as it was)
      if (gen.length && !c.business && r() < .3) adds.push(pick(gen).id);
      var price = o.price + adds.reduce(function (t, a) { return t + CF.addon(a).price; }, 0);
      var past = date < today, isToday = date === today;
      var slot = pick(D.slots);
      if (!slotOk(date, slot)) { slot = D.slots.filter(function (x) { return slotOk(date, x); })[0]; if (!slot) return null; }
      used[date + ' ' + slot] = (used[date + ' ' + slot] || 0) + 1;
      var slotH = +slot.slice(0, 2) + +slot.slice(3) / 60;
      var todaySt = slotH + 3 <= hourNow ? 'done' : slotH <= hourNow ? 'cleaning' : slotH - 1 <= hourNow ? 'onway' : 'confirmed';
      var status = forceStatus || (past ? (r() < .06 ? 'cancelled' : 'done') : isToday ? todaySt : (r() < .7 ? 'confirmed' : 'booked'));
      var method = r() < .55 ? 'transfer' : 'cash', payments = [], old = date < addDays(today, -21);
      if (status !== 'booked' && status !== 'cancelled') payments.push({ amt: price, date: addDays(date, -1) > today ? addDays(today, -Math.floor(r() * 5)) : addDays(date, -1), method: method });
      return {
        id: '', customerId: c.id, service: s.id, option: o.id, addons: adds, price: price,
        date: date, slot: slot, area: c.area, address: c.address,
        status: status, team: status === 'cancelled' ? '' : pick(D.teams).id,
        method: method, payments: payments, source: pick(['web', 'web', 'web', 'phone', 'whatsapp']),
        created: addDays(date, -Math.floor(1 + r() * 6)), notes: '', slip: false
      };
    }
    for (var d = -150; d <= 12; d++) {
      var date = addDays(today, d), dow = parse(date).getDay();
      var base = d < -100 ? 1.2 : d < -50 ? 2 : 2.8;
      if (dow === 5) base *= .45;
      var n = Math.max(0, Math.round(base + (r() - .5) * 2.4));
      if (d > 0) n = Math.max(0, Math.round((n + 1) * (1 - d / 15))); // the next days are busy, so the schedule shows booked times
      var pool = customers.slice(0, Math.min(customers.length, Math.round(26 + (d + 150) / 155 * 36)));
      for (var j = 0; j < n; j++) { var mk = make(pick(pool), date); if (mk) bookings.push(mk); }
    }
    var me = customers[0];
    [-96, -64, -35, -8].forEach(function (off) { var mk = make(me, addDays(today, off), 'done'); if (mk) bookings.push(mk); });
    var up = make(me, addDays(today, 3), 'confirmed') || make(me, addDays(today, 5), 'confirmed');
    if (up) { up.service = 'deep'; up.option = '2br'; up.price = 1100; up.addons = []; up.payments = [{ amt: 1100, date: today, method: 'transfer' }]; bookings.push(up); }

    bookings.sort(function (a, b) { return (a.date + a.slot).localeCompare(b.date + b.slot); });
    var first = {};
    bookings.forEach(function (b) { if (!first[b.customerId]) first[b.customerId] = b.created; });
    customers.forEach(function (c) { if (first[c.id]) c.since = addDays(first[c.id], -Math.floor(r() * 3)); });
    bookings.forEach(function (b, k) { b.id = 'CF-' + (1001 + k); });
    bookings.forEach(function (b) { if (b.customerId === me.id && b.status === 'done') b.payments = [{ amt: b.price, date: b.date, method: 'transfer' }]; });
    // expenses: monthly salaries and rent, weekly supplies, transport and fuel
    var expenses = [], eid = 1;
    function spend(date, category, vendor, amt, method) { if (date <= today) expenses.push({ id: String(eid++), date: date, category: category, vendor: vendor, note: '', amt: amt, method: method }); }
    for (var e = -150; e <= 0; e++) {
      var ed = addDays(today, e), dom = +ed.slice(8);
      if (dom === 1) { spend(ed, 'Salaries', 'Crew salaries', 14000, 'transfer'); spend(ed, 'Rent', 'Store room', 3500, 'transfer'); }
      if (dom === 5) spend(ed, 'Utilities', 'STELCO and internet', 850, 'transfer');
      if (e % 7 === 0) spend(ed, 'Supplies', 'Cleaning products', 420 + (e * -13) % 260, 'cash');
      if (e % 5 === 0) spend(ed, 'Transport', 'Ferry and fuel', 150 + (e * -7) % 90, 'cash');
    }
    function item(b) { return [{ d: CF.service(b.service).name + ', ' + CF.option(b.service, b.option).name, q: 1, p: b.price }]; }
    function docFor(b, id, kind, status) { var c = customers.filter(function (x) { return x.id === b.customerId; })[0]; return { id: id, kind: kind, customerId: c.id, bookingId: kind === 'invoice' ? b.id : '', name: c.name, email: c.email, phone: c.phone, address: b.address, date: addDays(today, -3), due: addDays(today, 11), items: item(b), discount: 0, notes: '', status: status, paidOn: '', method: '' }; }
    var doneB = bookings.filter(function (b) { return b.status === 'done'; }).slice(-2), docs = [];
    if (doneB.length === 2) docs = [docFor(doneB[0], 'Q-1001', 'quote', 'sent'), docFor(doneB[1], 'INV-1001', 'invoice', 'unpaid')];
    return { v: 8, created: today, teams: D.teams.map(function (t) { return { id: t.id, name: t.name, members: t.members, active: true }; }), docs: docs, expenses: expenses, nextQuote: 1002, nextInvoice: 1002, nextExpense: eid, customers: customers, bookings: bookings, prices: {}, blocks: blocks, nextCustomer: 100 + customers.length, nextBooking: 1001 + bookings.length };
  }
  CF._seed = seed;

  function localDb() {
    var db = read();
    if (!db || db.v !== 8) { db = seed(); write(db); return db; }
    var t = todayIso();
    if (db.created !== t) { // demo data moves forward with the calendar so "today" always has jobs
      var n = Math.round((parse(t) - parse(db.created)) / 86400000);
      if (n) {
        db.bookings.forEach(function (b) { b.date = addDays(b.date, n); b.created = addDays(b.created, n); (b.payments || []).forEach(function (p) { p.date = addDays(p.date, n); }); });
        db.customers.forEach(function (c) { c.since = addDays(c.since, n); });
        (db.blocks || []).forEach(function (x) { x.date = addDays(x.date, n); });
        (db.expenses || []).forEach(function (x) { x.date = addDays(x.date, n); });
        (db.docs || []).forEach(function (x) { x.date = addDays(x.date, n); x.due = addDays(x.due, n); if (x.paidOn) x.paidOn = addDays(x.paidOn, n); });
      }
      db.created = t; write(db);
    }
    return db;
  }
  /* every write re-reads storage first, so two open tabs never overwrite each other */
  function mutate(fn) {
    return new Promise(function (resolve, reject) {
      try { var db = localDb(), out = fn(db); write(db); resolve(out); } catch (e) { reject(e); }
    });
  }
  function getS(store, k) { try { return JSON.parse(store.getItem(k) || 'null'); } catch (e) { return null; } }
  function setS(store, k, v) { try { v == null ? store.removeItem(k) : store.setItem(k, JSON.stringify(v)); } catch (e) { } }
  /* Which customer a booking belongs to:
       signed-in customer   their own account
       website, signed out  the account with that email, else a new one. Details of an existing account are never
                            changed, only blanks are filled (anyone can type an email)
       staff                the customer with that email, else that phone, else a new one; staff may update details */
  function newCustomer(db, input) {
    var c = { id: 'C' + (db.nextCustomer++), name: input.name, email: CF.normEmail(input.email), phone: CF.normPhone(input.phone), area: input.area || 'hulhumale',
      address: input.address || '', business: !!input.business, contact: input.contact || '', since: todayIso(), notes: '' };
    db.customers.push(c); return c;
  }
  function findOrCreateCustomer(db, input, isStaff) {
    var c = isStaff ? CF.staffMatch(input, db) : (customerNow(db) || CF.customerByEmail(input.email, db));
    if (!c) return newCustomer(db, input);
    var fill = function (k, v) { if (v !== undefined && v !== '' && (isStaff || !c[k])) c[k] = v; };
    fill('name', input.name); fill('phone', CF.normPhone(input.phone)); fill('contact', input.contact);
    if (input.address && (isStaff || !c.address)) { c.address = input.address; c.area = input.area; }
    if (input.email && !c.email && !CF.customerByEmail(input.email, db)) c.email = CF.normEmail(input.email);
    return c;
  }
  function staffNow() { return getS(sessionStorage, AKEY); }
  function sessionEmail() { var s = getS(localStorage, SKEY); return s ? s.email : ''; }
  function customerNow(db) { var e = sessionEmail(); return e ? CF.customerByEmail(e, db || localDb()) || null : null; }

  var local = {
    name: 'local',
    ready: function () { localDb(); return Promise.resolve(); },
    db: localDb,
    createBooking: function (input) {
      return mutate(function (db) {
        var isStaff = !!staffNow() && input.byStaff;
        if (!CF.validPhone(input.phone) || !input.name || !input.address || !CF.option(input.service, input.option) || !input.date || D.slots.indexOf(input.slot) < 0) throw err('invalid');
        if (!isStaff && !customerNow(db)) throw err('sign_in'); // customers sign in to book
        if (!isStaff && (!CF.sells(input.service, input.option) || !CF.price(input.service, input.option, db))) throw err('invalid');
        if (isStaff && input.email && !CF.validEmail(input.email)) throw err('invalid');
        if (!isStaff) {
          if (input.date <= todayIso() || input.date > addDays(todayIso(), D.bookAhead)) throw err('past');
          var why = CF.slotProblem(input.date, input.slot, null, db, CF.minutes(input.service, input.option, db)); if (why) throw err(why);
        }
        var c = findOrCreateCustomer(db, input, isStaff);
        var b = {
          id: 'CF-' + (db.nextBooking++), customerId: c.id, service: input.service, option: input.option, addons: input.addons || [],
          price: isStaff && input.price != null && input.price !== '' ? Math.max(0, Math.round(+input.price)) : CF.quote(input.service, input.option, input.addons, db),
          date: input.date, slot: input.slot, minutes: CF.minutes(input.service, input.option, db), area: input.area, address: input.address,
          status: isStaff && input.paid ? 'confirmed' : 'booked', team: isStaff ? input.team || '' : '', method: input.method === 'transfer' ? 'transfer' : 'cash', payments: [],
          source: isStaff ? input.source || 'phone' : 'web', created: todayIso(), notes: input.notes || '', slip: !!input.slip
        };
        if (b.status === 'confirmed' && b.price) b.payments.push({ amt: b.price, date: todayIso(), method: b.method });
        db.bookings.push(b);
        return b;
      });
    },
    updateBooking: function (id, patch) {
      return mutate(function (db) {
        var b = CF.booking(id, db); if (!b) throw err('not_found');
        var was = b.status;
        ['status', 'team', 'date', 'slot', 'notes', 'method', 'price'].forEach(function (k) { if (patch[k] !== undefined) b[k] = k === 'price' ? Math.max(0, Math.round(+patch[k] || 0)) : patch[k]; });
        if (b.status === 'cancelled') b.team = '';
        // confirmed means paid: moving a booking on records what is left to pay
        if (patch.status && b.status !== was && ['confirmed', 'onway', 'cleaning', 'done'].indexOf(b.status) > -1 && CF.due(b)) b.payments.push({ amt: CF.due(b), date: todayIso(), method: b.method });
        return b;
      });
    },
    addPayment: function (id, p) {
      return mutate(function (db) {
        var b = CF.booking(id, db); if (!b) throw err('not_found');
        var amt = Math.min(CF.due(b), Math.max(0, Math.round(+p.amt || 0))); if (!amt) throw err('invalid');
        b.payments.push({ amt: amt, date: todayIso(), method: p.method === 'transfer' ? 'transfer' : 'cash' });
        if (p.method) b.method = p.method;
        if (b.status === 'booked' && !CF.due(b)) b.status = 'confirmed'; // paid in full confirms the request
        return b;
      });
    },
    saveCustomer: function (c) {
      return mutate(function (db) {
        var ph = CF.normPhone(c.phone), em = CF.normEmail(c.email);
        if (!c.name || !CF.validPhone(ph) || (em && !CF.validEmail(em))) throw err('invalid');
        var other = em ? CF.customerByEmail(em, db) : null;
        if (other && other.id !== c.id) { var e = err('email_taken'); e.other = other; throw e; }
        var x = c.id ? CF.customer(c.id, db) : null;
        if (!x) { x = { id: 'C' + (db.nextCustomer++), since: todayIso(), notes: '', area: 'hulhumale', address: '', business: false, contact: '', email: '' }; db.customers.push(x); }
        ['name', 'area', 'address', 'business', 'contact', 'notes'].forEach(function (k) { if (c[k] !== undefined) x[k] = c[k]; });
        x.phone = ph; if (c.email !== undefined) x.email = em;
        return x;
      });
    },
    setPrices: function (map) { return mutate(function (db) { db.prices = map || {}; return db.prices; }); },
    setDurations: function (map, gap) { return mutate(function (db) { db.minutes = map || {}; if (gap != null) db.gap = gap; return db.minutes; }); },
    freeTimes: function () { return Promise.resolve(); }, // the demo works free times out from every booking
    /* a refund or a mistake: takes the payments off a booking */
    clearPayments: function (id) { return mutate(function (db) { var b = CF.booking(id, db); if (!staffNow() || !b) throw err('not_found'); b.payments = []; return b; }); },
    saveTeam: function (t) {
      return mutate(function (db) {
        if (!staffNow()) throw err('not_found'); if (!t.name) throw err('invalid');
        if (t.active === false && !db.teams.some(function (x) { return x.id !== t.id && x.active; })) throw err('invalid');
        var x = t.id ? db.teams.filter(function (y) { return y.id === t.id; })[0] : null;
        if (!x) { x = { id: CF.newTeamId(db) }; db.teams.push(x); }
        x.name = t.name; x.members = t.members || ''; x.active = t.active !== false;
        return x;
      });
    },
    /* staff close or reopen a whole day (slot '') or one slot */
    setBlock: function (date, slot, closed, note) {
      return mutate(function (db) {
        if (!staffNow()) throw err('not_found');
        db.blocks = (db.blocks || []).filter(function (x) { return !(x.date === date && x.slot === slot); });
        if (closed) db.blocks.push({ date: date, slot: slot, note: note });
        db.blocks.sort(function (a, b) { return (a.date + a.slot).localeCompare(b.date + b.slot); });
        return db.blocks;
      });
    },
    /* staff: quotes and invoices. doc.id '' makes a new one with the next number */
    saveDoc: function (d) {
      return mutate(function (db) {
        if (!staffNow()) throw err('not_found');
        if (!CF.cleanDoc(d)) throw err('invalid');
        if (d.kind === 'invoice' && d.bookingId && d.status !== 'void' && db.docs.some(function (x) { return x.kind === 'invoice' && x.bookingId === d.bookingId && x.status !== 'void' && x.id !== d.id; })) throw err('invalid');
        var x = d.id ? db.docs.filter(function (y) { return y.id === d.id; })[0] : null;
        if (d.id && !x) throw err('not_found');
        if (!x) { x = { id: d.kind === 'quote' ? 'Q-' + (db.nextQuote++) : 'INV-' + (db.nextInvoice++) }; db.docs.push(x); }
        var keep = x.id; for (var k in d) x[k] = d[k]; x.id = keep;
        return x;
      });
    },
    saveExpense: function (v) {
      return mutate(function (db) {
        if (!staffNow()) throw err('not_found');
        var amt = Math.round(+v.amt || 0); if (!v.date || !v.category || amt <= 0) throw err('invalid');
        var x = v.id ? db.expenses.filter(function (y) { return y.id === v.id; })[0] : null;
        if (v.id && !x) throw err('not_found');
        if (!x) { x = { id: String(db.nextExpense++) }; db.expenses.push(x); }
        x.date = v.date; x.category = v.category; x.vendor = v.vendor || ''; x.note = v.note || ''; x.amt = amt; x.method = v.method === 'transfer' ? 'transfer' : 'cash';
        return x;
      });
    },
    deleteExpense: function (id) { return mutate(function (db) { if (!staffNow()) throw err('not_found'); db.expenses = db.expenses.filter(function (x) { return x.id !== id; }); return id; }); },
    reset: function () { write(seed()); return Promise.resolve(); },
    /* booking number + the phone or the email it was booked with */
    track: function (id, contact) {
      var db = localDb(), b = CF.booking(id, db);
      if (!b) return Promise.resolve(null);
      var c = CF.customer(b.customerId, db), k = String(contact || '').trim();
      var ok = c && (k.indexOf('@') > -1 ? !!c.email && c.email === CF.normEmail(k) : CF.validPhone(k) && c.phone === CF.normPhone(k));
      return Promise.resolve(ok ? { booking: b, customer: { name: c.name } } : null);
    },

    /* customer self-service */
    saveMyDetails: function (v) {
      return mutate(function (db) {
        var c = customerNow(db); if (!c) throw err('no_customer');
        if (v.phone && !CF.validPhone(v.phone)) throw err('invalid');
        if (v.name) c.name = v.name; if (v.area) c.area = v.area; if (v.address) c.address = v.address;
        if (v.phone) c.phone = CF.normPhone(v.phone); if (v.contact !== undefined) c.contact = v.contact;
        return c;
      });
    },
    /* the first sign in of a new email: the customer says who they are */
    register: function (v) {
      return mutate(function (db) {
        var e = sessionEmail(); if (!e) throw err('no_customer');
        var have = CF.customerByEmail(e, db); if (have) return have;
        if (!v.name || !CF.validPhone(v.phone)) throw err('invalid');
        return newCustomer(db, { name: v.name, email: e, phone: v.phone, area: v.area, address: v.address, business: !!v.business, contact: v.contact });
      });
    },
    /* a transfer slip for one of my bookings */
    uploadMySlip: function (id, file) {
      return mutate(function (db) {
        var c = customerNow(db), b = CF.booking(id, db);
        if (!c || !b || b.customerId !== c.id) throw err('not_found');
        if (!file) throw err('invalid');
        b.slip = true; b.notes = (b.notes ? b.notes + ' ' : '') + 'Slip uploaded online ' + fmtDate(todayIso()) + '.';
        return b;
      });
    },
    cancelMine: function (id) {
      return mutate(function (db) {
        var c = customerNow(db), b = CF.booking(id, db);
        if (!c || !b || b.customerId !== c.id) throw err('not_found');
        if (!CF.changeable(b)) throw err('not_changeable');
        b.status = 'cancelled'; b.team = ''; b.notes = (b.notes ? b.notes + ' ' : '') + 'Cancelled by customer online.';
        return b;
      });
    },
    moveMine: function (id, date, slot) {
      return mutate(function (db) {
        var c = customerNow(db), b = CF.booking(id, db);
        if (!c || !b || b.customerId !== c.id) throw err('not_found');
        if (!CF.changeable(b)) throw err('not_changeable');
        if (b.date === date && b.slot === slot) return b;
        if (date <= todayIso() || date > addDays(todayIso(), D.bookAhead)) throw err('past');
        var why = CF.slotProblem(date, slot, b.id, db, CF.bookingMinutes(b, db)); if (why) throw err(why);
        b.date = date; b.slot = slot; b.team = ''; // a paid visit stays confirmed; the crew may be busy at the new time
        return b;
      });
    },

    /* auth: the demo code is 1234 for any email; admin is admin / cleanforce.
       opts.create lets an email with no account through (sign up) */
    sendCode: function (email, opts) {
      if (!CF.validEmail(email)) return Promise.reject(err('invalid'));
      return CF.customerByEmail(email, localDb()) || opts.create ? Promise.resolve() : Promise.reject(err('no_customer'));
    },
    verifyCode: function (email, code) {
      if (String(code).trim() !== '1234') return Promise.reject(err('bad_code'));
      setS(localStorage, SKEY, { email: email });
      return Promise.resolve(customerNow());
    },
    /* password accounts; in the demo an account without its own password opens with demo1234 */
    createAccount: function (v) {
      return mutate(function (db) {
        var e = CF.normEmail(v.email);
        if (!CF.validEmail(e) || !v.name || !CF.validPhone(v.phone) || String(v.password || '').length < 8) throw err('invalid');
        db.pw = db.pw || {};
        var c = CF.customerByEmail(e, db);
        if (db.pw[e]) throw err('exists');
        if (c) { var b = v.booking && CF.booking(v.booking, db); if (!b || b.customerId !== c.id || c.phone !== CF.normPhone(v.bookingPhone)) throw err('prove'); }
        else c = newCustomer(db, { name: v.name, email: e, phone: v.phone, area: v.area, address: v.address, business: !!v.business, contact: v.contact });
        db.pw[e] = v.password; setS(localStorage, SKEY, { email: e });
        return c;
      });
    },
    passwordSignIn: function (email, pass) {
      var db = localDb(), c = CF.customerByEmail(email, db), own = db.pw && db.pw[email];
      if (!c || pass !== (own || 'demo1234')) return Promise.reject(err('bad_login'));
      setS(localStorage, SKEY, { email: email });
      return Promise.resolve(c);
    },
    email: sessionEmail,
    me: function () { return customerNow(); },
    signOut: function () { setS(localStorage, SKEY, null); return Promise.resolve(); },
    staffSignIn: function (user, pass) {
      if (String(user).trim().toLowerCase() === 'admin' && pass === 'cleanforce') { setS(sessionStorage, AKEY, { name: 'Office', role: 'owner' }); return Promise.resolve(staffNow()); }
      return Promise.reject(err('bad_login'));
    },
    staff: staffNow,
    staffSignOut: function () { setS(sessionStorage, AKEY, null); return Promise.resolve(); },
    onChange: function (fn) { window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === SKEY) fn(); }); }
  };

  /* =====================================================================
     public surface: the same for both drivers
     ===================================================================== */
  var driver = local, booting = null;
  function loadScript(src) {
    return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { rej(err('network', 'Could not load ' + src)); }; document.head.appendChild(s); });
  }
  CF.backend = CONF.backend === 'supabase' ? 'supabase' : 'local';
  function boot() {
    if (booting) return booting;
    if (CF.backend === 'supabase') {
      booting = (window.supabase ? Promise.resolve() : loadScript(CONF.supabaseJs || 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.min.js'))
        .then(function () { return window.CF_SUPABASE_DRIVER ? null : loadScript(SCRIPT_BASE + 'store-supabase.js'); })
        .then(function () { driver = window.CF_SUPABASE_DRIVER(CF, CONF, D); });
    } else booting = Promise.resolve();
    return booting;
  }
  CF.ready = function (scope) { return boot().then(function () { return driver.ready(scope || 'public'); }); };
  CF.db = function () { return driver.db(); };
  CF.api = {
    createBooking: function (i) { return driver.createBooking(i); },
    updateBooking: function (id, p) { return driver.updateBooking(id, p); },
    addPayment: function (id, p) { return driver.addPayment(id, p); },
    saveCustomer: function (c) { return driver.saveCustomer(c); },
    setPrices: function (m) { return driver.setPrices(m); },
    /* staff: minutes per size { service: { option: minutes } } and the gap after every job */
    setDurations: function (m, gap) { return driver.setDurations(m, gap); },
    /* customer moving a booking: free times as if that booking were not there (id), or back to normal (no id) */
    freeTimes: function (id) { return driver.freeTimes(id || ''); },
    setBlock: function (date, slot, closed, note) { return driver.setBlock(date, slot || '', !!closed, note || ''); },
    track: function (id, contact) { return driver.track(CF.normId(id), contact); },
    saveMyDetails: function (v) { return driver.saveMyDetails(v); },
    register: function (v) { return driver.register(v); },
    uploadMySlip: function (id, file) { return driver.uploadMySlip(id, file); },
    slipUrl: function (id) { return driver.slipUrl ? driver.slipUrl(id) : Promise.resolve(null); }, // staff: a link to the uploaded slip (live only)
    cancelMine: function (id) { return driver.cancelMine(id); },
    moveMine: function (id, d, s) { return driver.moveMine(id, d, s); },
    saveDoc: function (d) { return driver.saveDoc(d); },
    saveTeam: function (t) { return driver.saveTeam(t); },
    clearPayments: function (id) { return driver.clearPayments(id); },
    saveExpense: function (e) { return driver.saveExpense(e); },
    deleteExpense: function (id) { return driver.deleteExpense(id); },
    reset: function () { return driver.reset ? driver.reset() : Promise.resolve(); }
  };
  CF.auth = {
    sendCode: function (email, opts) { return driver.sendCode(CF.normEmail(email), opts || {}); },
    verifyCode: function (email, c) { return driver.verifyCode(CF.normEmail(email), c); },
    createAccount: function (v) { return driver.createAccount(v); },
    passwordSignIn: function (email, pass) { return driver.passwordSignIn(CF.normEmail(email), pass); },
    email: function () { return driver.email(); }, // the signed-in customer's email, '' when signed out
    me: function () { return driver.me(); },
    signOut: function () { return driver.signOut(); },
    staffSignIn: function (u, p) { return driver.staffSignIn(u, p); },
    staff: function () { return driver.staff(); },
    staffSignOut: function () { return driver.staffSignOut(); },
    changePassword: function (p) { return driver.changePassword ? driver.changePassword(p) : Promise.reject(CF.err('not_found')); } // live staff only
  };
  CF.onChange = function (fn) { boot().then(function () { driver.onChange(fn); }); };
  CF.isDemo = function () { return CF.backend === 'local'; };
})();
