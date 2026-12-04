/* Clean Force: customer portal. Sign in or create an account with an email code; then one page:
   next visit, paying, your schedule, your details and history with filters. */
(function () {
  var CF = window.CF, D = window.CF_DATA, $ = CF.$, $$ = CF.$$, esc = CF.esc;
  var root = $('#acct'), dlg = $('#dlg');
  var NEXT = (new URLSearchParams(location.search)).get('next') || ''; if (!/^book\.html(\?[^#]*)?$/.test(NEXT)) NEXT = '';
  var open = {}, pending = null; // pending: account details typed before the code arrives
  var hf = { range: 'all', pay: 'all' };
  try { var sv = JSON.parse(sessionStorage.getItem('cf.histf') || 'null'); if (sv) hf = sv; } catch (e) { }

  function err(el, msg) { el.textContent = msg; el.hidden = !msg; }
  function lastEmail() { try { return (JSON.parse(localStorage.getItem('cleanforce.me') || 'null') || {}).email || ''; } catch (e) { return ''; } }
  function areaOpts(sel) { return D.areas.map(function (a) { return '<option value="' + a.id + '"' + (a.id === sel ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join(''); }
  function bookHref(b) { return 'book.html?service=' + b.service + '&option=' + b.option + (b.addons.length ? '&addons=' + b.addons.join(',') : '') + '&area=' + b.area; }
  function toast(m) { var t = $('#pToast'); if (!t) { t = document.createElement('div'); t.id = 'pToast'; t.className = 'ptoast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = m; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('on'); }, 2600); }

  /* ---------- sign in / create account ---------- */
  var NOTE = '<p class="for-all">' + CF.ico('office') + '<span>For homes and businesses. One account per email.</span></p>';
  function tabs(on) {
    return '<div class="atabs" role="tablist"><button role="tab" aria-selected="' + (on === 'in') + '" data-tab="in">Sign in</button><button role="tab" aria-selected="' + (on === 'up') + '" data-tab="up">Create account</button></div>';
  }
  var CODES = CF.isDemo() || !!(window.CF_CONFIG || {}).emailCodes; // emailed codes need a mail sender
  function signIn(msg) {
    root.innerHTML = '<div class="auth"><h1>' + (NEXT ? 'Sign in to book' : 'My bookings') + '</h1><p class="lead">' + (NEXT ? 'New here? Create an account. It takes a minute.' : 'Your visits, payments and receipts.') + '</p>' + tabs('in') +
      '<form class="card" id="f1" novalidate><label class="field"><span>Email</span><input class="inp" name="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" value="' + esc(lastEmail()) + '" required></label>' +
      '<label class="field"><span>Password</span><input class="inp" name="pass" type="password" autocomplete="current-password" required></label>' +
      '<p class="err" id="e1" role="alert"' + (msg ? '' : ' hidden') + '>' + (msg || '') + '</p><button class="btn" type="submit" style="justify-self:start">Sign in <span class="ic">' + CF.icon.arr + '</span></button>' +
      (CODES ? '<button class="linkb" type="button" id="useCode" style="justify-self:start">Email me a code instead</button>' : '') +
      '<p class="hint">Forgot your password? <a href="https://wa.me/' + D.phoneIntl + '">WhatsApp us</a>. Just checking one booking? <a href="track.html">Track it</a>.</p>' +
      NOTE + (CF.isDemo() ? '<p class="hint">Demo: <b>aishath@example.com</b>, password <b>demo1234</b>.</p>' : '') + '</form></div>';
    var f = $('#f1');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!CF.validEmail(f.email.value)) return err($('#e1'), 'Enter your email address.');
      if (!f.pass.value) return err($('#e1'), 'Enter your password.');
      var btn = f.querySelector('.btn'); btn.disabled = true;
      CF.auth.passwordSignIn(f.email.value, f.pass.value).then(function () { return CF.ready('customer'); }).then(function () { render(); }, function (x) { btn.disabled = false; err($('#e1'), CF.problem(x)); });
    });
    var uc = $('#useCode'); if (uc) uc.addEventListener('click', function () {
      if (!CF.validEmail(f.email.value)) return err($('#e1'), 'Enter your email address.');
      var em = CF.normEmail(f.email.value); uc.disabled = true;
      CF.auth.sendCode(em, { create: true }).then(function () { pending = null; code(em); }, function (x) { uc.disabled = false; err($('#e1'), CF.problem(x)); });
    });
  }
  function signUp(msg) {
    var v = pending || { kind: 'home', email: '', name: '', contact: '', phone: '', area: 'hulhumale2', address: '' };
    root.innerHTML = '<div class="auth wide"><h1>Create an account</h1><p class="lead">Book faster, see every visit and pay online.</p>' + tabs('up') +
      '<form class="card" id="fu" novalidate><div class="kind big" role="radiogroup" aria-label="Account for">' +
      '<label><input type="radio" name="kind" value="home"' + (v.kind !== 'business' ? ' checked' : '') + '><span>' + CF.ico('home') + '<b>Home</b><small>A flat or a house</small></span></label>' +
      '<label><input type="radio" name="kind" value="business"' + (v.kind === 'business' ? ' checked' : '') + '><span>' + CF.ico('office') + '<b>Business</b><small>Office, shop, guesthouse</small></span></label></div>' +
      '<div class="grid2"><label class="field"><span id="uName">' + (v.kind === 'business' ? 'Business name' : 'Your name') + '</span><input class="inp" name="name" value="' + esc(v.name) + '" required></label>' +
      '<label class="field" id="uContact"' + (v.kind === 'business' ? '' : ' hidden') + '><span>Contact person</span><input class="inp" name="contact" value="' + esc(v.contact) + '"></label>' +
      '<label class="field"><span>Email</span><input class="inp" name="email" type="email" inputmode="email" autocomplete="email" value="' + esc(v.email || lastEmail()) + '" required></label>' +
      '<label class="field"><span>Phone</span><span class="tel-in"><b>+960</b><input class="inp" name="phone" inputmode="tel" autocomplete="tel-national" placeholder="7xxxxxx" value="' + esc(v.phone) + '" required></span></label>' +
      '<label class="field"><span>Area</span><select class="inp" name="area">' + areaOpts(v.area) + '</select></label>' +
      '<label class="field"><span>Building and flat</span><input class="inp" name="address" placeholder="Hiya Tower 7, Flat 12-04" value="' + esc(v.address) + '"></label>' +
      '<label class="field full"><span>Password <small>at least 10 characters</small></span><input class="inp" name="pass" type="password" autocomplete="new-password" minlength="10" required></label></div>' +
      '<div class="grid2" id="uProve" hidden><label class="field"><span>A booking number</span><input class="inp" name="booking" placeholder="CF-482913"></label><label class="field"><span>Phone on that booking</span><input class="inp" name="bphone" inputmode="tel" placeholder="7xxxxxx"></label></div>' +
      '<p class="err" id="eu" role="alert"' + (msg ? '' : ' hidden') + '>' + (msg || '') + '</p><button class="btn" type="submit" style="justify-self:start">Create account <span class="ic">' + CF.icon.arr + '</span></button>' + NOTE + '</form></div>';
    var f = $('#fu');
    f.addEventListener('change', function (e) {
      if (e.target.name !== 'kind') return;
      var biz = f.kind.value === 'business'; $('#uName').textContent = biz ? 'Business name' : 'Your name'; $('#uContact').hidden = !biz;
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var biz = f.kind.value === 'business';
      var bad = f.name.value.trim().length < 2 ? (biz ? 'Add the business name.' : 'Add your name.') : !CF.validEmail(f.email.value) ? 'Enter your email address.' : !CF.validPhone(f.phone.value) ? 'Add a 7 digit Maldives phone number.' : f.pass.value.length < 10 ? 'Use a password of at least 10 characters.' : '';
      if (bad) return err($('#eu'), bad);
      var btn = f.querySelector('.btn'); btn.disabled = true;
      CF.auth.createAccount({ email: CF.normEmail(f.email.value), password: f.pass.value, name: f.name.value.trim(), contact: biz ? f.contact.value.trim() : '', phone: CF.normPhone(f.phone.value), area: f.area.value, address: f.address.value.trim(), business: biz,
        booking: CF.normId(f.booking.value), bookingPhone: f.bphone.value }).then(function () { pending = null; return CF.ready('customer'); }).then(function () { render(); }, function (x) {
        btn.disabled = false; err($('#eu'), CF.problem(x));
        if (x.code === 'prove') { $('#uProve').hidden = false; f.booking.focus(); }
      });
    });
  }
  function code(em) {
    var len = CF.isDemo() ? 4 : 8; // live codes are 6 to 8 digits, set in Supabase
    root.innerHTML = '<div class="auth"><h1>Check your email</h1><p class="lead">We sent a sign in code to <b>' + esc(em) + '</b>. It works for a few minutes.</p>' +
      '<form class="card" id="f2" novalidate><label class="field"><span>Code</span><input class="inp code-in" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="' + len + '" required></label>' +
      '<p class="err" id="e2" role="alert" hidden></p><button class="btn" type="submit" style="justify-self:start">' + (pending ? 'Create account' : 'Sign in') + ' <span class="ic">' + CF.icon.arr + '</span></button>' +
      (CF.isDemo() ? '<p class="hint">Demo code: <b>1234</b></p>' : '') +
      '<p class="hint" style="display:flex;gap:16px;flex-wrap:wrap"><button class="linkb" type="button" id="again">Send a new code</button><button class="linkb" type="button" id="chg">Use another email</button></p></form></div>';
    var f = $('#f2'); f.code.focus();
    $('#chg').addEventListener('click', function () { pending ? signUp() : signIn(); });
    $('#again').addEventListener('click', function () { var b = this; b.disabled = true; CF.auth.sendCode(em, { create: true }).then(function () { b.textContent = 'Sent. Check your inbox.'; }, function (x) { b.disabled = false; err($('#e2'), CF.problem(x)); }); });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = f.querySelector('.btn'); btn.disabled = true;
      CF.auth.verifyCode(em, f.code.value).then(function (c) {
        if (c) return c;
        if (pending) return CF.api.register({ name: pending.name, phone: pending.phone, area: pending.area, address: pending.address, business: pending.kind === 'business', contact: pending.contact });
        return null; // signed in with an email that has no account: ask for the details
      }).then(function (c) {
        pending = null;
        return CF.ready('customer').then(function () { c ? render(c) : finish(em); });
      }, function (x) { btn.disabled = false; err($('#e2'), CF.problem(x)); f.code.select(); });
    });
  }
  /* signed in, but this email has no account yet */
  function finish(em, msg) {
    pending = { kind: 'home', email: em, name: '', contact: '', phone: '', area: 'hulhumale2', address: '' };
    root.innerHTML = '<div class="auth wide"><h1>Almost there.</h1><p class="lead">Signed in as <b>' + esc(em) + '</b>. Tell us who you are.</p>' +
      '<form class="card" id="ff" novalidate><div class="kind big" role="radiogroup" aria-label="Account for"><label><input type="radio" name="kind" value="home" checked><span>' + CF.ico('home') + '<b>Home</b></span></label><label><input type="radio" name="kind" value="business"><span>' + CF.ico('office') + '<b>Business</b></span></label></div>' +
      '<div class="grid2"><label class="field"><span id="fName">Your name</span><input class="inp" name="name" required></label><label class="field" id="fContact" hidden><span>Contact person</span><input class="inp" name="contact"></label>' +
      '<label class="field"><span>Phone</span><span class="tel-in"><b>+960</b><input class="inp" name="phone" inputmode="tel" placeholder="7xxxxxx" required></span></label>' +
      '<label class="field"><span>Area</span><select class="inp" name="area">' + areaOpts('hulhumale2') + '</select></label><label class="field full"><span>Building and flat</span><input class="inp" name="address"></label></div>' +
      '<p class="err" id="ef" role="alert"' + (msg ? '' : ' hidden') + '>' + (msg || '') + '</p><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" type="submit">Save <span class="ic">' + CF.icon.arr + '</span></button><button class="btn btn-line plain" type="button" id="out">Sign out</button></div></form></div>';
    var f = $('#ff');
    $('#out').addEventListener('click', out);
    f.addEventListener('change', function (e) { if (e.target.name === 'kind') { var biz = f.kind.value === 'business'; $('#fName').textContent = biz ? 'Business name' : 'Your name'; $('#fContact').hidden = !biz; } });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (f.name.value.trim().length < 2 || !CF.validPhone(f.phone.value)) return err($('#ef'), 'Add a name and a 7 digit phone.');
      CF.api.register({ name: f.name.value.trim(), phone: f.phone.value, area: f.area.value, address: f.address.value.trim(), business: f.kind.value === 'business', contact: f.contact.value.trim() })
        .then(function (c) { pending = null; return CF.ready('customer').then(function () { render(c); }); }, function (x) { err($('#ef'), CF.problem(x)); });
    });
  }

  /* ---------- signed in ---------- */
  function inRange(b) {
    var t = CF.today();
    if (hf.range === 'month') return b.date.slice(0, 7) === t.slice(0, 7);
    if (hf.range === '3m') return b.date >= CF.addDays(t, -92);
    if (hf.range === 'year') return b.date.slice(0, 4) === t.slice(0, 4);
    return true;
  }
  function payOk(b) {
    if (hf.pay === 'paid') return b.status !== 'cancelled' && CF.paid(b) > 0 && !CF.due(b);
    if (hf.pay === 'due') return b.status !== 'cancelled' && CF.due(b) > 0;
    return true;
  }
  function render(c) {
    c = c || CF.auth.me();
    if (c && NEXT) { var to = NEXT; NEXT = ''; location.replace(to); return; }
    if (!c) { var em = CF.auth.email(); return em ? finish(em) : signIn(); }
    var db = CF.db(), today = CF.today();
    var mine = CF.bookingsOf(c.id, db).sort(function (a, b) { return (b.date + b.slot).localeCompare(a.date + a.slot); });
    var next = mine.filter(function (b) { return b.date >= today && b.status !== 'done' && b.status !== 'cancelled'; }).reverse()[0];
    var unpaid = mine.filter(function (b) { return b.status !== 'cancelled' && b.status === 'booked' && CF.due(b) > 0; });
    var owe = unpaid.reduce(function (t, b) { return t + CF.due(b); }, 0);
    var last = mine.filter(function (b) { return b.status === 'done'; })[0] || mine.filter(function (b) { return b.status !== 'cancelled'; })[0];

    var h = '<div class="me-top"><div><p class="muted" style="font-size:15px">' + esc(c.email || CF.auth.email()) + (c.business ? ' &middot; Business account' : '') + '</p><h1>Hi ' + esc(c.business ? c.contact || c.name : c.name.split(' ')[0]) + '.</h1></div>' +
      '<div class="acts">' + CF.btn('Book a clean', 'book.html') + '<button class="btn btn-line plain" id="out">Sign out</button></div></div><div class="me-grid">';

    if (next) {
      var sv = CF.service(next.service), op = CF.option(next.service, next.option), idx = CF.stage(next);
      h += '<div class="visit"><div class="ic-side">' + CF.ico(next.service) + '</div><div class="bd"><small>Next visit &middot; ' + next.id + '</small>' +
        '<h2 tabindex="-1" id="nextH">' + CF.relDay(next.date) + ', ' + CF.bookingTime(next) + '</h2>' +
        '<p>' + esc(sv.name) + ', ' + esc(op.name.toLowerCase()) + ' &middot; ' + esc(next.address) + '</p>' +
        '<p>' + CF.hours(next.service, next.option) + ' &middot; ' + CF.money(next.price) + '</p>' +
        '<div class="dots5" aria-hidden="true">' + CF.STAGES.map(function (s, i) { return '<i class="' + (i <= idx ? 'ok' : '') + '"></i>'; }).join('') + '</div><span class="dots5-l">' + CF.stageName(next) + '</span>' +
        '<div class="acts">' + (CF.changeable(next) ? '<button class="btn btn-white btn-sm plain" data-act="move" data-id="' + next.id + '">Change time</button><button class="btn btn-ghost btn-sm plain" data-act="cancel" data-id="' + next.id + '">Cancel</button>' : '') +
        '<a class="btn btn-ghost btn-sm plain" href="track.html?id=' + next.id + '&contact=' + encodeURIComponent(c.email || '') + '">Track</a></div>' +
        (CF.changeable(next) ? '' : '<p class="note">To change a visit on the day, call ' + D.phone + '.</p>') + '</div></div>';
    } else {
      h += '<div class="visit"><div class="ic-side">' + CF.ico('home') + '</div><div class="bd"><small>Next visit</small><h2 tabindex="-1" id="nextH">Nothing booked.</h2><p>Pick a day and we come to you.</p><div class="acts">' + CF.btn('Book a clean', 'book.html', 'btn-white btn-sm') + '<a class="btn btn-ghost btn-sm plain" href="schedule.html">See free times</a></div></div></div>';
    }

    h += '<div class="side-cards">';
    h += payCard(unpaid, owe);
    if (last) {
      h += '<div class="card again"><h3>Book again</h3><div class="row"><span class="ag-ic">' + CF.ico(last.service) + '</span><span><b>' + esc(CF.service(last.service).name) + '</b><small>' + esc(CF.option(last.service, last.option).name) + (last.addons.length ? ' + ' + last.addons.length + ' extra' : '') + ' &middot; ' + CF.money(CF.quote(last.service, last.option, last.addons)) + '</small></span></div>' +
        CF.btn('Pick a day', bookHref(last), 'btn-sm') + '</div>';
    }
    h += '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h3>Your details</h3><button class="addnote" data-act="edit">Edit</button></div><dl class="kv" style="margin-top:12px">' +
      '<dt>' + (c.business ? 'Business' : 'Name') + '</dt><dd>' + esc(c.name) + '</dd>' + (c.business ? '<dt>Contact</dt><dd>' + esc(c.contact || 'Not set') + '</dd>' : '') +
      '<dt>Email</dt><dd>' + esc(c.email || CF.auth.email()) + '</dd><dt>Phone</dt><dd>+960 ' + esc(c.phone) + '</dd><dt>Area</dt><dd>' + esc(CF.area(c.area).name) + '</dd><dt>Address</dt><dd>' + esc(c.address || 'Not set') + '</dd></dl></div>';
    h += '</div></div>';

    h += '<section class="my-sched" aria-labelledby="schH"><div class="hist-h"><h2 id="schH">Your schedule</h2><span class="muted">Your visits are ringed. Free times are open to book.</span></div><div id="mySched" class="cal-wrap"></div></section>';

    var docs = (db.docs || []).filter(function (d) { return d.customerId === c.id && (d.kind === 'invoice' || d.status !== 'draft'); }).map(function (d) { return CF.docView(d, db); }).sort(function (a, b) { return b.date.localeCompare(a.date); });
    if (docs.length) h += '<div class="hist-h"><h2>Invoices and quotes</h2></div><div class="card"><ul class="pc-list" id="myDocs" style="margin:0">' + docs.map(function (v) {
      return '<li><span><b>' + v.id + '</b><small>' + (v.kind === 'quote' ? 'Quote' : 'Invoice') + ' &middot; ' + CF.fmtDate(v.date) + ' &middot; ' + money2(v) + '</small></span><button class="btn btn-line btn-sm plain" data-act="pdf" data-doc="' + esc(v.id) + '">Download PDF</button></li>';
    }).join('') + '</ul></div>';

    var list = mine.filter(inRange).filter(payOk);
    var tot = list.reduce(function (t, b) { return t + (b.status === 'cancelled' ? 0 : b.price); }, 0), paidT = list.reduce(function (t, b) { return t + CF.paid(b); }, 0);
    h += '<div class="hist-h"><h2>History</h2><span class="muted" id="histSum">' + list.length + ' booking' + (list.length === 1 ? '' : 's') + ' &middot; ' + CF.money(paidT) + ' paid of ' + CF.money(tot) + '</span></div>' +
      '<div class="hfilter"><label><span class="sr">Period</span><select class="inp sm" id="hRange"><option value="all">All time</option><option value="month">This month</option><option value="3m">Last 3 months</option><option value="year">This year</option></select></label>' +
      '<div class="seg sm" role="group" aria-label="Payment">' + [['all', 'All'], ['paid', 'Paid'], ['due', 'Not paid yet']].map(function (p) { return '<button type="button" data-pay="' + p[0] + '" aria-pressed="' + (hf.pay === p[0]) + '">' + p[1] + '</button>'; }).join('') + '</div></div>';
    h += list.length ? list.map(function (b) {
      var s = CF.service(b.service), o = CF.option(b.service, b.option), due = CF.due(b);
      var badge = b.status === 'cancelled' ? '<span class="badge cancelled">Cancelled</span>' : !due && CF.paid(b) ? '<span class="badge paid">Paid</span>' : '<span class="badge ' + b.status + '">' + CF.stageName(b).split(',')[0] + '</span>';
      return '<div class="hrow"><button aria-expanded="' + !!open[b.id] + '" data-act="row" data-id="' + b.id + '"><span class="d">' + CF.fmtDate(b.date) + '<small>' + CF.bookingTime(b) + '</small></span>' +
        '<span class="s"><b>' + esc(s.name) + '</b><small>' + esc(o.name) + ' &middot; ' + b.id + '</small></span><span class="bdg">' + badge + '</span><span class="m">' + CF.money(b.price) + '</span>' + CF.icon.chev + '</button>' +
        '<div class="exp" id="x' + b.id + '"' + (open[b.id] ? '' : ' hidden') + '></div></div>';
    }).join('') : '<p class="empty">' + (mine.length ? 'Nothing matches these filters.' : 'No bookings yet.') + '</p>';
    root.innerHTML = h;
    $('#hRange').value = hf.range;
    $('#out').addEventListener('click', out);
    Object.keys(open).forEach(function (id) { if (open[id]) fillRow(id); });
    CF.calendar($('#mySched'), { mine: mine, date: next ? next.date : '', from: mine.length ? mine[mine.length - 1].date.slice(0, 7) + '-01' : CF.today(), onPick: function () { }, cta: function (d, s) { return s ? '<div class="cal-cta">' + CF.btn('Book ' + CF.relDay(d) + ', ' + s, 'book.html?date=' + d + '&slot=' + s) + '</div>' : ''; } });
  }
  function payCard(unpaid, owe) {
    if (!unpaid.length) return '';
    return '<div class="card paycard"><div class="pc-h"><h3>Pay to confirm</h3><b>' + CF.money(owe) + '</b></div>' +
      '<p class="muted small">Your visit is confirmed once it is paid.' + (CF.hasBank() ? ' Put the booking number in the remarks.' : '') + '</p>' +
      (CF.hasBank() ? '<div class="bankbox"><span>' + esc(D.bank.name) + ' &middot; ' + esc(D.bank.holder) + '</span><span><code>' + esc(D.bank.account) + '</code><button class="copy" type="button" data-act="copy">Copy</button></span></div>' : '<p class="muted small">' + CF.bankLater + '</p>') +
      '<ul class="pc-list">' + unpaid.map(function (b) {
        return '<li><span><b>' + b.id + '</b><small>' + CF.fmtDate(b.date) + ' &middot; ' + CF.money(CF.due(b)) + '</small></span>' +
          (b.slip ? '<span class="badge paid">Slip sent</span>' : '<label class="btn btn-line btn-sm plain up">Upload slip<input type="file" accept="image/*,.pdf" data-slip="' + b.id + '"></label>') + '</li>';
      }).join('') + '</ul></div>';
  }
  function money2(v) { return CF.money(v.total) + (v.kind === 'quote' ? ', valid until ' + CF.fmtDate(v.due) : v.status === 'void' ? ', void' : v.due2 ? ', ' + CF.money(v.due2) + ' due' : ', paid'); }
  function getPdf(v, btn) {
    btn.disabled = true;
    CF.pdf.download(v).then(function () { btn.disabled = false; toast(CF.pdf.name(v) + ' downloaded'); }, function (x) { btn.disabled = false; toast(CF.problem(x)); });
  }
  function out() { CF.auth.signOut().then(function () { open = {}; pending = null; signIn(); }); }

  function fillRow(id) {
    var b = CF.booking(id), el = $('#x' + id); if (!b || !el) return;
    var s = CF.service(b.service), o = CF.option(b.service, b.option), due = CF.due(b);
    el.innerHTML = '<div><dl class="kv"><dt>Clean</dt><dd>' + esc(s.name) + ', ' + esc(o.name.toLowerCase()) + (b.addons.length ? ' + ' + esc(CF.addonText(b.addons).toLowerCase()) : '') + '</dd>' +
      '<dt>Where</dt><dd>' + esc(b.address) + '</dd>' +
      '<dt>Paid</dt><dd>' + CF.money(CF.paid(b)) + (due && b.status !== 'cancelled' ? ' of ' + CF.money(b.price) : '') + (b.payments.length ? ' <span class="muted">(' + b.payments.map(function (p) { return CF.fmtDate(p.date) + ', ' + (p.method === 'cash' ? 'cash' : 'transfer'); }).join('; ') + ')</span>' : '') + '</dd>' +
      (b.slip ? '<dt>Slip</dt><dd>Sent</dd>' : '') + '</dl>' +
      '<div class="acts">' + (CF.paid(b) ? '<button class="btn btn-line btn-sm plain" data-act="receipt" data-id="' + b.id + '">Receipt</button>' : '') +
      (due && b.status !== 'cancelled' && !b.slip ? '<label class="btn btn-line btn-sm plain up">Upload slip<input type="file" accept="image/*,.pdf" data-slip="' + b.id + '"></label>' : '') +
      CF.btn('Book again', bookHref(b), 'btn-sm') + '</div></div>';
  }

  /* ---------- actions ---------- */
  function focusNext() { var h = $('#nextH'); if (h) h.focus(); }
  function dialog(html) { dlg.innerHTML = html; dlg.showModal(); $$('[data-close]', dlg).forEach(function (x) { x.onclick = function () { dlg.close(); }; }); }
  root.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'hRange') { hf.range = t.value; saveF(); render(); var r = $('#hRange'); if (r) r.focus(); }
    if (t.dataset.slip && t.files && t.files[0]) {
      var lab = t.closest('label'); if (lab) lab.classList.add('busy');
      CF.api.uploadMySlip(t.dataset.slip, t.files[0]).then(function () { toast('Slip sent for ' + t.dataset.slip + '. We will mark it paid once it clears.'); render(); }, function (x) { if (lab) lab.classList.remove('busy'); toast(CF.problem(x)); });
    }
  });
  function saveF() { try { sessionStorage.setItem('cf.histf', JSON.stringify(hf)); } catch (e) { } }
  root.addEventListener('click', function (e) {
    var tb = e.target.closest('[data-tab]'); if (tb) { tb.dataset.tab === 'up' ? signUp() : signIn(); return; }
    var pb = e.target.closest('[data-pay]'); if (pb) { hf.pay = pb.dataset.pay; saveF(); render(); var x = root.querySelector('[data-pay="' + hf.pay + '"]'); if (x) x.focus(); return; }
    var el = e.target.closest('[data-act]'); if (!el) return;
    var act = el.dataset.act, b = el.dataset.id && CF.booking(el.dataset.id), c = CF.auth.me();
    if (act === 'pdf') { var d = CF.db().docs.filter(function (x) { return x.id === el.dataset.doc; })[0]; if (d) getPdf(CF.docView(d), el); return; }
    if (act === 'copy') { (navigator.clipboard ? navigator.clipboard.writeText(D.bank.account) : Promise.reject()).then(function () { el.textContent = 'Copied'; }, function () { el.textContent = 'Select and copy'; }); }
    if (act === 'row') {
      var x = $('#x' + b.id), show = x.hidden; x.hidden = !show; el.setAttribute('aria-expanded', show); open[b.id] = show;
      if (show && !x.firstChild) fillRow(b.id);
    }
    if (act === 'cancel') {
      dialog('<div class="in-d"><h2>Cancel this visit?</h2><p class="muted">' + CF.relDay(b.date) + ', ' + CF.bookingTime(b) + ' &middot; ' + b.id + '. Free up to a day before.</p><p class="err" id="dErr" hidden></p></div>' +
        '<div class="foot"><button class="btn btn-line btn-sm plain" data-close>Keep it</button><button class="btn btn-navy btn-sm plain" id="dYes">Cancel visit</button></div>');
      $('#dYes').onclick = function () { this.disabled = true; CF.api.cancelMine(b.id).then(function () { dlg.close(); render(); focusNext(); }, function (x) { err($('#dErr'), CF.problem(x)); }); };
    }
    if (act === 'move') {
      var pick = { date: b.date, slot: b.slot };
      dialog('<div class="in-d"><h2>Change time</h2><p class="muted" style="margin-bottom:14px">Now ' + CF.relDay(b.date) + ', ' + CF.bookingTime(b) + '. Pick a new day and time.</p><div id="mvCal" class="cal-wrap in-dlg"></div><p class="err" id="dErr" hidden style="margin-top:12px"></p></div>' +
        '<div class="foot"><button class="btn btn-line btn-sm plain" type="button" data-close>Close</button><button class="btn btn-sm plain" type="button" id="dYes">Save</button></div>');
      // free times as if this visit were not there, for a clean as long as this one; back to normal when the dialog closes
      var mv = CF.calendar($('#mvCal'), { date: b.date, slot: b.slot, selfId: b.id, minutes: CF.bookingMinutes(b), mine: [], onPick: function (d, s) { pick = { date: d, slot: s }; }, onDay: function (d) { pick = { date: d, slot: '' }; } });
      CF.api.freeTimes(b.id).then(function () { if (dlg.open) mv.set(pick.date, pick.slot); });
      dlg.addEventListener('close', function back() { dlg.removeEventListener('close', back); CF.api.freeTimes(); });
      $('#dYes').onclick = function () {
        if (!pick.slot) return err($('#dErr'), 'Pick a time.');
        if (pick.date === b.date && pick.slot === b.slot) { dlg.close(); return; }
        var btn = this; btn.disabled = true;
        CF.api.moveMine(b.id, pick.date, pick.slot).then(function () { dlg.close(); render(); focusNext(); }, function (x) { btn.disabled = false; err($('#dErr'), CF.problem(x)); });
      };
    }
    if (act === 'receipt') {
      var s = CF.service(b.service), o = CF.option(b.service, b.option), base = b.price - b.addons.reduce(function (t, a) { return t + CF.addon(a).price; }, 0);
      dialog('<div class="in-d receipt"><img src="assets/brand/logo-light-full.svg" alt="Clean Force" style="height:64px;margin-bottom:18px"><h2>Receipt ' + b.id + '</h2>' +
        '<p class="muted">' + esc(c.name) + ' &middot; ' + esc(b.address) + ' &middot; ' + CF.fmtDate(b.date) + '</p>' +
        '<dl style="display:grid;grid-template-columns:1fr auto;gap:8px;margin:18px 0 0;font-size:15px"><dt>' + esc(s.name) + ', ' + esc(o.name.toLowerCase()) + '</dt><dd style="margin:0">' + CF.money(base) + '</dd>' +
        CF.addonCounts(b.addons).map(function (x) { return '<dt>' + esc(x.n > 1 ? x.n + ' \u00d7 ' + x.a.name : x.a.name) + '</dt><dd style="margin:0">' + CF.money(x.a.price * x.n) + '</dd>'; }).join('') +
        b.payments.map(function (p) { return '<dt style="border-top:1px solid var(--line);padding-top:8px;font-weight:600">Paid ' + CF.fmtDate(p.date) + ', ' + (p.method === 'cash' ? 'cash' : 'transfer') + '</dt><dd style="margin:0;border-top:1px solid var(--line);padding-top:8px;font-weight:700">' + CF.money(p.amt) + '</dd>'; }).join('') + '</dl></div>' +
        '<div class="foot"><button class="btn btn-line btn-sm plain" data-close>Close</button><button class="btn btn-sm plain" id="dPdf">Download PDF</button></div>');
      $('#dPdf').onclick = function () { getPdf(CF.receiptView(b, c), this); };
    }
    if (act === 'edit') {
      dialog('<form><div class="in-d"><h2>Your details</h2><div style="display:grid;gap:14px;margin-top:14px">' +
        '<label class="field"><span>' + (c.business ? 'Business name' : 'Name') + '</span><input class="inp" name="name" value="' + esc(c.name) + '" required></label>' +
        (c.business ? '<label class="field"><span>Contact person</span><input class="inp" name="contact" value="' + esc(c.contact || '') + '"></label>' : '') +
        '<label class="field"><span>Phone</span><span class="tel-in"><b>+960</b><input class="inp" name="phone" inputmode="tel" value="' + esc(c.phone) + '" required></span></label>' +
        '<label class="field"><span>Area</span><select class="inp" name="area">' + areaOpts(c.area) + '</select></label>' +
        '<label class="field"><span>Building and flat</span><input class="inp" name="address" value="' + esc(c.address) + '" required></label>' +
        '<p class="muted small">Email: ' + esc(c.email || CF.auth.email()) + '. To change it, message us.</p></div><p class="err" id="dErr" hidden style="margin-top:12px"></p></div>' +
        '<div class="foot"><button class="btn btn-line btn-sm plain" type="button" data-close>Close</button><button class="btn btn-sm plain" type="submit">Save</button></div></form>');
      var ef = dlg.querySelector('form');
      ef.onsubmit = function (ev) {
        ev.preventDefault();
        if (!ef.name.value.trim() || !ef.address.value.trim()) return err($('#dErr'), 'Add a name and an address.');
        if (!CF.validPhone(ef.phone.value)) return err($('#dErr'), 'Add a 7 digit Maldives phone number.');
        CF.api.saveMyDetails({ name: ef.name.value.trim(), phone: ef.phone.value, contact: ef.contact ? ef.contact.value.trim() : undefined, area: ef.area.value, address: ef.address.value.trim() }).then(function () { dlg.close(); render(); }, function (x) { err($('#dErr'), CF.problem(x)); });
      };
    }
  });

  CF.ready('customer').then(function () {
    CF.onChange(function () { var a = document.activeElement; if (!dlg.open && !(a && a.matches('input, textarea, select') && root.contains(a))) { if (CF.auth.me()) render(); } });
    var q = new URLSearchParams(location.search);
    if (CF.auth.me()) render(); else if (CF.auth.email()) finish(CF.auth.email()); else if (q.get('new') !== null) signUp(); else signIn();
  }, function () { root.innerHTML = '<div class="auth"><h1>My bookings</h1><p class="lead">We could not load your bookings. Call or WhatsApp ' + D.phone + '.</p></div>'; });
})();
