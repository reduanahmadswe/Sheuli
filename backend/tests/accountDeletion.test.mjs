// Deleting an account: who may be deleted, what goes, and what is kept.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-delete-'));
const master = await import('../master.js');
master.openMasterDb(path.join(tmp, 'master.db'));
const billing = await import('../billing.js');
billing.ensureBillingSchema();
const { deletionError, deleteAccount, lastUsedOn, purgeDeleted, KEEP_DAYS } = await import('../accountDeletion.js');

const make = (email, extra = {}) => master.createUser({ email, password: 'secret12', credit: 1, ...extra });
const admin = make('admin@example.com', { role: 'superadmin' });
const owner = make('env@example.com', { role: 'superadmin' });
const idle = make('idle@example.com', { accountType: 'business' });
const buyer = make('buyer@example.com');
const tenants = path.join(tmp, 'tenants');
const deleted = path.join(tmp, 'deleted');
const check = (target) => deletionError({ actor: admin, target, envAdminEmail: 'env@example.com' });

const cases = {
  'yourself, admins and the .env admin cannot be deleted': () => {
    assert.match(check(admin), /your own/);
    assert.match(check(owner), /\.env/);
    assert.match(deletionError({ actor: admin, target: owner, envAdminEmail: '' }), /normal user first/);
    assert.equal(check(idle), null);
  },

  'a waiting payment blocks deletion': () => {
    const method = billing.createMethod(billing.validateMethod({ kind: 'bkash', label: 'bKash', accountNumber: '01711000000' }).value);
    const pack = billing.createPackage(billing.validatePackage({ points: 10000 }).value);
    const { request } = billing.createTopupRequest(buyer.id, { packageId: pack.id, methodId: method.id, sender: '01811223344', trxId: 'TRXDEL1' });
    assert.match(check(buyer), /payment waiting/);
    billing.reviewRequest(request.id, { approve: true, adminId: admin.id });
    assert.equal(check(buyer), null);
  },

  'the account and all its data go, other accounts stay': () => {
    master.chargeUsage(buyer.id, 0.01, 'chat');
    assert.match(lastUsedOn(buyer.id), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(lastUsedOn(idle.id), null);
    master.getMasterDb().prepare('INSERT INTO businesses (owner_user_id, name) VALUES (?, ?)').run(idle.id, 'Shop');
    fs.mkdirSync(path.join(tenants, String(idle.id), 'data'), { recursive: true });
    fs.writeFileSync(path.join(tenants, String(idle.id), 'data', 'app.db'), 'x');
    fs.mkdirSync(path.join(tenants, String(buyer.id)), { recursive: true });

    assert.deepEqual(deleteAccount({ userId: idle.id, tenantsDir: tenants }), { erased: true });
    assert.equal(master.getUserById(idle.id), undefined);
    assert.equal(master.getMasterDb().prepare('SELECT COUNT(*) AS n FROM businesses WHERE owner_user_id = ?').get(idle.id).n, 0);
    assert.ok(!fs.existsSync(path.join(tenants, String(idle.id))));
    assert.ok(master.getUserById(buyer.id));
    assert.ok(fs.existsSync(path.join(tenants, String(buyer.id))));

    deleteAccount({ userId: buyer.id, tenantsDir: tenants });
    const count = (table) => master.getMasterDb().prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(buyer.id).n;
    assert.equal(count('usage_daily'), 0);
    assert.equal(count('credit_log'), 0);
    assert.ok(!fs.existsSync(path.join(tenants, String(buyer.id))));
    assert.equal(count('topup_requests'), 0);
    assert.equal(billing.listRequests({ status: 'approved' }).length, 0);
    // Only the transaction ID is remembered, so the same payment cannot be claimed again.
    const other = make('other@example.com');
    const [method] = billing.listMethods({ admin: true });
    const [pack] = billing.listPackages({ admin: true });
    assert.match(billing.createTopupRequest(other.id, { packageId: pack.id, methodId: method.id, sender: '01811223344', trxId: 'TRXDEL1' }).error, /already been submitted/);
    // The email is free again, and the old number is never reused.
    assert.ok(make('idle@example.com').id > buyer.id);
  },

  'a missing folder is fine': () => {
    const user = make('nofolder@example.com');
    assert.deepEqual(deleteAccount({ userId: user.id, tenantsDir: tenants }), { erased: false });
  },

  'folders set aside by older versions are erased after the grace period': () => {
    fs.mkdirSync(path.join(deleted, `9-${Date.now()}`), { recursive: true });
    assert.equal(purgeDeleted(deleted, Date.now()), 0);
    assert.equal(purgeDeleted(deleted, Date.now() + (KEEP_DAYS + 1) * 86400000), 1);
    assert.equal(fs.readdirSync(deleted).length, 0);
  }
};

let failed = 0;
for (const [name, run] of Object.entries(cases)) {
  try {
    run();
    console.log(`PASS ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL ${name}\n  ${err.message}`);
  }
}
master.closeMasterDb();
fs.rmSync(tmp, { recursive: true, force: true });
if (failed) process.exit(1);
