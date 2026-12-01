/* Clean Force PDFs: invoices, quotes, receipts and reports, made in the browser and downloaded as real files.
   jsPDF is loaded only when a PDF is asked for. */
(function () {
  var CF = window.CF, D = window.CF_DATA, money = CF.money;
  var BASE = (document.currentScript && document.currentScript.src || 'assets/js/pdf.js').replace(/assets\/js\/[^/]*$/, 'assets/');
  var lib = null, logo = null;
  function load() {
    if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
    return lib || (lib = new Promise(function (ok, no) { var s = document.createElement('script'); s.src = BASE + 'vendor/jspdf.umd.min.js'; s.onload = function () { ok(window.jspdf.jsPDF); }; s.onerror = function () { lib = null; no(CF.err('network')); }; document.head.appendChild(s); }));
  }
  function getLogo() {
    return logo || (logo = new Promise(function (ok) {
      var im = new Image();
      im.onload = function () { try { var w = im.naturalWidth || 400, h = im.naturalHeight || 300, c = document.createElement('canvas'); c.width = 700; c.height = Math.round(700 * h / w); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok({ d: c.toDataURL('image/png'), r: h / w }); } catch (e) { ok(null); } };
      im.onerror = function () { ok(null); };
      im.src = BASE + 'brand/logo-light-full.svg';
    }));
  }
  // the built-in PDF fonts cover Latin letters (Malé, Vilimalé); anything else would print as garbage
  function t(s) { return String(s == null ? '' : s).replace(/[–—−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e\xa0-\xff\n]/g, '?'); }
  function fits(v) { return !/[^\x00-\xff‐-•−]/.test(JSON.stringify(v)); }
  function full(iso) { return CF.parse(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  var INK = [11, 16, 64], MUTE = [99, 107, 143], LINE = [223, 231, 241], BLUE = [31, 69, 224];

  /* an invoice for a booking always shows the booking's own lines and payments */
  CF.docView = function (d, db) {
    db = db || CF.db();
    var b = d.bookingId && CF.booking(d.bookingId, db), v = {}; for (var k in d) v[k] = d[k];
    v.paid = d.status === 'paid' ? CF.docTotal(d) : 0;
    if (b) {
      var s = CF.service(b.service), o = CF.option(b.service, b.option), ad = CF.addonCounts(b.addons).map(function (x) { return { d: x.a.name, q: x.n, p: x.a.price }; }), sum = ad.reduce(function (n, i) { return n + i.p * i.q; }, 0);
      var line = s.name + ', ' + o.name + ' (' + b.id + ', ' + CF.fmtDate(b.date) + ')';
      v.items = sum <= b.price ? [{ d: line, q: 1, p: b.price - sum }].concat(ad) : [{ d: line, q: 1, p: b.price }];
      v.discount = 0; v.paid = CF.paid(b);
      if (d.status !== 'void') v.status = b.status === 'cancelled' ? 'void' : CF.due(b) ? 'unpaid' : 'paid';
    }
    v.total = CF.docTotal(v); v.due2 = v.status === 'void' ? 0 : Math.max(0, v.total - v.paid);
    return v;
  };
  /* the receipt of a booking, in the same shape */
  CF.receiptView = function (b, c) {
    var v = CF.docView({ id: b.id, kind: 'receipt', bookingId: b.id, name: c.name, email: c.email || '', phone: c.phone, address: b.address, date: b.date, due: b.date, items: [], discount: 0, notes: '', status: 'unpaid' });
    v.payments = b.payments; return v;
  };

  function build(v) {
    return Promise.all([load(), getLogo()]).then(function (r) {
      var p = new r[0]({ unit: 'mm', format: 'a4' }), L = 18, R = 192, y = 18, isQ = v.kind === 'quote', isR = v.kind === 'receipt';
      var font = function (size, bold, col) { p.setFont('helvetica', bold ? 'bold' : 'normal'); p.setFontSize(size); p.setTextColor.apply(p, col || INK); };
      var put = function (s, x, yy, o) { p.text(t(s), x, yy, o); };
      p.setProperties({ title: v.id + ' Clean Force', author: 'Clean Force' });
      if (r[1]) p.addImage(r[1].d, 'PNG', L, y - 4, 34, 34 * r[1].r);
      font(24, true); put(isQ ? 'Quotation' : isR ? 'Receipt' : 'Invoice', R, y + 5, { align: 'right' });
      font(11, true, BLUE); put(v.id, R, y + 12, { align: 'right' });
      if (v.status === 'void' || (!isQ && v.total > 0 && !v.due2)) { font(11, true, v.status === 'void' ? [196, 44, 58] : [12, 138, 92]); put(v.status === 'void' ? 'VOID' : 'PAID', R, y + 19, { align: 'right' }); }
      y = 56;
      var col = function (x, w, head, lines) { font(8.5, false, MUTE); put(head, x, y); var yy = y + 5; lines.forEach(function (l, i) { if (!l) return; font(10, i === 0); p.splitTextToSize(t(l), w).forEach(function (q) { p.text(q, x, yy); yy += 4.8; }); }); return yy; };
      var a = col(L, 66, isQ ? 'For' : isR ? 'Customer' : 'Bill to', [v.name, v.address, v.phone ? '+960 ' + v.phone : '', v.email]);
      var c = col(92, 52, 'From', [D.bank.holder, 'Malé, Maldives', '+960 ' + D.phone]);
      var e = col(152, 40, isR ? 'Visit' : 'Date', [full(v.date)]);
      if (!isR) { font(8.5, false, MUTE); put(isQ ? 'Valid until' : 'Due', 152, e + 2); font(10, true); put(full(v.due), 152, e + 7); e += 9; }
      y = Math.max(a, c, e) + 8;
      var head = function () { font(8.5, true, MUTE); put('Description', L, y); put('Qty', 132, y, { align: 'right' }); put('Price', 162, y, { align: 'right' }); put('Amount', R, y, { align: 'right' }); p.setDrawColor.apply(p, INK); p.setLineWidth(.4); p.line(L, y + 2.5, R, y + 2.5); y += 9; };
      var room = function (h, again) { if (y + h < 280) return; p.addPage(); y = 22; if (again) head(); };
      head();
      v.items.forEach(function (i) {
        font(10); var ls = p.splitTextToSize(t(i.d), 100); room(ls.length * 5 + 6, true); font(10);
        ls.forEach(function (q, n) { p.text(q, L, y + n * 5); });
        put(i.q, 132, y, { align: 'right' }); put(money(i.p), 162, y, { align: 'right' }); put(money(i.q * i.p), R, y, { align: 'right' });
        y += ls.length * 5 + 1; p.setDrawColor.apply(p, LINE); p.setLineWidth(.2); p.line(L, y, R, y); y += 6;
      });
      room(60); y += 2;
      var sum = function (l, n, big) { font(big ? 13 : 10, big); put(l, 150, y, { align: 'right' }); put(n, R, y, { align: 'right' }); y += big ? 8 : 6.5; };
      if (v.discount) sum('Discount', '- ' + money(v.discount));
      sum('Total', money(v.total), true);
      if (isR) (v.payments || []).forEach(function (x) { room(10); sum('Paid ' + full(x.date) + ', ' + (x.method === 'cash' ? 'cash' : 'transfer'), '- ' + money(x.amt)); });
      else if (!isQ && v.paid) sum('Paid', '- ' + money(v.paid));
      if (!isQ && v.paid) sum('Balance', money(v.due2), true);
      y += 6;
      if (v.notes) { font(10); p.splitTextToSize(t(v.notes), R - L).forEach(function (q) { room(6); font(10); p.text(q, L, y); y += 5; }); y += 5; }
      if (!isR && v.status !== 'void' && CF.hasBank()) { room(30); font(8.5, false, MUTE); put('Bank transfer', L, y); font(10); put(D.bank.name + ', ' + D.bank.holder, L, y + 5); font(12, true); put(D.bank.account, L, y + 11); font(9.5, false, MUTE); put('Put ' + v.id + ' in the remarks.', L, y + 16.5); }
      var n = p.getNumberOfPages(); for (var k = 1; k <= n; k++) { p.setPage(k); font(8.5, false, MUTE); put('Clean Force, professional cleaning services. Call or WhatsApp ' + D.phone + '.', L, 289); if (n > 1) put(k + ' / ' + n, R, 289, { align: 'right' }); }
      return p;
    });
  }
  /* rows: array of arrays; right: indexes of right-aligned columns; w: column widths in mm (sum 174) */
  function report(o) {
    return Promise.all([load(), getLogo()]).then(function (r) {
      var p = new r[0]({ unit: 'mm', format: 'a4' }), L = 18, R = 192, y = 20, xs = [], x = L;
      o.w.forEach(function (w) { xs.push(x); x += w; });
      var font = function (size, bold, col) { p.setFont('helvetica', bold ? 'bold' : 'normal'); p.setFontSize(size); p.setTextColor.apply(p, col || INK); };
      if (r[1]) p.addImage(r[1].d, 'PNG', R - 28, y - 8, 28, 28 * r[1].r);
      font(20, true); p.text(t(o.title), L, y); font(11, false, MUTE); p.text(t(o.sub), L, y + 7); y += 20;
      (o.kpis || []).forEach(function (k, i) { var kx = L + i * 44; font(8.5, false, MUTE); p.text(t(k[0]), kx, y); font(13, true); p.text(t(k[1]), kx, y + 6.5); }); y += 18;
      var row = function (c, bold) { c.forEach(function (s, i) { var rt = o.right.indexOf(i) > -1; s = t(s); font(9, bold || false, bold ? MUTE : INK); while (p.getTextWidth(s) > o.w[i] - 3 && s.length > 4) s = s.slice(0, -4) + '...'; p.text(s, rt ? xs[i] + o.w[i] : xs[i], y, rt ? { align: 'right' } : undefined); }); p.setDrawColor.apply(p, bold ? INK : LINE); p.setLineWidth(.2); p.line(L, y + 2, R, y + 2); y += 6.6; };
      row(o.head, true);
      o.rows.forEach(function (c) { if (y > 278) { p.addPage(); y = 20; row(o.head, true); } row(c); });
      if (!o.rows.length) { font(10, false, MUTE); p.text('Nothing in this period.', L, y); }
      var n = p.getNumberOfPages(); for (var k = 1; k <= n; k++) { p.setPage(k); font(8.5, false, MUTE); p.text('Clean Force, ' + full(CF.today()), L, 289); p.text(k + ' / ' + n, R, 289, { align: 'right' }); }
      return p;
    });
  }
  function save(p, name) {
    var blob = p.output('blob'), a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  CF.pdf = {
    ok: fits, // false when the text needs letters the PDF fonts don't have (then print instead)
    name: function (v) { return 'Clean-Force-' + v.id + (v.kind === 'receipt' ? '-receipt' : '') + '.pdf'; },
    download: function (v) { return build(v).then(function (p) { save(p, CF.pdf.name(v)); }); },
    file: function (v) { return build(v).then(function (p) { return new File([p.output('blob')], CF.pdf.name(v), { type: 'application/pdf' }); }); },
    canShare: function () { try { return !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }); } catch (e) { return false; } },
    report: function (o) { return report(o).then(function (p) { save(p, o.file); }); }
  };
})();
