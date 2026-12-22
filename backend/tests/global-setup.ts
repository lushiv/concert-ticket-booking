import pg from 'pg';

export async function setup() {
  const testUrl = new URL(process.env.DATABASE_URL!);
  const databaseName = testUrl.pathname.slice(1);

  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
  if (rowCount === 0) await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();

  const { runMigrations } = await import('../src/db/migrate.js');
  const { pool } = await import('../src/db/pool.js');
  await runMigrations();
  await pool.end();
}
