/* Clean Force: booking in three steps (what, when, you). */
(function () {
  var D = window.CF_DATA, CF = window.CF, $ = CF.$, $$ = CF.$$, esc = CF.esc;
  var q = new URLSearchParams(location.search);
  var form = $('#bkForm'), ME = 'cleanforce.me';
  var state = {
    service: CF.service(q.get('service')) ? q.get('service') : 'home',
    option: q.get('option') || '',
    addons: (q.get('addons') || '').split(',').filter(function (a) { return D.addons.some(function (x) { return x.id === a; }); }),
    date: q.get('date') || '', slot: q.get('slot') || '',
    area: q.get('area') || '',
    kind: q.get('btype') || '' // Businesses: office, restaurant or commercial space
  };
  function kindOf(s) { return (s.kinds || []).filter(function (k) { return k.id === state.kind; })[0]; }
  var step = 0, total = 0, busy = false;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function me() { try { return JSON.parse(localStorage.getItem(ME) || 'null') || {}; } catch (e) { return {}; } }

  CF.ready('customer').then(function () {
    var db = function () { return CF.db(); };
    var acct = CF.auth.me();
    document.body.classList.add('can-book');

    /* ---------- step 1: what ---------- */
    var SV = D.services.filter(function (s) { return CF.fromPrice(s.id, db()); }); // services without a price are asked for, not booked
    if (!SV.length) { $('#flow').innerHTML = '<h1>Book a clean</h1><p class="lead">Ask us for a price. Call or WhatsApp ' + D.phone + '.</p>'; $('#mbar').hidden = true; return; }
    if (!SV.some(function (s) { return s.id === state.service; })) state.service = SV[0].id;
    $('#svcPick').innerHTML = SV.map(function (s) {
      return '<label class="pick"><input type="radio" name="service" value="' + s.id + '"' + (s.id === state.service ? ' checked' : '') + '>' +
        '<span class="box" data-img="' + s.img + '"><span class="pk-ic">' + CF.ico(s.id) + '</span><b>' + esc(s.label || s.name) + '</b><small>from ' + CF.money(CF.fromPrice(s.id, db())) + (s.monthly ? ' a month' : '') + '</small><small class="hr">' + CF.ico('clock') + CF.hoursRange(s.id) + '</small></span></label>';
    }).join('');
    $('#addonPick').addEventListener('click', function (e) {
      var b = e.target.closest('[data-q]'); if (!b || b.disabled) return;
      var id = b.closest('[data-a]').dataset.a, d = +b.dataset.q, n = state.addons.filter(function (x) { return x === id; }).length;
      if (d > 0 && n < 30) state.addons.push(id); else if (d < 0 && n > 0) state.addons.splice(state.addons.lastIndexOf(id), 1);
      renderOptions(); summary();
      var nb = $('#addonPick [data-a="' + id + '"] [data-q="' + d + '"]'); if (nb) (nb.disabled ? $('#addonPick [data-a="' + id + '"] [data-q="' + (-d) + '"]') : nb).focus();
    });
    function renderOptions() {
      var s = CF.service(state.service);
      var kinds = s.kinds || [];
      $('#kindWrap').hidden = !kinds.length;
      if (kinds.length && !kindOf(s)) { var byOpt = kinds.filter(function (k) { return k.options && k.options.indexOf(state.option) > -1; })[0]; state.kind = (byOpt || kinds[0]).id; }
      if (!kinds.length) state.kind = '';
      var kd0 = kindOf(s);
      $('#optLabel').textContent = (kd0 && kd0.unit) || s.unit;
      $('#kindLabel').textContent = s.kindsLabel || 'Type';
      $('#kindPick').innerHTML = kinds.map(function (k) { return '<label class="chip-o"><input type="radio" name="btype" value="' + k.id + '"' + (k.id === state.kind ? ' checked' : '') + '><span><b>' + esc(k.name) + '</b></span></label>'; }).join('');
      var sizes = CF.priced(s.id, db()); // only sizes with a price can be booked
      if (kd0 && kd0.options) sizes = sizes.filter(function (o) { return kd0.options.indexOf(o.id) > -1; }); // a mattress or a rug
      if (!sizes.some(function (o) { return o.id === state.option; })) state.option = sizes[Math.min(1, sizes.length - 1)].id;
      $('#optPick').innerHTML = sizes.map(function (o) {
        return '<label class="chip-o ic-o"><input type="radio" name="option" value="' + o.id + '"' + (o.id === state.option ? ' checked' : '') + '><span>' + CF.sizeIcon(s.id, o.id) + '<b>' + esc(o.name) + '</b><small>' + CF.money(CF.price(s.id, o.id, db())) + ' &middot; ' + CF.hours(s.id, o.id) + '</small></span></label>';
      }).join('');
      var ads = CF.addonsFor(s.id);
      $('#addonWrap').hidden = !ads.length;
      state.addons = state.addons.filter(function (id) { return ads.some(function (a) { return a.id === id; }); });
      $('#addonPick').innerHTML = ads.map(function (a) {
        if (a.per) { // counted, like dining chairs: one entry in addons per chair
          var n = state.addons.filter(function (x) { return x === a.id; }).length;
          return '<div class="qty-o" data-a="' + a.id + '"><span><b>' + esc(a.name) + 's</b><small>' + CF.money(a.price) + ' each</small></span>' +
            '<button type="button" class="qb" data-q="-1" aria-label="One ' + esc(a.name.toLowerCase()) + ' less"' + (n ? '' : ' disabled') + '>\u2212</button><output aria-live="polite">' + n + '</output>' +
            '<button type="button" class="qb" data-q="1" aria-label="One ' + esc(a.name.toLowerCase()) + ' more"' + (n >= 30 ? ' disabled' : '') + '>+</button></div>';
        }
        return '<label class="chip-o ic-o"><input type="checkbox" name="addon" value="' + a.id + '"' + (state.addons.indexOf(a.id) > -1 ? ' checked' : '') + '><span><span class="szi">' + CF.ico(a.id) + '</span><b>' + esc(a.name) + '</b><small>+ ' + CF.money(a.price) + '</small></span></label>';
      }).join('');
      // what this service includes and leaves out; stays open or closed as the visitor left it
      var sb = $('#scopeBox'), was = sb && sb.querySelector('details');
      var kd = kindOf(s);
      if (sb) sb.innerHTML = CF.scope(kd ? kd.id : s.id, 'What’s included in ' + (kd ? kd.name.toLowerCase() + ' cleaning' : s.name.toLowerCase()), was ? was.open : true);
    }

    /* ---------- step 2: when (the shared calendar: open, nearly full, booked, closed) ---------- */
    var today = CF.today();
    // how long the chosen clean keeps a crew: only times with a crew free for that long (and the gap after) are open
    function mins() { return CF.minutes(state.service, state.option, db()); }
    if (state.date && (state.date <= today || state.date > CF.addDays(today, D.bookAhead))) state.date = '';
    if (state.date && state.slot && !/open|few/.test(CF.slotState(state.date, state.slot, null, mins()).k)) state.slot = '';
    function firstFree() { for (var k = 1; k <= D.bookAhead; k++) { var d = CF.addDays(today, k); if (/open|some/.test(CF.dayState(d, null, mins()))) return d; } return CF.addDays(today, 1); }
    var cal = CF.calendar($('#calPick'), {
      date: state.date || firstFree(), slot: state.slot, minutes: mins,
      mine: acct ? CF.bookingsOf(acct.id, db()) : [],
      onPick: function (d, sl) { state.date = d; state.slot = sl; $('#err1').hidden = true; summary(); },
      onDay: function (d) { if (state.date !== d) { state.date = d; state.slot = ''; summary(); } }
    });
    if (!state.date) state.date = cal.get().date;
    function renderSlots() { cal.set(state.date, state.slot); }

    /* ---------- step 3: you ---------- */
    $('#areaSel').innerHTML = D.areas.map(function (a) { return '<option value="' + a.id + '">' + esc(a.name) + '</option>'; }).join('');
    var m = acct || me();
    if (m.phone || m.email) {
      form.name.value = m.name || ''; form.phone.value = m.phone || ''; form.email.value = m.email || ''; form.address.value = m.address || ''; form.contact.value = m.contact || '';
      if (m.business) form.querySelector('input[name=kind][value=business]').checked = true;
      if (!state.area && m.area) state.area = m.area;
    }
    // signed in: the booking goes to this account
    ['.kind', '#emailField', '#nameField', '#phoneField', '#contactField'].forEach(function (x) { $(x).hidden = true; });
    if (acct) $('#signedAs').innerHTML = 'Booking for <b>' + esc(acct.name) + '</b>, +960 ' + esc(acct.phone) + '. <a href="account.html">Change</a>'; $('#signedAs').hidden = false;
    if (acct) { form.phone.value = acct.phone; form.name.value = acct.name; }
    $('#areaSel').value = state.area || 'hulhumale2'; state.area = $('#areaSel').value;
    $('#bankName').textContent = CF.hasBank() ? D.bank.name + ' · ' + D.bank.holder : CF.bankLater;
    $('#acc').textContent = D.bank.account; $('#acc').parentNode.hidden = !CF.hasBank();
    $('#noteBtn').addEventListener('click', function () { $('#noteField').hidden = false; this.hidden = true; form.notes.focus(); });
    function copy(btn) { (navigator.clipboard ? navigator.clipboard.writeText(D.bank.account) : Promise.reject()).then(function () { btn.textContent = 'Copied'; }, function () { btn.textContent = 'Select and copy'; }); }
    $('#copyAcc').addEventListener('click', function () { copy(this); });

    form.addEventListener('change', function (e) {
      var t = e.target;
      if (t.name === 'service') { state.service = t.value; renderOptions(); }
      if (t.name === 'btype') { state.kind = t.value; renderOptions(); }
      if (t.name === 'option') state.option = t.value;
      // a bigger clean may no longer fit the time picked
      if (/^(service|btype|option)$/.test(t.name)) {
        if (state.slot && !/open|few/.test(CF.slotState(state.date, state.slot, null, mins()).k)) { state.slot = ''; $('#err1').textContent = 'That time is too short for this clean. Pick another.'; $('#err1').hidden = false; }
        renderSlots();
      }
      if (t.name === 'addon') state.addons = $$('input[name=addon]:checked').map(function (x) { return x.value; });
      if (t.name === 'area') state.area = t.value;
      if (t.name === 'method') $('#bankBox').hidden = t.value !== 'transfer';
      summary();
    });
    form.addEventListener('input', function (e) { if (e.target.getAttribute('aria-invalid')) e.target.removeAttribute('aria-invalid'); summary(); });

    /* ---------- summary ---------- */
    function summary() {
      var s = CF.service(state.service), o = CF.option(state.service, state.option);
      total = CF.quote(s.id, o.id, state.addons, db());
      $('#sName').textContent = s.name;
      var ic = $('#sIc'); if (ic.dataset.s !== s.id) { ic.innerHTML = CF.ico(s.id); ic.dataset.s = s.id; }
      var rows = [[s.unit, o.name], ['Takes', CF.hours(s.id, o.id)]];
      if (kindOf(s) && !kindOf(s).options) rows.unshift(['Type', kindOf(s).name]);
      if (state.addons.length) rows.push(['Extras', CF.addonText(state.addons)]);
      if (state.date) rows.push(['When', CF.relDay(state.date) + (state.slot ? ', ' + CF.slotLabel(state.slot, mins()) : '')]);
      if (step >= 2) rows.push(['Where', CF.area(state.area).name]);
      $('#sList').innerHTML = rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('');
      var t = CF.money(total) + (s.monthly ? ' a month' : '');
      $('#sTot').textContent = t; $('#mTot').textContent = t;
      if (step === 2) setNext();
    }

    /* ---------- steps ---------- */
    var panels = $$('.panel', form), lis = $$('#steps li');
    function setNext() {
      var last = step === panels.length - 1;
      var lbl = busy ? 'Sending...' : step === 1 && !acct ? 'Sign in to continue' : last ? 'Send request, ' + CF.money(total) : 'Continue';
      // only touch the label text: rebuilding the button between mousedown and mouseup makes Safari drop the click
      [$('#next'), $('#mNext')].forEach(function (b) {
        var t = b.querySelector('.lbl');
        if (!t) { b.innerHTML = '<span class="lbl"></span> <span class="ic">' + CF.icon.arr + '</span>'; t = b.querySelector('.lbl'); }
        if (t.textContent !== lbl) t.textContent = lbl;
        if (b.disabled !== busy) b.disabled = busy;
      });
    }
    function valid(n) {
      if (n === 1) { var ok = state.date && state.slot; $('#err1').textContent = 'Pick a day and a time.'; $('#err1').hidden = !!ok; if (!ok) $('#err1').scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' }); return ok; }
      if (n === 2) {
        var needEmail = !acct;
        var bad = form.name.value.trim().length < 2 ? form.name : needEmail && !CF.validEmail(form.email.value) ? form.email : !CF.validPhone(form.phone.value) ? form.phone : form.address.value.trim().length < 3 ? form.address : null;
        [form.name, form.email, form.phone, form.address].forEach(function (x) { x.removeAttribute('aria-invalid'); });
        if (bad) {
          bad.setAttribute('aria-invalid', 'true');
          showErr(bad === form.phone ? 'Add a 7 digit Maldives phone number.' : bad === form.email ? 'Add your email. Your booking details go there.' : bad === form.name ? (form.kind.value === 'business' ? 'Add the business name.' : 'Add your name.') : 'Add your building and flat.');
          bad.focus();
          return false;
        }
        $('#err2').hidden = true;
      }
      return true;
    }
    function showErr(t) { var e = $('#err2'); e.textContent = t; e.hidden = false; }
    function go(n, quiet) {
      step = n;
      panels.forEach(function (p, k) { p.hidden = k !== n; });
      lis.forEach(function (l, k) { l.className = k === n ? 'on' : k < n ? 'ok' : ''; });
      $('#back').hidden = n === 0; $('#mBack').hidden = n === 0;
      $('#mStep').textContent = 'Step ' + (n + 1) + ' of ' + panels.length;
      summary(); setNext();
      var top = $('#steps').getBoundingClientRect().top + scrollY - 100;
      if (scrollY > top) window.scrollTo({ top: top, behavior: reduce ? 'auto' : 'smooth' });
      var h = panels[n].querySelector('h2'); if (h && !quiet) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    }
    function next() {
      if (busy || !valid(step)) return;
      if (step === 1 && !acct) { // prices and times are open to everyone; sending a request needs an account
        location.href = 'account.html?next=' + encodeURIComponent('book.html?service=' + state.service + '&option=' + state.option + (state.addons.length ? '&addons=' + state.addons.join(',') : '') + '&date=' + state.date + '&slot=' + state.slot + (state.kind ? '&btype=' + state.kind : '') + (q.get('area') ? '&area=' + q.get('area') : '') + '&step=2');
        return;
      }
      if (step < panels.length - 1) return go(step + 1);
      submit();
    }
    $('#next').addEventListener('click', next);
    $('#mNext').addEventListener('click', next);
    $('#back').addEventListener('click', function () { go(step - 1); });
    $('#mBack').addEventListener('click', function () { go(step - 1); });

    /* ---------- book ---------- */
    function submit() {
      busy = true; setNext();
      var method = form.method.value, slip = form.slip && form.slip.files && form.slip.files[0];
      var biz = form.kind.value === 'business';
      var input = {
        name: form.name.value.trim(), phone: form.phone.value, email: acct ? (acct.email || CF.auth.email()) : form.email.value.trim(),
        business: biz, contact: biz ? form.contact.value.trim() : '', area: state.area, address: form.address.value.trim(),
        service: state.service, option: state.option, addons: state.addons,
        date: state.date, slot: state.slot, method: method, notes: [kindOf(CF.service(state.service)) && !kindOf(CF.service(state.service)).options ? 'Type: ' + kindOf(CF.service(state.service)).name + '.' : '', form.notes.value.trim()].filter(Boolean).join(' '), slip: slip || false
      };
      CF.api.createBooking(input).then(function (b) {
        try { localStorage.setItem(ME, JSON.stringify({ email: CF.normEmail(input.email), phone: CF.normPhone(input.phone), name: input.name, area: input.area, address: input.address, business: input.business, contact: input.contact })); } catch (e) { }
        done(b, method, input.email);
      }, function (e) {
        busy = false; setNext();
        if (e.code === 'full' || e.code === 'friday' || e.code === 'past' || e.code === 'closed') {
          state.slot = '';
          return CF.ready('customer').then(function () { renderSlots(); go(1); var er = $('#err1'); er.textContent = CF.problem(e); er.hidden = false; });
        }
        showErr(CF.problem(e));
        if (e.code === 'sign_in') $('#err2').innerHTML += ' <a href="account.html">Sign in</a>';
      });
    }
    function done(b, method, email) {
      var s = CF.service(b.service), o = CF.option(b.service, b.option), em = CF.normEmail(email);
      var wa = 'https://wa.me/' + D.phoneIntl + '?text=' + encodeURIComponent('Hi Clean Force, my booking is ' + b.id + '.' + (method === 'transfer' ? CF.hasBank() ? ' Sending the transfer slip.' : ' Please send me the bank details.' : ''));
      $('#flow').hidden = true; $('#mbar').hidden = true;
      var el = $('#done'); el.hidden = false;
      el.innerHTML = '<div class="done-box"><div class="tick">' + CF.icon.tick + '</div>' +
        '<h1 tabindex="-1">Request sent.</h1><p class="lead">' + (method === 'transfer' && CF.hasBank() ? 'Pay by transfer and upload the slip in My bookings. ' : method === 'transfer' ? 'We send you our bank details. ' : 'Our office will arrange the payment with you. ') + 'Your visit is confirmed once it is paid.</p>' +
        '<span class="num">' + b.id + '</span>' +
        '<dl><dt>Clean</dt><dd>' + esc(s.name) + (kindOf(s) && !kindOf(s).options ? ' (' + esc(kindOf(s).name.toLowerCase()) + ')' : '') + ', ' + esc(o.name.toLowerCase()) + (b.addons.length ? ' + ' + esc(CF.addonText(b.addons).toLowerCase()) : '') + '</dd><dt>When</dt><dd>' + CF.relDay(b.date) + ', ' + CF.bookingTime(b) + '</dd>' +
        '<dt>Where</dt><dd>' + esc(b.address) + ', ' + esc(CF.area(b.area).name) + '</dd><dt>Pay</dt><dd>' + (method === 'cash' ? 'Cash, before the visit' : 'Bank transfer') + '</dd>' +
        '<dt>Total</dt><dd><b>' + CF.money(b.price) + '</b></dd></dl>' +
        (method === 'transfer' && CF.hasBank() ? '<div class="bankbox" style="text-align:left;margin-top:16px"><span>' + esc(D.bank.name) + ' &middot; ' + esc(D.bank.holder) + '. Put <b>' + b.id + '</b> in the remarks.</span><span><code>' + D.bank.account + '</code><button class="copy" type="button" id="copyAcc2">Copy</button></span></div>' : '') +
        '<div class="acts">' + CF.btn('Track it', 'track.html?id=' + b.id + '&contact=' + encodeURIComponent(em)) +
        '<a class="btn btn-line plain" href="account.html">My bookings</a>' +
        '<a class="btn btn-line plain" href="' + wa + '" target="_blank" rel="noopener">' + (method === 'transfer' && CF.hasBank() ? 'WhatsApp the slip' : 'WhatsApp us') + '</a></div></div>';
      var c2 = $('#copyAcc2'); if (c2) c2.addEventListener('click', function () { copy(c2); });
      window.scrollTo(0, 0); $('h1', el).focus();
    }

    renderOptions();
    $('#bankBox').hidden = form.method.value !== 'transfer';
    CF.onChange(function () { if (busy || !$('#done').hidden) return; if (state.slot && CF.slotState(state.date, state.slot, null, mins()).k !== 'open') { state.slot = ''; if (step === 2) { go(1, true); $('#err1').textContent = 'That time was just taken. Pick another.'; $('#err1').hidden = false; } } renderSlots(); summary(); }); // the office changed the schedule
    go(acct && q.get('step') === '2' && state.date && state.slot ? 2 : 0, true);
    var wf = $('.wa-float'); if (wf) wf.classList.add('lift');
  }, function () {
    document.body.classList.add('can-book');
    $('#flow').innerHTML = '<h1>Book a clean</h1><p class="lead">We could not load the booking page. Call or WhatsApp ' + D.phone + '.</p>';
  });
})();
