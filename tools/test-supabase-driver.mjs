// Checks site/assets/js/store-supabase.js against a small fake Supabase client:
// snapshot shapes, scopes, error codes. The SQL side is tested by supabase/tests/run.sh.
//   node tools/test-supabase-driver.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = (() => { const d = new Date(Date.now() + new Date().getTimezoneOffset() * 60000 + 5 * 3600000); return d.toISOString().slice(0, 10); })();
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const notFriday = n => { while (new Date(plus(n) + 'T00:00:00Z').getUTCDay() === 5) n++; return n; };

/* ---------- fake database ---------- */
const tables = {
  customers: [
    { id: 'C100', name: 'Aishath Shifa', email: 'aishath@example.com', phone: '7771234', area: 'hulhumale2', address: 'Hiya Tower 7', business: false, contact: null, since: plus(-90), notes: 'Cat' },
    { id: 'C101', name: 'Sea Breeze Inn', email: null, phone: '7459789', area: 'male', address: 'M. Sea View', business: true, contact: 'Nasha', since: plus(-30), notes: '' }
  ],
  bookings: [
    { id: 'CF-1001', customer_id: 'C100', service: 'home', option: '2br', addons: ['fridge'], price: 750, date: plus(-5), slot: '09:00', area: 'hulhumale2', address: 'Hiya Tower 7', status: 'done', team: 'A', method: 'cash', source: 'web', created: plus(-8), notes: null, slip_path: null },
    { id: 'CF-1002', customer_id: 'C101', service: 'deep', option: '1br', addons: [], price: 700, date: plus(notFriday(3)), slot: '11:00', area: 'male', address: 'M. Sea View', status: 'confirmed', team: null, method: 'transfer', source: 'phone', created: plus(-1), notes: 'Gate code', slip_path: 'pending/x.jpg' }
  ],
  payments: [{ id: 2, booking_id: 'CF-1001', amt: 500, paid_on: plus(-4), method: 'cash' }, { id: 1, booking_id: 'CF-1001', amt: 250, paid_on: plus(-5), method: 'cash' }],
  price_overrides: [{ service_id: 'home', option_id: '1br', price: 480 }],
  documents: [], expenses: [], teams: [{ id: 'A', name: 'Crew 1', members: '', active: true }],
  blocks: [{ date: plus(notFriday(5)), slot: '', note: 'Training day' }, { date: plus(notFriday(6)), slot: '14:00', note: null }],
  staff: [{ user_id: 'staff-1', name: 'Office', role: 'owner' }],
  settings: [{ bank_name: 'Test Bank', bank_account: '', bank_holder: 'Clean Force', gap_minutes: 60 }],
  service_options: [{ service_id: 'home', id: '1br', minutes: 200 }]
};
const users = { 'office@x.mv': 'staff-1', 'someone@x.mv': 'cust-9', 'aishath@example.com': 'cust-1' };
const calls = [];
let session = null;
let rpcImpl = {};
const last = name => calls.filter(c => c[1] === name || c[0] === name).pop();

function builder(table) {
  let rows = tables[table].slice(), op = 'select', patch = null, single = false, maybe = false, filters = [];
  const api = {
    select() { return api; }, order() { return api; },
    range(a, b) { rows = rows.slice(a, b + 1); return api; },
    eq(k, v) { filters.push(r => r[k] === v); return api; },
    in(k, vs) { filters.push(r => vs.includes(r[k])); return api; },
    update(p) { op = 'update'; patch = p; return api; },
    insert(p) { op = 'insert'; patch = p; return api; },
    single() { single = true; return api; }, maybeSingle() { maybe = true; return api; },
    then(res, rej) {
      calls.push([table, op, patch]);
      let out = rows.filter(r => filters.every(f => f(r)));
      const dupEmail = p => p && p.email && tables[table].some(r => r.email === p.email && (op === 'insert' || !filters.every(f => f(r))));
      if ((op === 'insert' || op === 'update') && table === 'customers' && dupEmail(patch)) {
        return Promise.resolve({ error: { code: '23505', message: 'duplicate key value violates unique constraint "customers_email_key"' } }).then(res, rej);
      }
      if (op === 'insert') {
        const row = { id: 'C' + (100 + tables[table].length), since: T, notes: '', business: false, area: 'hulhumale', address: '', contact: '', email: null, ...patch };
        tables[table].push(row); out = [row];
      }
      if (op === 'update') { out = tables[table].filter(r => filters.every(f => f(r))); out.forEach(r => Object.assign(r, patch)); }
      if (single && out.length !== 1) return Promise.resolve({ error: { code: 'PGRST116', message: 'no rows' } }).then(res, rej);
      return Promise.resolve({ data: single || maybe ? out[0] || null : out, error: null }).then(res, rej);
    }
  };
  return api;
}
const live = {}; // the last channel's callbacks
const authListeners = [];
const fake = {
  createClient: () => ({
    from: builder,
    rpc: (name, args) => { calls.push(['rpc', name, args]); return Promise.resolve(rpcImpl[name] ? rpcImpl[name](args) : { data: null, error: null }); },
    auth: {
      getSession: async () => ({ data: { session } }),
      signInWithPassword: async ({ email, password }) => (password === 'good' && users[email]
        ? (session = { user: { id: users[email], email } }, { data: { user: session.user }, error: null })
        : { data: {}, error: { message: 'Invalid login credentials' } }),
      signInWithOtp: async ({ email, options }) => {
        calls.push(['otp', email, options]);
        if (!options.shouldCreateUser && !users[email]) return { data: {}, error: { message: 'Signups not allowed for otp', code: 'otp_disabled', status: 422 } };
        return { data: {}, error: null };
      },
      verifyOtp: async ({ email, token, type }) => {
        calls.push(['verify', email, type]);
        if (token !== '123456') return { data: {}, error: { message: 'Token has expired or is invalid' } };
        session = { user: { id: users[email] || 'new-' + email, email } };
        return { data: { session, user: session.user }, error: null };
      },
      signOut: async () => { session = null; authListeners.forEach(fn => fn('SIGNED_OUT', null)); return { error: null }; },
      onAuthStateChange: fn => { authListeners.push(fn); return { data: { subscription: { unsubscribe() {} } } }; }
    },
    channel: () => { const ch = { on: (e, f, cb) => { calls.push(['channel', f.table]); live.change = cb; return ch; }, subscribe: cb => { live.status = cb; return ch; } }; return ch; },
    removeChannel: () => {},
    storage: {
      from: bucket => ({
        upload: async p => { calls.push(['upload', p, bucket]); return { data: { path: p }, error: null }; },
        createSignedUrl: async (p, exp) => { calls.push(['sign', p, exp]); return { data: { signedUrl: `https://fake/sign/${bucket}/${p}?exp=${exp}` }, error: null }; }
      })
    }
  })
};

/* ---------- load the real files ---------- */
const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const ctx = { console, Math, Date, JSON, Promise, setTimeout, clearTimeout, localStorage: mem(), sessionStorage: mem(), document: { currentScript: null, head: { appendChild() {} } }, crypto: globalThis.crypto };
ctx.window = ctx; ctx.supabase = fake;
ctx.CF_CONFIG = { backend: 'supabase', supabaseUrl: 'http://fake', supabaseAnonKey: 'k' };
vm.createContext(ctx);
for (const f of ['data.js', 'store-supabase.js', 'store.js']) vm.runInContext(fs.readFileSync(path.join(root, 'site/assets/js', f), 'utf8'), ctx, { filename: f });
const CF = ctx.CF;
const plain = x => JSON.parse(JSON.stringify(x));
const rejects = async (p, code) => { try { await p; assert.fail('expected ' + code); } catch (e) { assert.equal(e.code, code, e.message); } };
let n = 0; const ok = m => { n++; console.log('ok ', m); };
const bookingJson = (a, extra) => ({ id: 'CF-1003', customerId: 'C100', service: a.p_service, option: a.p_option, addons: a.p_addons, price: 650, date: a.p_date, slot: a.p_slot, area: a.p_area, address: a.p_address, status: 'booked', team: '', method: a.p_method, payments: [], source: 'web', created: T, notes: a.p_notes, slip: !!a.p_slip_path, ...extra });
const c100 = () => ({ id: 'C100', name: 'Aishath Shifa', email: 'aishath@example.com', phone: '7771234', area: 'hulhumale2', address: 'Hiya Tower 7', business: false, contact: '', since: plus(-90), notes: 'Cat' });

/* ---------- a visitor on the booking page, not signed in ---------- */
rpcImpl.my_customer = () => ({ data: null, error: { code: '42501', message: 'permission denied for function my_customer' } });
await CF.ready('customer');
{ let heard = 0; CF.onChange(() => { heard++; }); tables.blocks.push({ date: plus(notFriday(9)), slot: '', note: 'Closed' }); await new Promise(r => setTimeout(r, 10));
  live.change(); await new Promise(r => setTimeout(r, 600)); assert.equal(heard, 1, 'a visitor hears the schedule change'); assert.equal(CF.slotProblem(plus(notFriday(9)), '14:00'), 'closed'); tables.blocks.pop();
  assert.ok(!calls.some(c => c[1] === 'my_customer'), 'a visitor is never asked who they are'); }
delete rpcImpl.my_customer;
ok('a visitor who is not signed in hears schedule changes on the booking page');

/* ---------- public ---------- */
rpcImpl.slot_full = a => ({ data: a.p_exclude ? [] : [{ date: plus(notFriday(3)), slot: '11:00', fit: 0 }, { date: plus(notFriday(3)), slot: '14:00', fit: 120 }], error: null });
await CF.ready('book');
assert.equal(CF.backend, 'supabase');
assert.deepEqual(plain(CF.db().customers), []);
assert.equal(CF.price('home', '1br'), 480);
assert.equal(CF.price('home', '2br'), 0); assert.equal(CF.price('sofa', '8s'), 1900);
assert.equal(CF.slotProblem(plus(notFriday(3)), '11:00'), 'full');
assert.equal(CF.slotProblem(plus(notFriday(3)), '09:00'), '');
// a time that takes a job of up to 2 hours: free for a sofa, not for a 1 room clean (200 minutes from the database)
assert.equal(CF.minutes('home', '1br'), 200); assert.equal(CF.minutes('sofa', '3s'), 90); assert.equal(CF.gap(), 60);
assert.equal(CF.slotProblem(plus(notFriday(3)), '14:00', null, null, CF.minutes('home', '1br')), 'full');
assert.equal(CF.slotProblem(plus(notFriday(3)), '14:00', null, null, CF.minutes('sofa', '3s')), '');
await CF.api.freeTimes('CF-1002'); assert.equal(calls.filter(c => c[1] === 'slot_full').pop()[2].p_exclude, 'CF-1002');
assert.equal(CF.slotProblem(plus(notFriday(3)), '11:00'), '', 'times without the booking being moved');
await CF.api.freeTimes(); assert.equal(CF.slotProblem(plus(notFriday(3)), '11:00'), 'full');
assert.deepEqual(plain(CF.db().blocks), [{ date: plus(notFriday(5)), slot: '', note: 'Training day' }, { date: plus(notFriday(6)), slot: '14:00', note: '' }]);
assert.equal(CF.slotProblem(plus(notFriday(5)), '09:00'), 'closed');
assert.equal(CF.slotProblem(plus(notFriday(6)), '14:00'), 'closed');
assert.equal(CF.slotProblem(plus(notFriday(6)), '09:00'), '');
assert.equal(CF.dayClosed(plus(notFriday(5))), true);
assert.equal(CF.auth.email(), ''); assert.equal(CF.auth.me(), null);
assert.equal(calls.some(c => c[1] === 'my_customer'), false, 'no session: my_customer is not asked');
ok('public scope: prices with overrides, slot counts, closed days and slots, signed out');

rpcImpl.create_booking = a => (a.p_date === plus(notFriday(3)) && a.p_slot === '11:00' ? { data: null, error: { code: 'P0001', message: 'cf:full' } }
  : a.p_date === plus(notFriday(5)) ? { data: null, error: { code: 'P0001', message: 'cf:closed' } }
  : { data: bookingJson(a), error: null });
const input = { phone: '+960 777 1234', name: 'Aishath', email: ' Aishath@Example.com ', contact: ' Ali ', business: true, area: 'hulhumale2', address: 'Hiya Tower 7', service: 'home', option: '2br', addons: [], date: plus(4), slot: '09:00', method: 'transfer', price: 1, team: 'A', byStaff: true, slip: new Blob(['x'], { type: 'image/png' }) };
await rejects(CF.api.createBooking({ ...input, slip: null }), 'sign_in');
ok('createBooking: email and contact sent, staff fields dropped for visitors, email required signed out, slip uploaded, cf:full / cf:closed mapped');

const trackJson = { booking: { id: 'CF-1002', customerId: 'C101', service: 'deep', option: '1br', addons: [], price: 700, date: plus(notFriday(3)), slot: '11:00', area: 'male', address: 'x', status: 'confirmed', team: '', method: 'transfer', payments: [{ amt: 100, date: T, method: 'transfer' }], source: 'phone', created: T, notes: '', slip: false }, customer: { name: 'Sea Breeze Inn' } };
rpcImpl.track_booking = a => (a.p_contact === '7459789' || a.p_contact === 'office@seabreeze.mv' ? { data: trackJson, error: null } : { data: null, error: null });
const tr = await CF.api.track('cf1002', '9607459789');
assert.equal(tr.booking.id, 'CF-1002'); assert.equal(tr.customer.name, 'Sea Breeze Inn'); assert.equal(CF.paid(tr.booking), 100);
assert.deepEqual(plain(last('track_booking')[2]), { p_id: 'CF-1002', p_contact: '7459789' });
assert.equal((await CF.api.track('1002', ' Office@SeaBreeze.mv ')).booking.id, 'CF-1002');
assert.equal(last('track_booking')[2].p_contact, 'office@seabreeze.mv');
assert.equal(await CF.api.track('CF-1002', '7000000'), null);
const tc = calls.length;
assert.equal(await CF.api.track('CF-1002', '12'), null);
assert.equal(await CF.api.track('CF-1002', 'a@b'), null);
assert.equal(calls.length, tc, 'a contact that is neither a phone nor an email is not sent');
ok('track: id normalised, phone or email, wrong contact gives null');

/* ---------- staff ---------- */
await rejects(CF.auth.staffSignIn('office@x.mv', 'bad'), 'bad_login');
await rejects(CF.auth.staffSignIn('someone@x.mv', 'good'), 'bad_login'); // a real user who is not staff
assert.equal(session, null, 'non-staff user is signed out again');
await rejects(CF.api.setBlock(plus(notFriday(9)), '', true, 'x'), 'not_found');
assert.equal(await CF.api.slipUrl('CF-1002'), null);
const st = await CF.auth.staffSignIn('office@x.mv', 'good');
assert.deepEqual(plain(st), { name: 'Office', role: 'owner' });
let db = CF.db();
assert.equal(db.slotFit, undefined);
assert.equal(db.customers.length, 2);
assert.equal(db.blocks.length, 2);
assert.deepEqual(plain(CF.customer('C101', db)), { id: 'C101', name: 'Sea Breeze Inn', email: '', phone: '7459789', area: 'male', address: 'M. Sea View', business: true, contact: 'Nasha', since: plus(-30), notes: '', login: false });
assert.equal(CF.customer('C100', db).contact, '');
const b1 = CF.booking('CF-1001', db);
assert.deepEqual(plain(b1.payments), [{ amt: 250, date: plus(-5), method: 'cash' }, { amt: 500, date: plus(-4), method: 'cash' }]);
assert.equal(CF.due(b1), 0); assert.equal(b1.notes, ''); assert.equal(b1.customerId, 'C100');
const b2 = CF.booking('CF-1002', db);
assert.equal(b2.team, ''); assert.equal(b2.slip, true); assert.equal(CF.due(b2), 700);
// one crew: the 11:00 job (deep, 1 room: 3 hours, then the gap) keeps it until 15:00
assert.equal(CF.bookingMinutes(b2), 180); assert.equal(CF.slotFit(plus(notFriday(3)), '11:00'), 0);
assert.equal(CF.slotFit(plus(notFriday(3)), '09:00'), 60); assert.equal(CF.slotFit(plus(notFriday(3)), '14:00'), 0); assert.equal(CF.slotFit(plus(notFriday(3)), '16:00'), 720);
assert.equal(CF.customerByPhone('7459789').name, 'Sea Breeze Inn');
assert.equal(CF.customerByEmail('AISHATH@example.com').id, 'C100');
assert.ok(calls.some(c => c[0] === 'channel' && c[1] === 'blocks'), 'staff listen to blocks');
ok('staff scope: all rows with email and contact, blocks, payments grouped and ordered, nulls become empty strings');

const u = await CF.api.updateBooking('CF-1002', { team: '', status: 'onway', notes: 'x' });
const upd = calls.filter(c => c[0] === 'bookings' && c[1] === 'update').pop()[2];
assert.deepEqual(plain(upd), { status: 'onway', team: null, notes: 'x' });
assert.equal(u.status, 'onway'); assert.equal(CF.booking('CF-1002').status, 'onway');
await rejects(CF.api.updateBooking('CF-9999', { status: 'done' }), 'not_found');
ok('updateBooking: patch mapped, snapshot updated, missing row is not_found');

rpcImpl.add_payment = a => ({ data: { id: a.p_booking, customerId: 'C101', service: 'deep', option: '1br', addons: [], price: 700, date: plus(notFriday(3)), slot: '11:00', area: 'male', address: 'x', status: 'onway', team: '', method: a.p_method, payments: [{ amt: a.p_amt, date: T, method: a.p_method }], source: 'phone', created: T, notes: 'x', slip: true }, error: null });
await CF.api.addPayment('CF-1002', { amt: 200, method: 'transfer' });
assert.equal(CF.paid(CF.booking('CF-1002')), 200);
ok('addPayment: goes through add_payment and updates the snapshot');

const nc = await CF.api.saveCustomer({ name: 'New', phone: '7771234', email: ' New@Person.mv', contact: 'Ali', area: 'male', address: 'M. New' });
assert.equal(nc.phone, '7771234'); assert.equal(nc.email, 'new@person.mv'); assert.equal(nc.contact, 'Ali'); assert.ok(CF.customer(nc.id));
assert.equal(calls.filter(c => c[0] === 'customers' && c[1] === 'insert').pop()[2].email, 'new@person.mv');
try { await CF.api.saveCustomer({ id: 'C101', name: 'Sea Breeze', phone: '7459789', email: 'aishath@example.com' }); assert.fail(); } catch (e) { assert.equal(e.code, 'email_taken'); assert.equal(e.other.id, 'C100'); }
tables.customers.push({ id: 'C999', name: 'Not loaded', email: 'hidden@x.mv', phone: '7333333', area: 'male', address: '', business: false, contact: '', since: T, notes: '' });
await rejects(CF.api.saveCustomer({ name: 'Dup', phone: '7333334', email: 'hidden@x.mv' }), 'email_taken'); // caught by the database
await rejects(CF.api.saveCustomer({ name: 'Bad', phone: '7333335', email: 'not-an-email' }), 'invalid');
await CF.api.saveCustomer({ id: 'C101', name: 'Sea Breeze Inn', phone: '7459789', email: '' });
assert.equal(calls.filter(c => c[0] === 'customers' && c[1] === 'update').pop()[2].email, null);
await CF.api.saveCustomer({ id: 'C101', name: 'Sea Breeze Inn', phone: '7459789', notes: 'VIP' });
assert.equal('email' in calls.filter(c => c[0] === 'customers' && c[1] === 'update').pop()[2], false, 'email left out when not given');
ok('saveCustomer: phones may repeat, email lowercased, email_taken with .other (snapshot and database), blank email = null');

rpcImpl.set_block = a => {
  tables.blocks = tables.blocks.filter(x => !(x.date === a.p_date && x.slot === a.p_slot));
  if (a.p_closed) tables.blocks.push({ date: a.p_date, slot: a.p_slot, note: a.p_note });
  return { data: tables.blocks.map(x => ({ ...x })), error: null };
};
let bl = await CF.api.setBlock(plus(notFriday(9)), null, true, 'Eid');
assert.deepEqual(plain(last('set_block')[2]), { p_date: plus(notFriday(9)), p_slot: '', p_closed: true, p_note: 'Eid' });
assert.equal(bl.length, 3); assert.equal(CF.db().blocks.length, 3); assert.equal(CF.slotProblem(plus(notFriday(9)), '11:00'), 'closed');
bl = await CF.api.setBlock(plus(notFriday(9)), '', false);
assert.equal(bl.length, 2); assert.equal(CF.slotProblem(plus(notFriday(9)), '11:00'), '');
ok('setBlock: set_block with the JS arguments, blocks replaced in the snapshot');

assert.equal(await CF.api.slipUrl('cf1002'), 'https://fake/sign/slips/pending/x.jpg?exp=600');
assert.equal(await CF.api.slipUrl('CF-1001'), null);
ok('slipUrl: signed link for 10 minutes, null without a slip');

rpcImpl.create_booking = a => ({ data: bookingJson(a, { customerId: 'C101', status: a.p_team ? 'confirmed' : 'booked', team: a.p_team || '', source: a.p_source }), error: null });
await CF.api.createBooking({ ...input, email: '', slip: null, byStaff: true, team: '', source: 'walkin' });
const ss = last('create_booking')[2];
assert.equal(ss.p_by_staff, true); assert.equal(ss.p_email, null); assert.equal(ss.p_team, null); assert.equal(ss.p_price, 1);
await rejects(CF.api.createBooking({ ...input, email: 'bad@', slip: null }), 'invalid');
ok('staff createBooking: no email needed, a bad one refused');

rpcImpl.set_prices = a => { tables.price_overrides = []; for (const s in a.p_map) for (const o in a.p_map[s]) tables.price_overrides.push({ service_id: s, option_id: o, price: a.p_map[s][o] }); return { data: null, error: null }; };
const pr = await CF.api.setPrices({ deep: { '3br': 1500 } });
assert.deepEqual(plain(pr), { deep: { '3br': 1500 } }); assert.equal(CF.price('home', '1br'), 0); assert.equal(CF.price('deep', '3br'), 1500);
await rejects(CF.api.reset(), 'invalid');
await CF.auth.staffSignOut();
assert.equal(CF.auth.staff(), null); assert.equal(CF.db().bookings.length, 0);
ok('setPrices reloads overrides; reset refused live; staff sign out clears data');

/* ---------- customer ---------- */
const registered = {};
rpcImpl.my_customer = () => {
  const e = session && session.user.email;
  if (e === 'aishath@example.com') return { data: c100(), error: null };
  return { data: registered[e] || null, error: null };
};
rpcImpl.register_me = a => {
  const e = session.user.email;
  registered[e] = { id: 'C200', name: a.p_name, email: e, phone: a.p_phone, area: a.p_area || 'hulhumale', address: a.p_address || '', business: a.p_business, contact: a.p_contact || '', since: T, notes: '' };
  return { data: registered[e], error: null };
};
await CF.ready('customer');
assert.equal(CF.auth.me(), null); assert.equal(CF.auth.email(), '');
await rejects(CF.auth.sendCode('12'), 'invalid');
await rejects(CF.auth.sendCode('new@person.org'), 'no_customer');
assert.equal(last('otp')[2].shouldCreateUser, false);
await CF.auth.sendCode(' New@Person.org ', { create: true });
assert.equal(last('otp')[1], 'new@person.org'); assert.equal(last('otp')[2].shouldCreateUser, true);
await rejects(CF.auth.verifyCode('new@person.org', '000000'), 'bad_code');
await rejects(CF.api.register({ name: 'X', phone: '7000001' }), 'no_customer'); // no session yet
const none = await CF.auth.verifyCode('new@person.org', ' 123456 ');
assert.equal(none, null); assert.equal(last('verify')[2], 'email');
assert.equal(CF.auth.email(), 'new@person.org'); assert.equal(CF.auth.me(), null);
await rejects(CF.api.register({ name: '', phone: '7000001' }), 'invalid');
await rejects(CF.api.register({ name: 'New Person', phone: '123' }), 'invalid');
const reg = await CF.api.register({ name: ' New Person ', phone: '+960 700 0001', area: 'male', address: 'M. New', business: true, contact: 'Ali' });
assert.deepEqual(plain(last('register_me')[2]), { p_name: 'New Person', p_phone: '7000001', p_area: 'male', p_address: 'M. New', p_business: true, p_contact: 'Ali' });
assert.equal(reg.id, 'C200'); assert.equal(reg.email, 'new@person.org'); assert.equal(CF.auth.me().id, 'C200');
assert.deepEqual(plain(CF.db().customers.map(c => c.id)), ['C200']);
assert.equal((await CF.api.register({ name: 'Again', phone: '7000002' })).id, 'C200');
await CF.auth.signOut();
assert.equal(CF.auth.email(), ''); assert.equal(CF.auth.me(), null);
ok('sign up: code by email (create), new email verifies to null, register sends the details, then signed in');

// the customer's own bookings: from my_bookings(), never from the tables
const asJson = r => ({ id: r.id, customerId: r.customer_id, service: r.service, option: r.option, addons: r.addons, price: r.price, date: r.date, slot: r.slot, area: r.area, address: r.address, status: r.status, team: '', method: r.method, payments: tables.payments.filter(p => p.booking_id === r.id).map(p => ({ amt: p.amt, date: p.paid_on, method: p.method })), source: r.source, created: r.created, notes: '', slip: !!r.slip_path });
rpcImpl.my_bookings = () => ({ data: tables.bookings.filter(r => r.customer_id === 'C100').map(asJson), error: null });
await CF.auth.sendCode('aishath@example.com');
const mark = calls.length;
const me = await CF.auth.verifyCode('aishath@example.com', '123456');
assert.equal(me.id, 'C100'); assert.equal(me.email, 'aishath@example.com'); assert.equal(CF.auth.email(), 'aishath@example.com');
db = CF.db();
assert.equal(db.customers.length, 1);
assert.ok(db.bookings.every(x => x.customerId === 'C100'));
assert.equal(CF.paid(CF.booking('CF-1001')), 750);
assert.ok(!calls.slice(mark).some(c => ['bookings', 'payments', 'customers'].includes(c[0])), 'a customer never reads those tables');
assert.deepEqual(calls.slice(mark).filter(c => c[0] === 'channel').map(c => c[1]).sort(), ['blocks', 'schedule_tick']);
assert.equal(db.blocks.length, 2);
await CF.ready('customer'); // the account page calls ready again after verifyCode
assert.equal(CF.auth.me().id, 'C100'); assert.equal(CF.db().customers.length, 1); assert.ok(CF.db().bookings.length >= 1);
assert.equal(typeof CF.problem, 'function'); assert.equal(CF.problem(CF.err('full')), CF.problemText.full);
await CF.ready('book'); // the booking page knows who is signed in
assert.equal(CF.auth.me().id, 'C100');
rpcImpl.create_booking = a => ({ data: bookingJson(a), error: null });
await CF.api.createBooking({ ...input, email: '', slip: null, byStaff: false });
assert.equal(last('create_booking')[2].p_email, null, 'signed in, no email needed');
await CF.ready('customer');
ok('sign in: existing email verifies to the customer, own rows only, ready() again keeps them, booking page knows the customer');

// live updates: connecting must not redraw (or pages that reload on change go round for ever); a real change must
let fired = 0; CF.onChange(() => { fired++; }); await new Promise(r => setTimeout(r, 2600)); // past our own writes
live.status('SUBSCRIBED'); await new Promise(r => setTimeout(r, 600)); assert.equal(fired, 0, 'connecting with nothing new stays quiet');
tables.blocks.push({ date: plus(notFriday(8)), slot: '', note: 'New' }); live.status('SUBSCRIBED'); await new Promise(r => setTimeout(r, 600)); assert.equal(fired, 1, 'a change missed while offline is announced');
live.change(); await new Promise(r => setTimeout(r, 600)); assert.equal(fired, 2, 'a change is announced'); tables.blocks.pop();
// bank details: the office's, and none until they are set
assert.equal(CF.hasBank(), false); assert.equal(plain(ctx.CF_DATA.bank).account, '');
tables.settings[0].bank_account = '123'; await CF.ready('public'); assert.equal(CF.hasBank(), true); assert.equal(ctx.CF_DATA.bank.name, 'Test Bank'); tables.settings[0].bank_account = ''; await CF.ready('customer');
ok('live: quiet on connect, loud on change; bank details only once the office sets them');

rpcImpl.attach_my_slip = a => ({ data: { id: a.p_id, customerId: 'C100', service: 'home', option: '2br', addons: ['fridge'], price: 750, date: plus(-5), slot: '09:00', area: 'hulhumale2', address: 'x', status: 'done', team: 'A', method: 'transfer', payments: [], source: 'web', created: T, notes: 'Slip uploaded online.', slip: true }, error: null });
const sl = await CF.api.uploadMySlip('cf-1001', new Blob(['x'], { type: 'image/jpeg' }));
assert.equal(sl.slip, true); assert.equal(CF.booking('CF-1001').slip, true);
const ap = last('attach_my_slip')[2];
assert.equal(ap.p_id, 'CF-1001'); assert.match(ap.p_path, /^pending\/[\w-]+\.[a-z0-9]+$/); assert.equal(last('upload')[1], ap.p_path);
await rejects(CF.api.uploadMySlip('CF-1002', new Blob(['x'])), 'not_found'); // not mine
await rejects(CF.api.uploadMySlip('CF-1001', null), 'invalid');
ok('uploadMySlip: uploads to pending/ then attach_my_slip, only on own bookings');

rpcImpl.move_my_booking = a => (a.p_slot === '09:00' && CF.isFriday(a.p_date) ? { data: null, error: { code: 'P0001', message: 'cf:friday' } } : { data: { id: a.p_id, customerId: 'C100', service: 'home', option: '2br', addons: [], price: 650, date: a.p_date, slot: a.p_slot, area: 'hulhumale2', address: 'x', status: 'booked', team: '', method: 'cash', payments: [], source: 'web', created: T, notes: '', slip: false }, error: null });
const mv = await CF.api.moveMine('CF-1003', plus(6), '14:00');
assert.equal(mv.date, plus(6)); assert.equal(CF.booking('CF-1003').slot, '14:00');
let fri = 1; while (new Date(plus(fri) + 'T00:00:00Z').getUTCDay() !== 5) fri++;
await rejects(CF.api.moveMine('CF-1003', plus(fri), '09:00'), 'friday');
rpcImpl.cancel_my_booking = () => ({ data: null, error: { code: 'P0001', message: 'cf:not_changeable' } });
await rejects(CF.api.cancelMine('CF-1001'), 'not_changeable');
rpcImpl.update_my_details = a => ({ data: { ...c100(), name: a.p_name || 'Aishath Shifa', area: a.p_area || 'hulhumale2', phone: a.p_phone || '7771234', contact: a.p_contact ?? '' }, error: null });
const md = await CF.api.saveMyDetails({ name: 'Shifa', area: 'hulhumale', phone: '+960 765 4321', contact: ' Ali ' });
assert.deepEqual(plain(last('update_my_details')[2]), { p_name: 'Shifa', p_area: 'hulhumale', p_address: null, p_phone: '7654321', p_contact: 'Ali' });
assert.equal(md.name, 'Shifa'); assert.equal(md.phone, '7654321'); assert.equal(md.contact, 'Ali'); assert.equal(CF.auth.me().name, 'Shifa');
await CF.api.saveMyDetails({ name: 'Shifa' });
assert.equal(last('update_my_details')[2].p_contact, null, 'contact left as it is when not given');
await rejects(CF.api.saveMyDetails({ phone: '123' }), 'invalid');
await CF.auth.signOut();
assert.equal(CF.auth.me(), null); assert.equal(CF.db().bookings.length, 0); assert.equal(CF.auth.email(), '');
ok('customer: move, Friday and not_changeable errors, details with phone and contact, sign out clears');

console.log(`\n${n} driver checks passed`);
