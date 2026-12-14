import { workerData } from 'node:worker_threads';
import pg from 'pg';

// The app uses synchronous transactions for multi-record operations. One connection
// stays checked out for the duration of each transaction, including its savepoints.
const { connectionString, port, signal } = workerData;
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(16, value => Number(value === 't'));
const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 12000,
  idleTimeoutMillis: 15000, statement_timeout: 20000, application_name: 'branded-project-tools' });
pool.on('error', err => console.error('Idle database connection closed:', err.code || err.name));
let transaction;

port.on('message', async ({ op, sql, args }) => {
  try {
    let result;
    if (op === 'begin') {
      transaction = await pool.connect();
      try {
        await transaction.query('BEGIN');
        await transaction.query('SELECT pg_advisory_xact_lock(49532071)');
      } catch (error) { transaction.release(true); transaction = undefined; throw error; }
    } else if (op === 'commit' || op === 'rollback') {
      const client = transaction;
      transaction = undefined;
      try { await client.query(op === 'commit' ? 'COMMIT' : 'ROLLBACK'); client.release(); }
      catch (error) { client.release(true); throw error; }
    } else if (op === 'close') {
      if (transaction) transaction.release(true);
      await pool.end();
    } else {
      const values = args.map(v => v instanceof Uint8Array ? Buffer.from(v) : v);
      const reply = await (transaction || pool).query(sql, values);
      result = op === 'get' ? reply.rows[0] : op === 'all' ? reply.rows : { changes: reply.rowCount || 0 };
    }
    port.postMessage({ result });
  } catch (error) {
    port.postMessage({ error: { message: error.message, code: error.code } });
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  }
});
