// A one-way copy of accounts, payments and orders into MySQL, to look at in
// phpMyAdmin or report from. SQLite stays the working database and nothing is
// ever read back, so MySQL being down never stops a bot. Password hashes and
// access tokens are never copied. Off unless MYSQL_HOST is set.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { getMasterDb } from './master.js';

const BATCH = 200;

export function mysqlConfig(env = process.env) {
  const { MYSQL_HOST: host, MYSQL_USER: user, MYSQL_PASSWORD: password, MYSQL_DATABASE: database } = env;
  if (!host || !user || !database) return null;
  return {
    host,
    port: Number(env.MYSQL_PORT) || 3306,
    user,
    password: password || '',
    database,
    charset: 'utf8mb4',
    connectTimeout: 15_000,
    ...(env.MYSQL_SSL === '1' ? { ssl: {} } : {})
  };
}

export const TABLES = {
  sheuli_users: {
    key: 'id',
    columns: {
      id: 'BIGINT NOT NULL', email: 'VARCHAR(255)', name: 'VARCHAR(255)', role: 'VARCHAR(20)', account_type: 'VARCHAR(20)',
      credit_usd: 'DOUBLE', used_usd: 'DOUBLE', disabled: 'TINYINT', business_name: 'VARCHAR(255)', business_category: 'VARCHAR(100)',
      business_phone: 'VARCHAR(60)', business_address: 'TEXT', created_at: 'VARCHAR(25)', last_login_at: 'VARCHAR(25)'
    },
    rows: (master) =>
      master
        .prepare(
          `SELECT u.id, u.email, u.name, u.role, u.account_type, u.credit_usd, u.used_usd, u.disabled,
             b.name AS business_name, b.category AS business_category, b.phone AS business_phone, b.address AS business_address,
             u.created_at, u.last_login_at
           FROM users u LEFT JOIN businesses b ON b.owner_user_id = u.id ORDER BY u.id`
        )
        .all()
  },
  sheuli_payments: {
    key: 'id',
    columns: {
      id: 'BIGINT NOT NULL', user_id: 'BIGINT', price_bdt: 'DOUBLE', credit_usd: 'DOUBLE', method_kind: 'VARCHAR(30)', method_label: 'VARCHAR(255)',
      sender: 'VARCHAR(100)', trx_id: 'VARCHAR(100)', status: 'VARCHAR(20)', admin_note: 'TEXT', reviewed_at: 'VARCHAR(25)', created_at: 'VARCHAR(25)'
    },
    rows: (master) =>
      master
        .prepare(
          `SELECT id, user_id, price_bdt, credit_usd, method_kind, method_label, sender, trx_id, status, admin_note, reviewed_at, created_at
           FROM topup_requests ORDER BY id`
        )
        .all()
  },
  sheuli_orders: {
    key: 'user_id, id',
    columns: {
      user_id: 'BIGINT NOT NULL', id: 'BIGINT NOT NULL', number: 'VARCHAR(40)', contact_id: 'VARCHAR(150)', contact_name: 'VARCHAR(255)',
      items: 'MEDIUMTEXT', fields: 'MEDIUMTEXT', total: 'DOUBLE', delivery: 'DOUBLE', status: 'VARCHAR(20)', created_at: 'VARCHAR(25)', updated_at: 'VARCHAR(25)'
    }
  }
};

// Every account's orders, from that account's own database. One that cannot be
// read is left as it already is in MySQL.
export function readOrders(tenantsDir, userIds, log) {
  const found = new Map();
  for (const userId of userIds) {
    const file = path.join(tenantsDir, String(userId), 'data', 'sheuli.db');
    if (!fs.existsSync(file)) {
      found.set(userId, []);
      continue;
    }
    let db;
    try {
      db = new Database(file, { readonly: true, fileMustExist: true });
      const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get();
      const rows = has ? db.prepare('SELECT * FROM orders ORDER BY id').all() : [];
      found.set(userId, rows.map((r) => ({ ...r, user_id: userId })));
    } catch (err) {
      log?.warn({ userId, err: err.message }, 'Could not read orders for the MySQL copy');
    } finally {
      db?.close();
    }
  }
  return found;
}

const createSql = (name, { columns, key }) =>
  `CREATE TABLE IF NOT EXISTS ${name} (${Object.entries(columns).map(([c, type]) => `\`${c}\` ${type}`).join(', ')}, PRIMARY KEY (${key})) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

// Creates the tables, and adds columns that a newer version brought.
export async function migrate(connection) {
  for (const [name, table] of Object.entries(TABLES)) {
    await connection.query(createSql(name, table));
    const [existing] = await connection.query(`SHOW COLUMNS FROM ${name}`);
    if (!existing?.length) continue;
    const have = new Set(existing.map((c) => String(c.Field).toLowerCase()));
    for (const [column, type] of Object.entries(table.columns)) {
      if (!have.has(column)) await connection.query(`ALTER TABLE ${name} ADD COLUMN \`${column}\` ${type.replace(' NOT NULL', '')}`);
    }
  }
}

async function replace(connection, name, rows, where = '', values = []) {
  const columns = Object.keys(TABLES[name].columns);
  await connection.beginTransaction();
  try {
    await connection.query(`DELETE FROM ${name}${where}`, values);
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH).map((row) => columns.map((c) => row[c] ?? null));
      await connection.query(`INSERT INTO ${name} (${columns.map((c) => `\`${c}\``).join(', ')}) VALUES ?`, [batch]);
    }
    await connection.commit();
  } catch (err) {
    await connection.rollback().catch(() => {});
    throw err;
  }
}

export async function connectMysql(config) {
  const mysql = await import('mysql2/promise');
  return (mysql.default || mysql).createConnection(config);
}

// One connection per run (shared hosts allow few), and only what changed since
// the last run is written again.
// What usually goes wrong with MySQL on shared hosting, in plain words.
export function mysqlHint(err) {
  if (err.code === 'ER_HOST_NOT_PRIVILEGED' || /is not allowed to connect/i.test(err.message)) return 'Add this computer\'s IP address in cPanel > Remote MySQL.';
  if (err.code === 'ER_ACCESS_DENIED_ERROR') return 'Check the user name and password, that the user is added to the database in cPanel, and that this IP is in Remote MySQL.';
  if (err.code === 'ER_DBACCESS_DENIED_ERROR' || err.code === 'ER_BAD_DB_ERROR') return 'Check the database name (capital letters matter) and that the user is added to it with all privileges.';
  if (err.code === 'ETIMEDOUT' || err.code === 'ECONNREFUSED') return 'The server did not answer on port 3306. Ask your host whether remote MySQL is open.';
  return '';
}

export function createMysqlSync({ config, tenantsDir, log, master = getMasterDb, connect = connectMysql }) {
  const written = new Map();
  let running = null;

  async function run() {
    const db = master();
    const users = TABLES.sheuli_users.rows(db);
    const userIds = users.map((u) => u.id);
    const jobs = [
      { id: 'users', name: 'sheuli_users', rows: users },
      { id: 'payments', name: 'sheuli_payments', rows: TABLES.sheuli_payments.rows(db) },
      ...[...readOrders(tenantsDir, userIds, log)].map(([userId, rows]) => ({ id: `orders:${userId}`, name: 'sheuli_orders', rows, where: ' WHERE user_id = ?', values: [userId] }))
    ];
    const changed = jobs
      .map((job) => ({ ...job, hash: crypto.createHash('sha1').update(JSON.stringify(job.rows)).digest('hex') }))
      .filter((job) => written.get(job.id) !== job.hash);
    const counts = { users: users.length, payments: jobs[1].rows.length, orders: jobs.slice(2).reduce((t, j) => t + j.rows.length, 0), changed: changed.length };
    if (!changed.length) return counts;

    const connection = await connect(config);
    try {
      await migrate(connection);
      for (const job of changed) {
        await replace(connection, job.name, job.rows, job.where, job.values);
        written.set(job.id, job.hash);
      }
      // A deleted account takes its orders with it.
      if (userIds.length) await connection.query('DELETE FROM sheuli_orders WHERE user_id NOT IN (?)', [userIds]);
    } finally {
      await connection.end().catch(() => {});
    }
    return counts;
  }

  // Never two at once.
  return () => {
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  };
}

export function startMysqlSync({ env, tenantsDir, log }) {
  const config = mysqlConfig(env);
  if (!config) return null;
  const sync = createMysqlSync({ config, tenantsDir, log });
  const run = () =>
    sync().then(
      (counts) => counts.changed && log.info(counts, 'Copied to MySQL'),
      // The message only: never the connection details.
      (err) => log.warn({ code: err.code, err: err.message }, 'Could not copy to MySQL')
    );
  const first = setTimeout(run, 15_000);
  first.unref();
  const timer = setInterval(run, Math.max(1, Number(env.MYSQL_SYNC_MINUTES) || 5) * 60_000);
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
