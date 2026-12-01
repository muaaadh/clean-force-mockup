/* Clean Force: the full price list. No login needed. */
(function () {
  var CF = window.CF, D = window.CF_DATA, $ = CF.$, esc = CF.esc;
  function draw() {
    var db = CF.db();
    $('#svNav').innerHTML = CF.catalogue(db).map(function (s) { return '<a href="#' + s.id + '">' + CF.ico(s.id) + esc(s.label || s.name) + '</a>'; }).join('');
    $('#svList').innerHTML = CF.catalogue(db).map(function (s) {
      var priced = CF.fromPrice(s.id, db);
      return '<section class="svc" id="' + s.id + '"><div class="ph"><img src="' + s.img + '" alt="" loading="lazy"></div><div class="bd"><h2>' + esc(s.label || s.name) + '</h2><p class="muted">' + esc(s.short) + '</p>' +
        (priced ? '<ul class="pl">' + s.options.map(function (o) {
          var p = CF.price(s.id, o.id, db), in1 = '<span>' + CF.sizeIcon(s.id, o.id) + '<b>' + esc(o.name) + '</b></span><span class="hr">' + CF.ico('clock') + CF.hours(s.id, o.id) + (s.monthly ? ' a visit' : '') + '</span><span class="m">' + CF.priceText(p) + (p && s.monthly ? '<small>a month</small>' : '') + '</span>';
          return '<li>' + (p ? '<a href="book.html?service=' + s.id + '&option=' + o.id + '" aria-label="Book ' + esc(s.name + ', ' + o.name) + '">' + in1 + '<span class="go">Book</span></a>' : '<a href="' + CF.askHref(s.name + ', ' + o.name) + '" target="_blank" rel="noopener">' + in1 + '<span class="go">Ask</span></a>') + '</li>';
        }).join('') + '</ul>' : '<p class="askp">The price depends on the place. Tell us the size and we will give you one.</p>') +
        '<ul class="inc">' + s.incl.map(function (x) { return '<li>' + CF.icon.tick + esc(x) + '</li>'; }).join('') + '</ul>' +
        (s.kinds ? s.kinds.map(function (k) { return CF.scope(k.id, k.name + ': what’s included and what’s not', false); }).join('') : CF.scope(s.id, 'What’s included and what’s not', location.hash === '#' + s.id)) +
        (priced ? CF.btn('Book ' + s.name.toLowerCase(), 'book.html?service=' + s.id) : CF.btn(CF.ask, CF.askHref(s.name), '', ' target="_blank" rel="noopener"')) + '</div></section>';
    }).join('');
  }
  CF.ready('public').then(function () { draw(); CF.onChange(draw); var t = location.hash && document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); },
    function () { $('#svList').innerHTML = '<p class="lead">We could not load the prices. Call or WhatsApp ' + D.phone + '.</p>'; });
})();
