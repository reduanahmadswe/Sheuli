// The one-way MySQL copy, with a fake connection: what is copied, what never
// is, and that only changes are written again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-mysql-'));
Object.assign(process.env, { STORAGE_DIR: tmp, OPENAI_API_KEY: 'test', LOG_LEVEL: 'silent' });

const master = await import('../master.js');
const { ensureBillingSchema } = await import('../billing.js');
const { mysqlConfig, createMysqlSync, migrate, TABLES } = await import('../mysqlSync.js');
master.openMasterDb(path.join(tmp, 'master.db'));
ensureBillingSchema();
const user = master.createUser({ email: 'shop@example.com', name: 'Rina', password: 'secret123', credit: 5, accountType: 'business' });
const userId = user.id ?? 1;

const tenantDb = path.join(tmp, 'tenants', String(userId), 'data', 'sheuli.db');
fs.mkdirSync(path.dirname(tenantDb), { recursive: true });
const orders = new Database(tenantDb);
orders.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY, contact_id TEXT, contact_name TEXT, items TEXT, total REAL, status TEXT); INSERT INTO orders VALUES (1, 'a@c.us', 'Mina', '[]', 500, 'new')");

const queries = [];
let connects = 0;
let broken = false;
const connect = async () => {
  connects += 1;
  if (broken) throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
  return {
    query: async (sql, values) => {
      queries.push({ sql, values });
      return [[]];
    },
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    end: async () => {}
  };
};
const sync = createMysqlSync({ config: {}, tenantsDir: path.join(tmp, 'tenants'), connect });
const inserted = (table) => queries.filter((q) => q.sql.startsWith(`INSERT INTO ${table}`)).flatMap((q) => q.values[0]);

await runCases('mysql copy', {
  'off until the server is told where MySQL is': () => {
    assert.equal(mysqlConfig({}), null);
    assert.equal(mysqlConfig({ MYSQL_HOST: 'h', MYSQL_USER: 'u', MYSQL_DATABASE: 'd' }).port, 3306);
  },
  'accounts and orders are copied, never passwords': async () => {
    const counts = await sync();
    assert.deepEqual([counts.users, counts.orders], [1, 1]);
    assert.equal(inserted('sheuli_users')[0][1], 'shop@example.com');
    assert.equal(inserted('sheuli_orders')[0][4], 'Mina');
    const all = JSON.stringify(queries);
    assert.doesNotMatch(all, /password|token|scrypt|secret123/i);
  },
  'nothing changed means no connection; a new order is written': async () => {
    const before = connects;
    await sync();
    assert.equal(connects, before);
    orders.exec("INSERT INTO orders VALUES (2, 'b@c.us', 'Rafi', '[]', 900, 'new')");
    queries.length = 0;
    await sync();
    assert.equal(inserted('sheuli_users').length, 0);
    assert.equal(inserted('sheuli_orders').length, 2);
  },
  'tables are created, and a column from a newer version is added': async () => {
    const run = [];
    const have = Object.keys(TABLES.sheuli_orders.columns).filter((c) => c !== 'delivery');
    await migrate({
      query: async (sql) => {
        run.push(sql);
        return [sql === 'SHOW COLUMNS FROM sheuli_orders' ? have.map((Field) => ({ Field })) : []];
      }
    });
    assert.equal(run.filter((s) => s.startsWith('CREATE TABLE IF NOT EXISTS')).length, 3);
    assert.deepEqual(run.filter((s) => s.startsWith('ALTER')), ['ALTER TABLE sheuli_orders ADD COLUMN `delivery` DOUBLE']);
  },
  'a failed run is tried again next time': async () => {
    orders.exec("UPDATE orders SET status = 'delivered' WHERE id = 2");
    broken = true;
    await assert.rejects(sync, /refused/);
    broken = false;
    queries.length = 0;
    await sync();
    assert.equal(inserted('sheuli_orders').length, 2);
  }
});
