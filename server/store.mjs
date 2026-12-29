import { upgradeSolutions } from './solutions-migration.mjs';
import { linkLegacySales } from './client-links.mjs';
import { openPostgres } from './postgres.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const id = () => randomUUID();
export const iso = () => new Date().toISOString();
export const token = () => randomBytes(32).toString('base64url');
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const encode = (value) => JSON.stringify(value);
export const decode = (value) => JSON.parse(value);

export function openStore(path) {
  if (!path) throw new Error('Set DATABASE_PATH before starting the app.');
  if (/^postgres(?:ql)?:\/\//i.test(path)) return openPostgres(path);
  const file = path === ':memory:' ? path : resolve(path);
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file, { timeout: 5000, enableForeignKeyConstraints: true });
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > 12) {
    db.close();
    throw new Error('The database requires a newer app version.');
  }
  const store = {
    db,
    get: (sql, ...params) => db.prepare(sql).get(...params),
    all: (sql, ...params) => db.prepare(sql).all(...params),
    run: (sql, ...params) => db.prepare(sql).run(...params),
    tx(work) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const value = work();
        if (value instanceof Promise) throw new Error('A transaction must be synchronous.');
        db.exec('COMMIT');
        return value;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  if (version === 0) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version === 0) {
      db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=1');
    }
  });
  if (version < 2) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 2) {
      db.exec(readFileSync(new URL('./workspaces.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=2');
    }
  });
  if (version < 3) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 3) {
      db.exec(readFileSync(new URL('./solutions.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=3');
    }
  });
  if (version < 4) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 4) {
      db.exec(readFileSync(new URL('./project-library.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=4');
    }
  });
  if (version < 5) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 5) {
      db.exec(readFileSync(new URL('./client-sales.sql', import.meta.url), 'utf8'));
      linkLegacySales(store,id);
      db.exec('PRAGMA user_version=5');
    }
  });
  if (version < 6) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 6) {
      db.exec(readFileSync(new URL('./upload-parts.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=6');
    }
  });
  if (version < 7) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 7) {
      db.exec(readFileSync(new URL('./tutorial-visits.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=7');
    }
  });
  if (version < 8) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 8) {
      db.exec(readFileSync(new URL('./solutions-delivery.sql', import.meta.url), 'utf8'));
      upgradeSolutions(store);
      db.exec('PRAGMA user_version=8');
    }
  });
  if (version < 9) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 9) {
      db.exec(readFileSync(new URL('./client-archive.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=9');
    }
  });
  if (version < 10) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 10) {
      db.exec(readFileSync(new URL('./claude-access.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=10');
    }
  });
  if (version < 11) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 11) {
      db.exec(readFileSync(new URL('./file-trash.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=11');
    }
  });
  if (version < 12) store.tx(() => {
    if (store.get('PRAGMA user_version').user_version < 12) {
      db.exec(readFileSync(new URL('./client-note-audience.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=12');
    }
  });
  return store;
}

export const system = Object.freeze({ kind: 'system', id: null, name: 'System' });
export const actorName = (actor) => actor.kind === 'claude' ? 'claude' : actor.name;

export function audit(store, actor, action, entity, entityId = null, clientId = null, details = {}) {
  store.run(`INSERT INTO audit_log(actor,actor_id,action,entity,entity_id,client_id,details,at)
    VALUES(?,?,?,?,?,?,?,?)`, actorName(actor), actor.id, action, entity, entityId, clientId,
    encode(actor.connectionId ? { ...details, via: 'Claude', connection: actor.connectionId } : details), iso());
}

export function requireAdmin(actor) {
  if (actor.kind !== 'user' || actor.role !== 'admin') throw new AppError(403, 'Admin access is required.');
}

export function requireHuman(actor) {
  if (actor.kind !== 'user' || actor.readOnly) throw new AppError(403, 'Use a manager account to make this change.');
}

// A deleted client is hidden from everyone, along with its engagements, cards and files.
export const liveClient = (column) => `NOT EXISTS (SELECT 1 FROM clients gone WHERE gone.id=${column} AND gone.deleted_at IS NOT NULL)`;

// The expression is supplied by callers, never interpolated from a request.
export function clientScope(actor, column) {
  const live = liveClient(column);
  if (actor.kind === 'user' && actor.role === 'admin') return [live, []];
  if (actor.kind === 'claude') {
    return actor.all_clients ? [live, []] : [
      `${live} AND EXISTS (SELECT 1 FROM mcp_clients access WHERE access.client_id=${column} AND access.token_id=?)`, [actor.id],
    ];
  }
  if (actor.kind === 'user') return [
    `${live} AND EXISTS (SELECT 1 FROM workspace_members w WHERE w.user_id=? AND w.line='solutions') AND
      (EXISTS (SELECT 1 FROM clients owner WHERE owner.id=${column} AND owner.owner_id=?)
      OR EXISTS (SELECT 1 FROM client_members member WHERE member.client_id=${column} AND member.user_id=?))`,
    [actor.id, actor.id, actor.id],
  ];
  return ['0=1', []];
}

export function clientFor(store, actor, clientId) {
  const [where, args] = clientScope(actor, 'c.id');
  const client = store.get(`SELECT c.*, u.name AS owner_name FROM clients c
    JOIN users u ON u.id=c.owner_id WHERE c.id=? AND (${where})`, clientId, ...args);
  if (!client) throw new AppError(404, 'Client not found.');
  return client;
}

export function canAccessClient(store, userId, clientId) {
  const user = store.get('SELECT id, role FROM users WHERE id=? AND enabled=1', userId);
  if (!user) return false;
  const [where, params] = clientScope({ kind: 'user', ...user }, 'c.id');
  return Boolean(store.get(`SELECT 1 FROM clients c WHERE c.id=? AND (${where})`, clientId, ...params));
}
