/* Clean Force: track a booking with its number and the email or phone it was booked with. */
(function () {
  var CF = window.CF, D = window.CF_DATA, $ = CF.$, esc = CF.esc;
  var f = $('#trkForm'), out = $('#trkOut'), er = $('#trkErr');
  function show(r) {
    var b = r.booking, s = CF.service(b.service), o = CF.option(b.service, b.option);
    var idx = CF.stage(b), cancelled = b.status === 'cancelled', due = CF.due(b);
    var prog = cancelled ? '<p class="badge cancelled" style="margin-top:16px">Cancelled</p>' :
      '<ol class="prog">' + CF.STAGES.map(function (n, i) { return '<li class="' + (i < idx || b.status === 'done' ? 'ok' : i === idx ? 'now' : '') + '">' + n + (i === idx && i !== 1 ? ' <span class="muted" style="font-weight:400">&middot; ' + (i ? CF.stageName(b).toLowerCase() : 'confirmed once paid') + '</span>' : '') + '</li>'; }).join('') + '</ol>';
    out.innerHTML = '<div class="tcard">' +
      '<div class="card"><p class="muted" style="font-size:14px">' + b.id + ' &middot; ' + esc(r.customer.name.split(' ')[0]) + '</p><h2 style="font-size:clamp(28px,3vw,40px);letter-spacing:-.04em;margin-top:6px">' + CF.relDay(b.date) + ', ' + CF.slotLabel(b.slot) + '</h2>' + prog + '</div>' +
      '<div class="card"><dl class="kv"><dt>Clean</dt><dd>' + esc(s.name) + ', ' + esc(o.name.toLowerCase()) + '</dd><dt>Where</dt><dd>' + esc(b.address) + ', ' + esc(CF.area(b.area).name) + '</dd>' +
      '<dt>Total</dt><dd><b>' + CF.money(b.price) + '</b> ' + (cancelled ? '' : due ? '<span class="badge ' + (b.status === 'done' ? 'due' : '') + '">' + 'To confirm: ' + (b.method === 'cash' ? 'cash' : 'bank transfer') + '</span>' : '<span class="badge paid">Paid</span>') + '</dd></dl>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:22px">' + CF.btn('My bookings', 'account.html', 'btn-sm') + '<a class="btn btn-line btn-sm plain" href="https://wa.me/' + D.phoneIntl + '?text=' + encodeURIComponent('Hi Clean Force, about booking ' + b.id) + '" target="_blank" rel="noopener">WhatsApp us</a></div></div>' +
      '</div>';
  }
  function lookup(id, phone) {
    er.hidden = true;
    return CF.api.track(id, phone).then(function (r) {
      if (!r) { out.innerHTML = ''; er.textContent = 'No booking with that number and that email or phone. Check both and try again.'; er.hidden = false; return; }
      show(r);
    }, function (e) { er.textContent = CF.problem(e); er.hidden = false; });
  }
  CF.ready('public').then(function () {
    var cIn = f.elements.namedItem('contact');
    f.addEventListener('submit', function (e) { e.preventDefault(); lookup(f.elements.namedItem('id').value, cIn.value); });
    var q = new URLSearchParams(location.search), qc = q.get('contact') || q.get('phone') || '';
    if (q.get('id')) { f.elements.namedItem('id').value = q.get('id'); cIn.value = qc; if (qc) lookup(q.get('id'), qc); }
    CF.onChange(function () { if (out.innerHTML && f.elements.namedItem('id').value) lookup(f.elements.namedItem('id').value, cIn.value); }); // the office moved it on
    if (CF.isDemo()) {
      var db = CF.db(), c = CF.customerByPhone('7771234', db);
      var up = c && CF.bookingsOf(c.id, db).filter(function (b) { return b.date >= CF.today() && b.status !== 'cancelled'; })[0];
      if (up) { var h = $('#trkHint'); h.innerHTML = 'Demo: try <b>' + up.id + '</b> with <b>aishath@example.com</b>.'; h.hidden = false; }
    }
  }, function () { f.addEventListener('submit', function (e) { e.preventDefault(); }); er.textContent = 'We could not connect. Call or WhatsApp ' + D.phone + '.'; er.hidden = false; });
})();
