/* Clean Force: Supabase driver. Loaded by store.js when CF_CONFIG.backend = 'supabase'.
   Implements the same methods, return shapes and error codes as the local driver in store.js,
   on top of supabase/migrations/*.sql (tables, row level security and functions).

   Scopes for CF.ready(scope):
     public, book  prices, slot counts and closed days; plus the signed-in customer's own row (for CF.auth.me)
     customer      the signed-in customer's own row, bookings and payments, plus prices, slot counts and closed days
     staff         everything, kept live with Supabase Realtime

   Customers sign in with a 6 digit code sent to their email (Supabase Auth, sent through Resend SMTP).
   Staff sign in with email + password. */
window.CF_SUPABASE_DRIVER = function (CF, CONF, D) {
  'use strict';
  // The admin keeps its own session, so signing in to the customer portal in the same browser never signs staff out.
  var isAdmin = typeof location !== "undefined" && /\/admin\//.test(location.pathname);
  var sb = window.supabase.createClient(CONF.supabaseUrl, CONF.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: isAdmin ? 'cleanforce.staff.auth' : 'cleanforce.auth' }
  });
  var BCOLS = 'id,customer_id,service,option,addons,price,date,slot,minutes,area,address,status,team,method,source,created,notes,slip_path';
  var CCOLS = 'id,name,email,phone,area,address,business,contact,since,notes,user_id';
  var PCOLS = 'id,booking_id,amt,paid_on,method';
  var DCOLS = 'id,kind,customer_id,booking_id,name,email,phone,address,date,due,items,discount,notes,status,paid_on,method', ECOLS = 'id,date,category,vendor,note,amt,method';
  function mapD(r) { return { id: r.id, kind: r.kind, customerId: r.customer_id || '', bookingId: r.booking_id || '', name: r.name, email: r.email, phone: r.phone, address: r.address, date: r.date, due: r.due, items: r.items, discount: r.discount, notes: r.notes, status: r.status, paidOn: r.paid_on || '', method: r.method || '' }; }
  function mapE(r) { return { id: String(r.id), date: r.date, category: r.category, vendor: r.vendor, note: r.note, amt: r.amt, method: r.method }; }
  function put(list, x) { for (var i = 0; i < list.length; i++) if (list[i].id === x.id) { list[i] = x; return x; } list.push(x); return x; }
  var snap = empty(), scopeNow = 'public', me = null, staffRow = null, sessEmail = '';
  var fns = [], channel = null, reloadT = null, quietUntil = 0;

  function empty() { return { customers: [], bookings: [], prices: {}, blocks: [], docs: [], expenses: [], slotFit: {} }; }

  /* ---------- errors ---------- */
  function fail(e) {
    if (e && Object.prototype.hasOwnProperty.call(CF.problemText, e.code)) return e; // already a CF error
    var msg = (e && (e.message || e.error_description || e.msg)) || '';
    var m = /cf:([a-z_]+)/.exec(msg);
    if (m) return CF.err(m[1]);
    if (e && e.code === '23505') return /email/i.test(msg + ' ' + (e.details || '')) ? CF.err('email_taken') : CF.err('invalid', msg);
    if (e && (e.code === '42501' || e.code === 'PGRST116' || e.code === 'PGRST301')) return CF.err('not_found');
    if (/fetch|network|timeout|load failed/i.test(msg) || (e && e.name === 'TypeError')) return CF.err('network');
    var x = CF.err('invalid', msg || 'invalid'); x.cause = e; return x;
  }
  function q(p) {
    return Promise.resolve(p).then(function (r) { if (r && r.error) throw fail(r.error); return r ? r.data : null; }, function (e) { throw fail(e); });
  }
  function rpc(name, args) { return q(sb.rpc(name, args || {})); }
  function reject(code) { return Promise.reject(CF.err(code)); }

  /* ---------- row mapping (database rows -> the shapes the pages use) ---------- */
  function mapC(r) {
    return { id: r.id, name: r.name, email: r.email || '', phone: r.phone, area: r.area, address: r.address || '', business: !!r.business, contact: r.contact || '', since: r.since, notes: r.notes || '', login: !!r.user_id };
  }
  function mapB(r, pays) {
    return {
      id: r.id, customerId: r.customer_id, service: r.service, option: r.option, addons: r.addons || [], price: r.price,
      date: r.date, slot: r.slot, minutes: r.minutes || 0, area: r.area, address: r.address, status: r.status, team: r.team || '', method: r.method,
      payments: pays || [], source: r.source, created: r.created, notes: r.notes || '', slip: !!r.slip_path
    };
  }
  function mapBlock(r) { return { date: r.date, slot: r.slot || '', note: r.note || '' }; }
  function groupPays(rows) {
    var by = {};
    rows.slice().sort(function (a, b) { return a.paid_on < b.paid_on ? -1 : a.paid_on > b.paid_on ? 1 : a.id - b.id; })
      .forEach(function (p) { (by[p.booking_id] = by[p.booking_id] || []).push({ amt: p.amt, date: p.paid_on, method: p.method }); });
    return by;
  }
  function sortSnap() {
    snap.bookings.sort(function (a, b) { return (a.date + a.slot + a.id).localeCompare(b.date + b.slot + b.id); });
    snap.customers.sort(function (a, b) { return (+a.id.slice(1) || 0) - (+b.id.slice(1) || 0); });
    snap.blocks.sort(function (a, b) { return (a.date + a.slot).localeCompare(b.date + b.slot); });
  }
  function putB(b) {
    for (var i = 0; i < snap.bookings.length; i++) if (snap.bookings[i].id === b.id) { snap.bookings[i] = b; return b; }
    snap.bookings.push(b); sortSnap(); return b;
  }
  function putC(c) {
    for (var i = 0; i < snap.customers.length; i++) if (snap.customers[i].id === c.id) { snap.customers[i] = c; return c; }
    snap.customers.push(c); sortSnap(); return c;
  }
  function setMe(c) {
    me = c ? mapC(c) : null;
    if (me && scopeNow === 'customer') snap.customers = [me];
    return me;
  }

  /* ---------- loading ---------- */
  // PostgREST returns at most 1000 rows per request; page through
  function all(table, cols, order) {
    var out = [];
    function page(from) {
      return q(sb.from(table).select(cols).order(order).range(from, from + 999)).then(function (rows) {
        out = out.concat(rows || []);
        return rows && rows.length === 1000 ? page(from + 1000) : out;
      });
    }
    return page(0);
  }
  function loadPrices() {
    return Promise.all([q(sb.from('price_overrides').select('service_id,option_id,price')), loadDurations()]).then(function (r) {
      var m = {};
      (r[0] || []).forEach(function (x) { (m[x.service_id] = m[x.service_id] || {})[x.option_id] = x.price; });
      snap.prices = m;
    });
  }
  // how long each size keeps a crew, and the gap after every job (the office changes them in the admin)
  function loadDurations() {
    return Promise.all([q(sb.from('service_options').select('service_id,id,minutes')), q(sb.from('settings').select('gap_minutes'))]).then(function (r) {
      var m = {};
      (r[0] || []).forEach(function (x) { if (x.minutes) (m[x.service_id] = m[x.service_id] || {})[x.id] = x.minutes; });
      snap.minutes = m;
      if (r[1] && r[1][0] && r[1][0].gap_minutes != null) snap.gap = r[1][0].gap_minutes;
    }, function () { /* the list in data.js */ });
  }
  // phone and bank details: the office's own settings win over the sample ones in data.js
  function loadOffice() {
    return q(sb.from('settings').select('bank_name,bank_account,bank_holder')).then(function (rows) {
      var s = rows && rows[0];
      D.bank = { name: s && s.bank_name || '', account: s && s.bank_account || '', holder: s && s.bank_holder || 'Clean Force' };
    }, function () { D.bank = { name: '', account: '', holder: 'Clean Force' }; }); // never show made-up bank details
  }
  // how long a job could be at each start time on days with jobs; the page never learns how many crews or jobs there are.
  // without: a booking the customer is moving, left out (CF.api.freeTimes)
  var without = '';
  function loadSlots() {
    var t = CF.today(), ex = without;
    return rpc('slot_full', { p_from: t, p_to: CF.addDays(t, D.bookAhead || 30), p_exclude: ex || null }).then(function (rows) {
      var m = {}; (rows || []).forEach(function (r) { m[r.date + ' ' + r.slot] = r.fit; }); snap.slotFit = m; snap.slotFitWithout = ex;
    });
  }
  function loadBlocks() {
    return all('blocks', 'date,slot,note', 'date').then(function (rows) { snap.blocks = rows.map(mapBlock); sortSnap(); });
  }
  function loadAll() {
    return Promise.all([
      all('customers', CCOLS, 'id'),
      all('bookings', BCOLS, 'id'),
      all('payments', PCOLS, 'id'),
      loadPrices(),
      loadBlocks(),
      all('documents', DCOLS, 'id'),
      all('expenses', ECOLS, 'id'),
      all('teams', 'id,name,members,active', 'id')
    ]).then(function (r) {
      snap.docs = r[5].map(mapD); snap.expenses = r[6].map(mapE); snap.teams = r[7];
      var pays = groupPays(r[2]);
      snap.customers = r[0].map(mapC);
      snap.bookings = r[1].map(function (b) { return mapB(b, pays[b.id]); });
      delete snap.slotFit; // staff work free times out from the full booking list
      sortSnap();
    });
  }
  // my_customer() links a confirmed email login to the customer with that email the first time
  function loadMe() { return rpc('my_customer').then(setMe); }
  function loadOwn() {
    return loadMe().then(function () {
      if (!me) { snap.customers = []; snap.bookings = []; return; }
      // own bookings come from a function, so crews and staff notes never reach the browser
      return Promise.all([rpc('my_bookings'), q(sb.from('documents').select(DCOLS).eq('customer_id', me.id))]).then(function (r) {
        snap.customers = [me];
        snap.bookings = (r[0] || []).map(function (j) { return mapB(fromJson(j), j.payments); });
        snap.docs = (r[1] || []).map(mapD);
        sortSnap();
      });
    });
  }
  function session() {
    return sb.auth.getSession().then(function (r) {
      var s = r && r.data ? r.data.session : null;
      sessEmail = s && s.user && s.user.email ? CF.normEmail(s.user.email) : '';
      return s;
    });
  }
  function loadStaffRow(uid) {
    return q(sb.from('staff').select('name,role').eq('user_id', uid).maybeSingle()).then(function (row) {
      staffRow = row ? { name: row.name, role: row.role } : null;
      return staffRow;
    });
  }
  function customerScope() {
    scopeNow = 'customer';
    return Promise.all([loadOwn(), loadSlots(), loadBlocks()]).then(function () { if (me) subscribe(['blocks', 'schedule_tick']); return me; });
  }

  /* ---------- live updates ---------- */
  function fire() { fns.forEach(function (fn) { try { fn(); } catch (e) { setTimeout(function () { throw e; }); } }); }
  var heard = false; // a real change came in since the last reload (not just a connection)
  function stamp() { return JSON.stringify([snap, me]); }
  function reloadSoon(change) {
    if (change) heard = true;
    clearTimeout(reloadT);
    reloadT = setTimeout(function () {
      var silent = Date.now() < quietUntil; // our own write echoing back: refresh, but don't announce it
      var before = stamp(), news = heard; heard = false;
      (scopeNow === 'staff' ? loadAll() : scopeNow === 'customer' ? Promise.all([sessEmail ? loadOwn() : loadPrices(), loadSlots(), loadBlocks()]) : Promise.all([loadPrices(), loadSlots(), loadBlocks()]))
        .then(function () { if (!silent && (news || stamp() !== before)) fire(); }, function () { /* offline: keep the last snapshot */ });
    }, 400);
  }
  function subscribe(tables) {
    unsubscribe();
    channel = sb.channel('cf-' + scopeNow);
    tables.forEach(function (t) { channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, function () { reloadSoon(true); }); });
    channel.subscribe(function (st) { if (st === 'SUBSCRIBED') reloadSoon(false); }); // anything that changed while connecting (or offline) is picked up; pages redraw only if something did
  }
  function unsubscribe() { if (channel) { sb.removeChannel(channel); channel = null; } }
  function wrote() { quietUntil = Date.now() + 2500; }
  sb.auth.onAuthStateChange(function (event, s) {
    if (event === 'SIGNED_OUT') {
      sessEmail = '';
      if (me || staffRow) { me = null; staffRow = null; unsubscribe(); snap = empty(); fire(); }
      return;
    }
    if (s && s.user && s.user.email) sessEmail = CF.normEmail(s.user.email);
  });

  /* ---------- slips ---------- */
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function isFile(file) { return !!file && typeof file === 'object' && 'size' in file; }
  function uploadSlip(file) {
    if (!isFile(file)) return Promise.resolve(null);
    var ext = ((file.name || '').split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
    var path = 'pending/' + uid() + '.' + ext, TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif', pdf: 'application/pdf' };
    if (file.size > 10485760) return reject('slip_file');
    // the bucket takes photos and PDFs only; some browsers give no type for HEIC, so go by the name then
    return q(sb.storage.from('slips').upload(path, file, { contentType: file.type || TYPES[ext] || 'application/octet-stream', upsert: false })).then(function () { return path; },
      function (e) { throw e && e.code !== 'network' && /mime|not supported|too large|exceed|payload/i.test(String(e.message || '') + ' ' + String((e.cause && e.cause.message) || '')) ? CF.err('slip_file') : e; });
  }
  function afterOwnWrite(j) {
    var b = putB(mapB(fromJson(j), j.payments));
    return loadSlots().then(function () { return b; }, function () { return b; });
  }

  var driver = {
    name: 'supabase',

    ready: function (scope) {
      scopeNow = scope || 'public';
      if (scopeNow === 'staff') {
        return session().then(function (s) {
          if (!s) { staffRow = null; snap = empty(); return; }
          return loadStaffRow(s.user.id).then(function (row) {
            if (!row) { snap = empty(); return; }
            return Promise.all([loadAll(), loadOffice()]).then(function () { subscribe(['bookings', 'payments', 'customers', 'price_overrides', 'blocks', 'documents', 'expenses', 'teams']); });
          });
        });
      }
      if (scopeNow === 'customer') {
        return Promise.all([loadPrices(), loadSlots(), loadBlocks(), loadOffice(), session().then(function (s) { return s ? loadOwn() : (me = null); })]).then(function () {
          subscribe(['blocks', 'schedule_tick']); // the tick covers own bookings and payments too
        });
      }
      // public pages: a signed-in customer's own row only, so the booking form knows who is booking
      return Promise.all([loadPrices(), loadSlots(), loadBlocks(), loadOffice(), session().then(function (s) { return s && !isAdmin ? loadMe().then(null, function () { me = null; }) : (me = null); })]).then(function () { subscribe(['blocks', 'schedule_tick']); }); // the schedule stays live
    },
    db: function () { return snap; },

    createBooking: function (input) {
      if (!CF.validPhone(input.phone) || !input.name || !input.address || !CF.option(input.service, input.option) || !input.date || D.slots.indexOf(input.slot) < 0) return reject('invalid');
      var byStaff = !!(input.byStaff && staffRow);
      if (!byStaff && !me) return reject('sign_in'); // customers sign in to book
      if (byStaff && input.email && !CF.validEmail(input.email)) return reject('invalid');
      return uploadSlip(input.slip).then(function (path) {
        wrote();
        return rpc('create_booking', {
          p_phone: CF.normPhone(input.phone), p_name: String(input.name).trim(), p_area: input.area, p_address: String(input.address).trim(),
          p_service: input.service, p_option: input.option, p_addons: input.addons || [], p_date: input.date, p_slot: input.slot,
          p_method: input.method === 'transfer' ? 'transfer' : 'cash', p_notes: input.notes || '', p_slip_path: path || null,
          p_by_staff: byStaff, p_price: byStaff && input.price != null && input.price !== '' ? Math.round(+input.price) : null,
          p_team: null, p_source: byStaff ? input.source || null : null, p_business: !!input.business,
          p_email: CF.normEmail(input.email) || null, p_contact: input.contact ? String(input.contact).trim() : null
        });
      }).then(function (j) {
        var b = mapB(fromJson(j), j.payments);
        if (scopeNow === 'staff') {
          putB(b);
          var after = {}; if (input.team) after.team = input.team; if (input.paid) after.status = 'confirmed'; // confirmed means paid
          if (after.team || after.status) return driver.updateBooking(b.id, after).then(function (nb) { b = nb; return q(sb.from('customers').select(CCOLS).eq('id', b.customerId).single()); }).then(function (c) { putC(mapC(c)); return b; });
          return q(sb.from('customers').select(CCOLS).eq('id', b.customerId).single()).then(function (c) { putC(mapC(c)); return b; });
        }
        if (me && b.customerId === me.id) putB(b);
        return loadSlots().then(function () { return b; }, function () { return b; });
      });
    },

    updateBooking: function (id, patch) {
      var row = {};
      if (patch.status !== undefined) row.status = patch.status;
      if (patch.team !== undefined) row.team = patch.team || null;
      if (patch.date !== undefined) row.date = patch.date;
      if (patch.slot !== undefined) row.slot = patch.slot;
      if (patch.notes !== undefined) row.notes = patch.notes || '';
      if (patch.method !== undefined) row.method = patch.method;
      if (patch.price !== undefined) row.price = Math.max(0, Math.round(+patch.price || 0));
      wrote();
      return q(sb.from('bookings').update(row).eq('id', id).select(BCOLS).single()).then(function (r) {
        // a status change may have recorded a payment in the database
        return q(sb.from('payments').select(PCOLS).eq('booking_id', id)).then(function (ps) { return putB(mapB(r, groupPays(ps || [])[id])); });
      });
    },

    addPayment: function (id, p) {
      wrote();
      return rpc('add_payment', { p_booking: id, p_amt: Math.round(+p.amt || 0), p_method: p.method || null }).then(function (j) {
        return putB(mapB(fromJson(j), j.payments));
      });
    },

    saveCustomer: function (c) {
      var ph = CF.normPhone(c.phone), em = CF.normEmail(c.email);
      if (!c.name || !CF.validPhone(ph) || (em && !CF.validEmail(em))) return reject('invalid');
      var other = em ? CF.customerByEmail(em, snap) : null;
      if (other && other.id !== c.id) { var e = CF.err('email_taken'); e.other = other; return Promise.reject(e); }
      var row = { phone: ph };
      ['name', 'area', 'address', 'business', 'contact', 'notes'].forEach(function (k) { if (c[k] !== undefined) row[k] = c[k]; });
      if (c.email !== undefined) row.email = em || null;
      wrote();
      var call = c.id ? sb.from('customers').update(row).eq('id', c.id).select(CCOLS).single() : sb.from('customers').insert(row).select(CCOLS).single();
      return q(call).then(function (r) { return putC(mapC(r)); }, function (e) {
        if (e.code === 'email_taken') e.other = CF.customerByEmail(em, snap);
        throw e;
      });
    },

    setPrices: function (map) {
      wrote();
      return rpc('set_prices', { p_map: map || {} }).then(loadPrices).then(function () { return snap.prices; });
    },
    setDurations: function (map, gap) {
      if (!staffRow) return reject('not_found');
      wrote();
      return rpc('set_durations', { p_map: map || {}, p_gap: gap == null ? null : gap }).then(loadDurations).then(function () { return snap.minutes; });
    },
    freeTimes: function (id) {
      if (!snap.slotFit) return Promise.resolve(); // staff see every booking
      without = id || '';
      return loadSlots().then(function () { fire(); }, function () { });
    },

    /* staff close or reopen a whole day (slot '') or one slot */
    setBlock: function (date, slot, closed, note) {
      if (!staffRow) return reject('not_found');
      wrote();
      return rpc('set_block', { p_date: date, p_slot: slot || '', p_closed: !!closed, p_note: note || '' }).then(function (rows) {
        snap.blocks = (rows || []).map(mapBlock); sortSnap();
        return snap.blocks;
      });
    },

    /* staff: a link to the uploaded transfer slip, valid for 10 minutes (null when there is none) */
    slipUrl: function (id) {
      if (!staffRow) return Promise.resolve(null);
      return q(sb.from('bookings').select('slip_path').eq('id', CF.normId(id)).maybeSingle()).then(function (r) {
        if (!r || !r.slip_path) return null;
        return q(sb.storage.from('slips').createSignedUrl(r.slip_path, 600)).then(function (d) { return d ? d.signedUrl || null : null; });
      });
    },

    reset: function () { return reject('invalid'); },

    /* booking number + the phone or the email it was booked with */
    track: function (id, contact) {
      var k = String(contact || '').trim();
      var isEmail = k.indexOf('@') > -1;
      if (isEmail ? !CF.validEmail(k) : !CF.validPhone(k)) return Promise.resolve(null);
      return rpc('track_booking', { p_id: id, p_contact: isEmail ? CF.normEmail(k) : CF.normPhone(k) }).then(function (j) {
        if (!j || !j.booking) return null;
        return { booking: mapB(fromJson(j.booking), j.booking.payments), customer: { name: j.customer.name } };
      });
    },

    /* customer self-service */
    saveMyDetails: function (v) {
      if (v.phone && !CF.validPhone(v.phone)) return reject('invalid');
      wrote();
      return rpc('update_my_details', {
        p_name: v.name || null, p_area: v.area || null, p_address: v.address || null,
        p_phone: v.phone ? CF.normPhone(v.phone) : null, p_contact: v.contact === undefined ? null : String(v.contact || '').trim()
      }).then(function (c) {
        setMe(c); snap.customers = [me]; return me;
      });
    },
    /* the first sign in of a new email: the customer says who they are */
    register: function (v) {
      if (!sessEmail) return reject('no_customer');
      if (me) return Promise.resolve(me);
      if (!v.name || !CF.validPhone(v.phone)) return reject('invalid');
      wrote();
      return rpc('register_me', {
        p_name: String(v.name).trim(), p_phone: CF.normPhone(v.phone), p_area: v.area || null, p_address: v.address ? String(v.address).trim() : null,
        p_business: !!v.business, p_contact: v.contact ? String(v.contact).trim() : null
      }).then(function (c) {
        setMe(c);
        return customerScope();
      });
    },
    /* a transfer slip for one of my bookings */
    uploadMySlip: function (id, file) {
      var b = CF.booking(id, snap);
      if (!me || !b || b.customerId !== me.id) return reject('not_found');
      if (!isFile(file)) return reject('invalid');
      return uploadSlip(file).then(function (path) {
        wrote();
        return rpc('attach_my_slip', { p_id: b.id, p_path: path });
      }).then(function (j) { return putB(mapB(fromJson(j), j.payments)); });
    },
    cancelMine: function (id) {
      wrote();
      return rpc('cancel_my_booking', { p_id: id }).then(afterOwnWrite);
    },
    moveMine: function (id, date, slot) {
      wrote();
      return rpc('move_my_booking', { p_id: id, p_date: date, p_slot: slot }).then(afterOwnWrite);
    },

    clearPayments: function (id) {
      wrote();
      return q(sb.from('payments').delete().eq('booking_id', id)).then(function () { var b = CF.booking(id, snap); b.payments = []; return b; });
    },
    saveTeam: function (t) {
      if (!t.name) return reject('invalid');
      if (t.active === false && !snap.teams.some(function (x) { return x.id !== t.id && x.active; })) return reject('invalid');
      var row = { name: t.name, members: t.members || '', active: t.active !== false }, cols = 'id,name,members,active';
      wrote();
      if (!t.id) row.id = CF.newTeamId(snap);
      return q(t.id ? sb.from('teams').update(row).eq('id', t.id).select(cols).single() : sb.from('teams').insert(row).select(cols).single()).then(function (r) { return put(snap.teams, r); });
    },

    /* quotes, invoices, expenses (staff) */
    saveDoc: function (d) {
      if (!CF.cleanDoc(d)) return reject('invalid');
      var row = { kind: d.kind, customer_id: d.customerId || null, booking_id: d.bookingId || null, name: d.name, email: d.email || '', phone: d.phone || '', address: d.address || '', date: d.date, due: d.due,
        items: d.items, discount: Math.round(d.discount || 0), notes: d.notes || '', status: d.status, paid_on: d.paidOn || null, method: d.method || null };
      wrote();
      var t = sb.from('documents');
      return q(d.id ? t.update(row).eq('id', d.id).select(DCOLS).single() : t.insert(row).select(DCOLS).single()).then(function (r) { return put(snap.docs, mapD(r)); },
        function (e) { throw e.code === 'email_taken' ? CF.err('invalid') : e; });
    },
    saveExpense: function (v) {
      var row = { date: v.date, category: v.category, vendor: v.vendor || '', note: v.note || '', amt: Math.round(+v.amt || 0), method: v.method === 'transfer' ? 'transfer' : 'cash' };
      if (!row.date || !row.category || row.amt <= 0) return reject('invalid');
      wrote();
      var t = sb.from('expenses');
      return q(v.id ? t.update(row).eq('id', v.id).select(ECOLS).single() : t.insert(row).select(ECOLS).single()).then(function (r) { return put(snap.expenses, mapE(r)); });
    },
    deleteExpense: function (id) {
      wrote();
      return q(sb.from('expenses').delete().eq('id', id)).then(function () { snap.expenses = snap.expenses.filter(function (x) { return x.id !== id; }); return id; });
    },

    /* password accounts (the `account` Edge Function), so signing up works without an email sender */
    createAccount: function (v) {
      return fetch(CONF.supabaseUrl + '/functions/v1/account', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CONF.supabaseAnonKey }, body: JSON.stringify(v) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw CF.err(j.code || 'network'); }); }, function () { throw CF.err('network'); })
        .then(function () { return driver.passwordSignIn(v.email, v.password); });
    },
    passwordSignIn: function (email, pass) {
      return sb.auth.signInWithPassword({ email: email, password: pass }).then(function (r) {
        if (r.error) throw /fetch|network/i.test(r.error.message || '') ? CF.err('network') : CF.err('bad_login');
        sessEmail = CF.normEmail(r.data.user.email);
        return customerScope();
      }, function (e) { throw e && e.code ? e : CF.err('network'); });
    },

    /* auth: customers get a 6 digit code by email; opts.create lets an email with no account through (sign up).
       Staff use email + password. */
    sendCode: function (email, opts) {
      if (!CF.validEmail(email)) return reject('invalid');
      return sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: !!(opts && opts.create) } }).then(function (r) {
        if (!r || !r.error) return;
        var m = (r.error.message || '') + ' ' + (r.error.code || '');
        if (/signups? not allowed|user not found|otp_disabled|user_not_found/i.test(m)) throw CF.err('no_customer');
        throw CF.err('send_failed');
      }, function () { throw CF.err('network'); });
    },
    // resolves the customer, or null when this email has no customer yet (then the page asks CF.api.register)
    verifyCode: function (email, code) {
      return sb.auth.verifyOtp({ email: email, token: String(code).trim(), type: 'email' }).then(function (r) {
        if (r.error) throw /fetch|network/i.test(r.error.message || '') ? CF.err('network') : CF.err('bad_code');
        var u = (r.data && (r.data.user || (r.data.session && r.data.session.user))) || null;
        sessEmail = CF.normEmail((u && u.email) || email);
        return customerScope();
      }, function () { throw CF.err('network'); });
    },
    email: function () { return isAdmin ? '' : sessEmail; },
    me: function () { return me; },
    signOut: function () {
      me = null; sessEmail = ''; unsubscribe(); snap.customers = []; snap.bookings = []; snap.docs = [];
      return sb.auth.signOut({ scope: 'local' }).then(function () { }, function () { }); // this device only
    },
    staffSignIn: function (user, pass) {
      return sb.auth.signInWithPassword({ email: String(user).trim(), password: pass }).then(function (r) {
        if (r.error) throw /fetch|network/i.test(r.error.message || '') ? CF.err('network') : CF.err('bad_login');
        return loadStaffRow(r.data.user.id).then(function (row) {
          if (!row) return sb.auth.signOut({ scope: 'local' }).then(function () { throw CF.err('bad_login'); });
          scopeNow = 'staff';
          return Promise.all([loadAll(), loadOffice()]).then(function () { subscribe(['bookings', 'payments', 'customers', 'price_overrides', 'blocks', 'documents', 'expenses', 'teams']); return staffRow; });
        });
      }, function (e) { throw e && e.code ? e : CF.err('network'); });
    },
    staff: function () { return staffRow; },
    changePassword: function (pass) {
      return sb.auth.updateUser({ password: pass }).then(function (r) {
        if (!r.error) return true;
        var m = String(r.error.message || '') + ' ' + String(r.error.code || '');
        throw /different|same_password/i.test(m) ? CF.err('same_pw') : /weak|short|least|pwned/i.test(m) ? CF.err('weak') : /fetch|network/i.test(m) ? CF.err('network') : CF.err('invalid', m);
      }, function () { throw CF.err('network'); });
    },
    staffSignOut: function () {
      staffRow = null; unsubscribe(); snap = empty();
      return sb.auth.signOut({ scope: 'local' }).then(function () { }, function () { }); // the office shares one login: other devices stay signed in
    },
    onChange: function (fn) { fns.push(fn); },

    _client: sb // for debugging in the console
  };

  // booking_json() returns the page shape already; normalise so mapB can take it
  function fromJson(j) {
    return {
      id: j.id, customer_id: j.customerId, service: j.service, option: j.option, addons: j.addons, price: j.price, date: j.date,
      slot: j.slot, minutes: j.minutes, area: j.area, address: j.address, status: j.status, team: j.team, method: j.method, source: j.source,
      created: j.created, notes: j.notes, slip_path: j.slip ? 'pending/' : null
    };
  }

  return driver;
};
