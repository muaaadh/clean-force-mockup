/* Clean Force calendar: a month of days and, for the chosen day, its start times.
   Shows only whether a time is open, nearly full, booked or closed. Never who booked it.
   CF.calendar(host, {
     date, slot,          chosen day / time (optional)
     onPick(date, slot),  called when a free time is chosen; without it times are shown but not chosen
     mine: [booking],     the signed-in customer's own visits, marked "Your visit"
     from, to,            first and last day that can be shown (defaults: today .. today + bookAhead)
     selfId,              a booking being moved (its own place does not count as taken)
     minutes,             how long the job is (a number or a function): only times a crew is free for that long are open,
                          and each time shows when the job ends. Without it: a clean of D.defaultMinutes, start times only
     cta(date, slot)      optional: html for a button under the times (schedule page)
   }) -> { render(), set(date, slot) } */
(function () {
  var CF = window.CF, D = window.CF_DATA, esc = CF.esc;
  var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function ym(d) { return d.slice(0, 7); }
  function monthLabel(m) { var p = m.split('-'); return new Date(+p[0], +p[1] - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }); }
  function shiftM(m, n) { var p = m.split('-'), d = new Date(+p[0], +p[1] - 1 + n, 1); return d.getFullYear() + '-' + CF.pad(d.getMonth() + 1); }

  /* state of one time on one day */
  CF.slotState = function (date, slot, selfId, min) {
    var db = CF.db(), t = CF.today();
    if (date <= t) return { k: 'past', t: date === t ? 'Today' : 'Past' };
    if (date > CF.addDays(t, D.bookAhead)) return { k: 'past', t: 'Not open yet' };
    var why = CF.slotProblem(date, slot, selfId, db, min);
    if (why === 'friday') return { k: 'closed', t: window.CF_DATA.fridayFrom >= '24:00' ? 'Closed on Fridays' : 'Friday prayer' };
    if (why === 'closed') return { k: 'closed', t: 'Closed' };
    if (why === 'full') return { k: 'full', t: 'Booked' };
    return { k: 'open', t: 'Open' };
  };
  /* a whole day: open (all free), some (part booked), full (nothing free), closed, past */
  CF.dayState = function (date, selfId, min) {
    var ks = D.slots.map(function (s) { return CF.slotState(date, s, selfId, min).k; });
    if (ks[0] === 'past') return 'past';
    if (CF.dayClosed(date)) return 'closed';
    var free = ks.filter(function (k) { return k === 'open' || k === 'few'; }).length;
    if (!free) return ks.every(function (k) { return k === 'closed'; }) ? 'closed' : 'full';
    return free === ks.filter(function (k) { return k !== 'closed'; }).length && ks.indexOf('few') < 0 ? 'open' : 'some';
  };

  CF.calendar = function (host, o) {
    o = o || {};
    var t = CF.today();
    var from = o.from || t, to = o.to || CF.addDays(t, D.bookAhead);
    var st = { date: o.date || '', slot: o.slot || '', m: ym(o.date || (o.mine && o.mine.length ? nextMine() : '') || CF.addDays(t, 1)) };
    function nextMine() { var up = (o.mine || []).filter(function (b) { return b.date >= t && b.status !== 'cancelled'; }).sort(function (a, b) { return a.date.localeCompare(b.date); })[0]; return up ? up.date : ''; }
    function mineOn(d) { return (o.mine || []).filter(function (b) { return b.date === d && b.status !== 'cancelled'; }); }
    host.classList.add('cal');
    function mins() { return (typeof o.minutes === 'function' ? o.minutes() : o.minutes) || 0; }

    function render() {
      var p = st.m.split('-'), first = new Date(+p[0], +p[1] - 1, 1), days = new Date(+p[0], +p[1], 0).getDate();
      var canPrev = st.m > ym(from), canNext = st.m < ym(to);
      var h = '<div class="cal-m"><div class="cal-h"><button type="button" class="cal-nav" data-m="-1" aria-label="Previous month"' + (canPrev ? '' : ' disabled') + '>' + CF.icon.back + '</button>' +
        '<b aria-live="polite">' + monthLabel(st.m) + '</b><button type="button" class="cal-nav nx" data-m="1" aria-label="Next month"' + (canNext ? '' : ' disabled') + '>' + CF.icon.back + '</button></div>' +
        '<div class="cal-g" role="grid" aria-label="' + monthLabel(st.m) + '">' + WD.map(function (w) { return '<span class="wd" aria-hidden="true">' + w.slice(0, 2) + '</span>'; }).join('');
      // in the first month, skip whole weeks that are already over
      var d0 = 1;
      if (st.m === ym(from)) { var fd = CF.parse(from); d0 = Math.max(1, fd.getDate() - fd.getDay()); }
      var lead = new Date(+p[0], +p[1] - 1, d0).getDay();
      for (var i = 0; i < lead; i++) h += '<span></span>';
      for (var d = d0; d <= days; d++) {
        var iso = st.m + '-' + CF.pad(d), inRange = iso >= from && iso <= to, ds = inRange ? CF.dayState(iso, o.selfId, mins()) : 'out', mine = mineOn(iso);
        var bars = inRange && ds !== 'past' ? '<i class="bars">' + D.slots.map(function (s) { return '<i class="' + CF.slotState(iso, s, o.selfId, mins()).k + '"></i>'; }).join('') + '</i>' : '';
        var lbl = CF.fmtDate(iso, true) + ', ' + ({ open: 'open', some: 'some times left', full: 'fully booked', closed: 'closed', past: '', out: '' }[ds] || '') + (mine.length ? ', your visit' : '');
        h += '<button type="button" class="day d-' + ds + (iso === st.date ? ' on' : '') + (iso === t ? ' today' : '') + (mine.length ? ' mine' : '') + '" data-d="' + iso + '"' +
          (ds === 'out' ? ' disabled' : '') + ' aria-label="' + esc(lbl) + '" aria-pressed="' + (iso === st.date) + '"><span>' + d + '</span>' + bars + '</button>';
      }
      h += '</div><div class="cal-key" aria-hidden="true"><span><i class="open"></i>Open</span><span><i class="full"></i>Booked</span><span><i class="closed"></i>Closed</span></div></div>';
      h += '<div class="cal-s">' + slotsHtml() + '</div>';
      host.innerHTML = h;
    }
    function slotsHtml() {
      if (!st.date) return '<p class="cal-hint">Pick a day to see its times.</p>';
      var mine = mineOn(st.date);
      var h = '<p class="cal-day">' + CF.relDay(st.date) + (CF.relDay(st.date).indexOf(' ') < 0 ? ' <span>' + CF.fmtDate(st.date) + '</span>' : '') + '</p>';
      var block = (CF.db().blocks || []).filter(function (x) { return x.date === st.date && !x.slot; })[0];
      if (block) h += '<p class="cal-note">Closed' + (block.note ? ': ' + esc(block.note) : '') + '</p>';
      h += '<div class="cal-times" role="radiogroup" aria-label="Time">' + D.slots.map(function (s) {
        var ss = CF.slotState(st.date, s, o.selfId, mins()), own = mine.filter(function (b) { return b.slot === s; })[0];
        var free = ss.k === 'open' || ss.k === 'few', pick = free && !!o.onPick;
        return '<button type="button" class="tm t-' + (own ? 'mine' : ss.k) + (st.slot === s ? ' on' : '') + '" data-s="' + s + '"' + (pick ? '' : ' aria-disabled="true"') +
          ' role="radio" aria-checked="' + (st.slot === s) + '"><b>' + CF.slotLabel(s, own ? CF.bookingMinutes(own) : mins()) + '</b><small>' + (own ? 'Your visit' : ss.t) + '</small></button>';
      }).join('') + '</div>';
      if (o.cta) h += o.cta(st.date, st.slot) || '';
      return h;
    }
    host.addEventListener('click', function (e) {
      var nav = e.target.closest('.cal-nav'); if (nav && !nav.disabled) { st.m = shiftM(st.m, +nav.dataset.m); render(); return; }
      var day = e.target.closest('.day'); if (day && !day.disabled) {
        st.date = day.dataset.d; if (st.slot && CF.slotState(st.date, st.slot, o.selfId, mins()).k.match(/past|full|closed/)) st.slot = '';
        render(); if (o.onDay) o.onDay(st.date);
        var s1 = host.querySelector('.cal-s'); if (s1 && window.innerWidth < 760) s1.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      var tm = e.target.closest('.tm'); if (tm && tm.getAttribute('aria-disabled') !== 'true' && o.onPick) { st.slot = tm.dataset.s; render(); o.onPick(st.date, st.slot); var f = host.querySelector('.tm.on'); if (f) f.focus(); }
    });
    host.addEventListener('keydown', function (e) {
      var day = e.target.closest('.day'); if (!day) return;
      var n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; if (!n) return;
      e.preventDefault();
      var d = CF.addDays(day.dataset.d, n); if (d < from || d > to) return;
      if (ym(d) !== st.m) { st.m = ym(d); render(); }
      var b = host.querySelector('.day[data-d="' + d + '"]'); if (b) b.focus();
    });
    render();
    return { render: render, set: function (d, s) { if (d && d !== st.date) st.m = ym(d); st.date = d || ''; st.slot = s || ''; render(); }, get: function () { return { date: st.date, slot: st.slot }; } };
  };
})();
