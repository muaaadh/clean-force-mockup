/* Clean Force: public schedule. Which times are free; nothing about who booked. */
(function () {
  var CF = window.CF, D = window.CF_DATA, $ = CF.$;
  var host = $('#sched'), cal = null;
  var q = new URLSearchParams(location.search);
  function cta(date, slot) {
    if (!slot) return '<p class="cal-hint" style="margin-top:14px">Pick an open time to book it.</p>';
    var keep = ['service', 'option', 'addons'].map(function (k) { return q.get(k) ? '&' + k + '=' + encodeURIComponent(q.get(k)) : ''; }).join('');
    return '<div class="cal-cta">' + CF.btn('Book ' + CF.relDay(date) + ', ' + slot, 'book.html?date=' + date + '&slot=' + slot + keep) + '</div>';
  }
  function stamp() { var n = CF.mvNow(); $('#schUpd').textContent = 'Updated ' + CF.pad(n.getHours()) + ':' + CF.pad(n.getMinutes()); }
  CF.ready('public').then(function () {
    var first = null, t = CF.today();
    for (var d = 1; d <= D.bookAhead && !first; d++) { var dd = CF.addDays(t, d); if (D.slots.some(function (s) { var k = CF.slotState(dd, s).k; return k === 'open'; })) first = dd; }
    cal = CF.calendar(host, { date: q.get('date') || first || CF.addDays(t, 1), onPick: function () { }, cta: cta });
    stamp();
    var redraw = function () { var g = cal.get(); cal.set(g.date, g.slot && CF.slotState(g.date, g.slot).k.match(/open|few/) ? g.slot : ''); stamp(); };
    // changes arrive live; also check every minute and when the tab comes back, in case the connection dropped
    var refresh = function () { CF.ready('public').then(redraw, function () { /* offline: keep what is shown */ }); };
    setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
    CF.onChange(redraw); // the data is already fresh: asking for it again would reconnect and fire this again
  }, function () { host.innerHTML = '<p class="lead">We could not load the schedule. Call or WhatsApp ' + D.phone + '.</p>'; });
})();
