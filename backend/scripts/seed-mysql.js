// Copies every account, payment and order into MySQL once, and says what
// happened: node backend/scripts/seed-mysql.js (settings from .env).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { openMasterDb, closeMasterDb } from '../master.js';
import { ensureBillingSchema } from '../billing.js';
import { mysqlConfig, createMysqlSync, connectMysql, mysqlHint } from '../mysqlSync.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
dotenv.config({ path: path.join(rootDir, '.env') });

const config = mysqlConfig();
if (!config) {
  console.error('Set MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD and MYSQL_DATABASE in .env first.');
  process.exit(1);
}
const failed = (err) => {
  console.error(`MySQL failed: ${err.code || ''} ${err.message}`);
  if (mysqlHint(err)) console.error(mysqlHint(err));
  process.exitCode = 1;
};

// --check: only whether we can get in. Nothing is written.
if (process.argv.includes('--check')) {
  try {
    const connection = await connectMysql(config);
    const [[row]] = await connection.query('SELECT VERSION() AS version');
    await connection.end();
    console.log(`Connected to MySQL ${row.version}. The settings work.`);
  } catch (err) {
    failed(err);
  }
  process.exit();
}

const storage = path.resolve(rootDir, process.env.STORAGE_DIR || './');
openMasterDb(path.join(storage, 'master', 'master.db'));
ensureBillingSchema();
try {
  const sync = createMysqlSync({ config, tenantsDir: path.join(storage, 'tenants'), log: console });
  const counts = await sync();
  console.log(`Done. Users: ${counts.users}, payments: ${counts.payments}, orders: ${counts.orders}.`);
} catch (err) {
  failed(err);
} finally {
  closeMasterDb();
}
