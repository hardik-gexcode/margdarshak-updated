'use strict';

// Copy one consistent Turso read transaction into a separate, in-memory SQLite
// database. Only the in-memory database ever receives schema or data writes.
const quote = name => '"' + name.replaceAll('"', '""') + '"';
const required = [
  'users', 'sessions', 'avatars', 'learner_activity', 'agni_events', 'agni_entries',
  'course_orders', 'course_receipts', 'course_enrollments', 'course_playback',
  'course_certificates', 'admin_sessions', 'learner_resets', 'ai_usage', 'course_reward_versions'
];

function verify(bytes) {
  const Database = require('better-sqlite3');
  const db = new Database(bytes);
  try {
    if (db.pragma('integrity_check', {simple:true}) !== 'ok' || db.pragma('foreign_key_check').length) {
      throw Error('Invalid database');
    }
    for (const name of required) db.prepare('SELECT 1 FROM ' + quote(name) + ' LIMIT 1').get();
    if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) throw Error('Empty production database');
    return db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get().n;
  } finally {
    db.close();
  }
}

async function copyTable(tx, db, table) {
  const name = quote(table.name);
  const rowid = !/WITHOUT\s+ROWID/i.test(table.sql);
  // Allow for 2 MiB avatars and transport encoding overhead.
  const page = table.name === 'avatars' ? 2 : 250;
  let after = null, count = 0, insert;
  if (table.name === 'sqlite_sequence') db.exec('DELETE FROM sqlite_sequence');
  for (;;) {
    const sql = rowid
      ? 'SELECT rowid AS __source_rowid, * FROM ' + name +
        (after === null ? '' : ' WHERE rowid > ?') + ' ORDER BY rowid LIMIT ' + page
      : 'SELECT * FROM ' + name + ' LIMIT ' + page + ' OFFSET ' + count;
    const result = await tx.execute({sql, args:after === null ? [] : [after]});
    if (!result.rows.length) break;
    if (!insert) {
      const cols = result.columns.map((col, i) => rowid && i === 0 ? 'rowid' : quote(col));
      insert = db.prepare('INSERT INTO ' + name + '(' + cols.join(',') +
        ') VALUES (' + cols.map(() => '?').join(',') + ')');
    }
    for (const row of result.rows) {
      insert.run(...Array.from(row, x => x instanceof ArrayBuffer ? Buffer.from(x) : x));
      if (rowid) after = row[0];
    }
    count += result.rows.length;
    if (result.rows.length < page) break;
  }
  if (db.prepare('SELECT COUNT(*) n FROM ' + name).get().n !== count) throw Error('Row count mismatch');
}

async function snapshot(client) {
  const Database = require('better-sqlite3');
  const db = new Database(':memory:');
  let tx;
  try {
    tx = await client.transaction('read');
    const schema = (await tx.execute("SELECT name, type, sql FROM sqlite_master WHERE sql IS NOT NULL " +
      "AND (name NOT LIKE 'sqlite_%' OR name='sqlite_sequence') ORDER BY rowid")).rows;
    db.exec('PRAGMA foreign_keys=OFF; BEGIN');
    const tables = schema.filter(r => r.type === 'table');
    for (const t of tables) if (t.name !== 'sqlite_sequence') db.exec(t.sql);
    // Preserve the source AUTOINCREMENT high water marks even after row deletions.
    tables.sort((a, b) => Number(a.name === 'sqlite_sequence') - Number(b.name === 'sqlite_sequence'));
    for (const t of tables) await copyTable(tx, db, t);
    await tx.commit();
    for (const r of schema) if (r.type !== 'table') db.exec(r.sql);
    db.exec('COMMIT');
    return db.serialize();
  } finally {
    tx?.close();
    db.close();
  }
}

async function productionSnapshot() {
  const {createClient} = require('@libsql/client/web');
  const {TURSO_DATABASE_URL:url, TURSO_AUTH_TOKEN:authToken} = process.env;
  if (!authToken || !url || !new URL(url).hostname.endsWith('.turso.io')) throw Error('Database unavailable');
  const client = createClient({url, authToken, intMode:'bigint'});
  try {
    return await snapshot(client);
  } finally {
    client.close();
  }
}
module.exports = {productionSnapshot, snapshot, verify};
