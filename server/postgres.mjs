import { upgradeSolutions } from './solutions-migration.mjs';
import { readFileSync } from 'node:fs';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';

function postgresQuery(sql) {
  // Bind placeholders while leaving quoted strings and identifiers intact.
  let index = 0;
  return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\?/g, part => part === '?' ? '$' + ++index : part);
}

export function openPostgres(connectionString) {
  const { port1, port2 } = new MessageChannel();
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(new URL('./postgres-worker.mjs', import.meta.url), {
    workerData: { connectionString, port: port2, signal }, transferList: [port2], execArgv: [],
  });
  let closed = false;
  function call(op, sql = '', args = []) {
    if (closed) throw new Error('Database connection closed.');
    Atomics.store(signal, 0, 0);
    port1.postMessage({ op, sql, args });
    if (Atomics.wait(signal, 0, 0, 45000) === 'timed-out') {
      closed = true;
      port1.close();
      void worker.terminate();
      throw new Error('Database request timed out.');
    }
    const { result, error } = receiveMessageOnPort(port1).message;
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    return result;
  }
  const store = {
    dialect: 'postgres',
    get: (sql, ...args) => call('get', postgresQuery(sql), args),
    all: (sql, ...args) => call('all', postgresQuery(sql), args),
    run: (sql, ...args) => call('run', postgresQuery(sql), args),
    db: {
      exec: sql => call('run', sql),
      close() {
        if (!closed) {
          try { call('close'); } finally { closed = true; port1.close(); void worker.terminate(); }
        }
      },
    },
    tx(work) {
      call('begin');
      let result;
      try {
        result = work();
        if (result instanceof Promise) throw new Error('A transaction must be synchronous.');
      } catch (error) { call('rollback'); throw error; }
      call('commit');
      return result;
    },
  };
  try {
    store.tx(() => {
      store.db.exec('CREATE TABLE IF NOT EXISTS branded_schema_versions (version integer PRIMARY KEY)');
      if (!store.get('SELECT 1 FROM branded_schema_versions WHERE version=1')) {
        store.db.exec(readFileSync(new URL('./postgres-schema.sql', import.meta.url), 'utf8'));
        store.db.exec(readFileSync(new URL('./upload-parts.sql', import.meta.url), 'utf8'));
        store.run('INSERT INTO branded_schema_versions VALUES (1)');
      }
      if (!store.get('SELECT 1 FROM branded_schema_versions WHERE version=2')) {
        store.db.exec(readFileSync(new URL('./tutorial-visits.sql', import.meta.url), 'utf8'));
        store.run('INSERT INTO branded_schema_versions VALUES (2)');
      }
      if (!store.get('SELECT 1 FROM branded_schema_versions WHERE version=3')) {
        store.db.exec(readFileSync(new URL('./solutions-delivery.sql', import.meta.url), 'utf8'));
        upgradeSolutions(store);
        store.run('INSERT INTO branded_schema_versions VALUES (3)');
      }
      if (!store.get('SELECT 1 FROM branded_schema_versions WHERE version=4')) {
        store.db.exec(readFileSync(new URL('./client-archive.sql', import.meta.url), 'utf8'));
        store.run('INSERT INTO branded_schema_versions VALUES (4)');
      }
      if (!store.get('SELECT 1 FROM branded_schema_versions WHERE version=5')) {
        store.db.exec(readFileSync(new URL('./claude-access.sql', import.meta.url), 'utf8'));
        store.run('INSERT INTO branded_schema_versions VALUES (5)');
      }
      if (!store.get('SELECT 1 FROM branded_schema_versions WHERE version=6')) {
        store.db.exec(readFileSync(new URL('./file-trash.sql', import.meta.url), 'utf8'));
        store.run('INSERT INTO branded_schema_versions VALUES (6)');
      }
      if (!store.get('SELECT 1 FROM branded_schema_versions WHERE version=7')) {
        store.db.exec(readFileSync(new URL('./client-note-audience.sql', import.meta.url), 'utf8'));
        store.run('INSERT INTO branded_schema_versions VALUES (7)');
      }
    });
  } catch (error) { store.db.close(); throw error; }
  return store;
}
