// Local payments: packages, methods and top-up requests against a throwaway
// master DB. The rules that protect money are tested here: credit is added
// once, only on approval, and a transaction ID cannot be used twice.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-billing-'));
const { openMasterDb, createUser, getUserById, publicUser, getCreditLog, closeMasterDb } = await import('../master.js');
openMasterDb(path.join(tmp, 'master.db'));
const billing = await import('../billing.js');
billing.ensureBillingSchema();

const user = createUser({ email: 'buyer@example.com', password: 'secret12', credit: 1 });
const other = createUser({ email: 'other@example.com', password: 'secret12', credit: 1 });
const admin = createUser({ email: 'admin@example.com', password: 'secret12', role: 'superadmin' });

const bkash = billing.createMethod(billing.validateMethod({ kind: 'bkash', label: 'bKash', accountNumber: '01711000000' }).value);
const bank = billing.createMethod(billing.validateMethod({ kind: 'bank', label: 'City Bank', accountNumber: '1234567890', accountType: 'bank' }).value);
const pack = billing.createPackage(billing.validatePackage({ points: 10000 }).value);

const balance = (id) => publicUser(getUserById(id)).balance;
const request = (u, extra = {}) =>
  billing.createTopupRequest(u.id, { packageId: pack.id, methodId: bkash.id, sender: '01811223344', trxId: `TRX${Math.random().toString(36).slice(2, 10)}`, ...extra });

const cases = {
  'bad admin input is refused': () => {
    assert.match(billing.validateMethod({ kind: 'paypal', accountNumber: '1' }).error, /kind must be/);
    assert.match(billing.validateMethod({ kind: 'nagad' }).error, /Account number/);
    assert.match(billing.validatePackage({ points: 10 }).error, /Points/);
    assert.match(billing.validatePackage({ points: 'abc' }).error, /Points/);
  },

  'a request needs a real package, method, sender and transaction ID': () => {
    assert.match(request(user, { packageId: 999 }).error, /package/);
    assert.match(request(user, { methodId: 999 }).error, /payment method/);
    assert.match(request(user, { trxId: 'ab' }).error, /transaction ID/);
    assert.match(request(user, { sender: '12345' }).error, /mobile number/);
    assert.ok(request(user, { methodId: bank.id, sender: 'Rahim, City Bank' }).request);
  },

  'credit is added only when approved, and only once': () => {
    const before = balance(user.id);
    const { request: r } = request(user);
    assert.equal(r.status, 'pending');
    assert.equal(balance(user.id), before);

    const approved = billing.reviewRequest(r.id, { approve: true, adminId: admin.id });
    assert.equal(approved.request.status, 'approved');
    assert.equal(balance(user.id), before + 1);
    assert.match(getCreditLog(user.id, 1)[0].note, /bKash TRX/i);

    assert.match(billing.reviewRequest(r.id, { approve: true, adminId: admin.id }).error, /already approved/);
    assert.equal(balance(user.id), before + 1);
  },

  'a rejected request adds nothing and keeps the reason': () => {
    const before = balance(user.id);
    const { request: r } = request(user);
    const rejected = billing.reviewRequest(r.id, { approve: false, adminId: admin.id, note: 'No payment found' });
    assert.equal(rejected.request.status, 'rejected');
    assert.equal(rejected.request.adminNote, 'No payment found');
    assert.equal(balance(user.id), before);
  },

  'the same transaction ID cannot be used twice, unless it was rejected': () => {
    const first = request(user, { trxId: 'abc123xyz' });
    assert.ok(first.request);
    assert.equal(first.request.trxId, 'ABC123XYZ');
    assert.match(request(other, { trxId: 'ABC123XYZ' }).error, /already been submitted/);
    billing.reviewRequest(first.request.id, { approve: false, adminId: admin.id, note: 'Typo' });
    assert.ok(request(other, { trxId: 'abc123xyz' }).request);
  },

  'a user can only have a few requests waiting': () => {
    const fresh = createUser({ email: 'many@example.com', password: 'secret12' });
    for (let i = 0; i < billing.MAX_PENDING_PER_USER; i += 1) assert.ok(request(fresh).request);
    assert.match(request(fresh).error, /waiting for approval/);
  },

  'disabled methods and packages are hidden from users': () => {
    billing.updateMethod(bank.id, billing.validateMethod({ kind: 'bank', accountNumber: '1', accountType: 'bank', enabled: false }).value);
    assert.ok(!billing.listMethods().some((m) => m.id === bank.id));
    assert.ok(billing.listMethods({ admin: true }).some((m) => m.id === bank.id));
    assert.match(request(user, { methodId: bank.id, sender: 'x' }).error, /payment method/);
  },

  'the price is the dollar rate plus margin, then VAT, rounded up to a taka': () => {
    assert.deepEqual(billing.priceFor(1), { subtotal: 138.6, vat: 20.79, total: 160 });
    assert.deepEqual(billing.priceFor(5), { subtotal: 693, vat: 103.95, total: 797 });
    assert.equal(pack.points, 10000);
    assert.equal(pack.priceBdt, 160);
    const { request: r } = request(user);
    assert.equal(r.priceBdt, 160);
    assert.equal(r.points, 10000);
  },

  'first start adds the Bangla QR and packages once': () => {
    const dir = path.join(tmp, 'qr');
    // Methods and packages already exist here, so only the marker is written.
    assert.equal(billing.seedBillingDefaults(dir), true);
    assert.equal(billing.seedBillingDefaults(dir), false);
  },

  'the dashboard figures add up': () => {
    const stats = billing.adminStats(30);
    assert.equal(stats.series.length, 30);
    const approved = billing.listRequests({ status: 'approved' });
    const bdt = approved.reduce((t, r) => t + r.priceBdt, 0);
    assert.equal(stats.totals.revenueBdt, bdt);
    assert.equal(stats.totals.paymentsApproved, approved.length);
    assert.equal(stats.series.reduce((t, d) => t + d.revenueBdt, 0), bdt);
    assert.equal(stats.totals.pending, billing.countPending());
    assert.ok(stats.series.at(-1).signups >= 3);
  },

  'the admin list shows who asked': () => {
    const pending = billing.listRequests({ status: 'pending' });
    assert.ok(pending.length > 0);
    assert.ok(pending.every((r) => r.status === 'pending' && r.userEmail));
    assert.equal(billing.countPending(), pending.length);
  }
};

let failed = 0;
for (const [name, run] of Object.entries(cases)) {
  try {
    run();
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}: ${err.message}`);
  }
}

closeMasterDb();
fs.rmSync(tmp, { recursive: true, force: true });
const total = Object.keys(cases).length;
console.log(`\n${total - failed}/${total} billing test cases passed.`);
if (failed) process.exit(1);
