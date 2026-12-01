import {
  normalizeMessageRow,
  type Contact,
  type LocalContact,
  type LocalMessage,
  type Message,
  type SyncStatus,
} from '@chatpad/shared';
import * as SQLite from 'expo-sqlite';

export interface OutboxRow {
  seq: number;
  entity: 'contact' | 'message';
  action: 'upsert' | 'delete';
  record_id: string;
  payload: string;
  created_at: string;
}

interface RawContactSqliteRow {
  id: string;
  name: string;
  icon: string;
  is_pinned: number;
  is_locked: number;
  last_message_at: string;
  created_at: string;
  sync_status: string;
}

interface RawMessageSqliteRow {
  id: string;
  contact_id: string;
  content: string;
  type: string;
  is_completed: number;
  is_priority: number;
  is_pinned: number;
  is_edited: number;
  reply_to_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  sync_status: string;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
const dbListeners = new Set<() => void>();

export function subscribeDbChanges(listener: () => void): () => void {
  dbListeners.add(listener);
  return () => dbListeners.delete(listener);
}

export function notifyDbChanged(): void {
  dbListeners.forEach((fn) => fn());
}

export async function getSqliteDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('chatpad_mobile_v1.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS contacts (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          icon TEXT NOT NULL,
          is_pinned INTEGER NOT NULL DEFAULT 0,
          is_locked INTEGER NOT NULL DEFAULT 0,
          last_message_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          sync_status TEXT NOT NULL DEFAULT 'synced'
        );

        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY NOT NULL,
          contact_id TEXT NOT NULL,
          content TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'note',
          is_completed INTEGER NOT NULL DEFAULT 0,
          is_priority INTEGER NOT NULL DEFAULT 0,
          is_pinned INTEGER NOT NULL DEFAULT 0,
          is_edited INTEGER NOT NULL DEFAULT 0,
          reply_to_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          sync_status TEXT NOT NULL DEFAULT 'synced'
        );

        CREATE INDEX IF NOT EXISTS idx_mobile_messages_contact
          ON messages (contact_id, created_at ASC);

        CREATE TABLE IF NOT EXISTS outbox (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          entity TEXT NOT NULL,
          action TEXT NOT NULL,
          record_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

function mapSqliteContact(row: RawContactSqliteRow): LocalContact {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    is_pinned: Boolean(row.is_pinned),
    is_locked: Boolean(row.is_locked),
    last_message_at: row.last_message_at,
    created_at: row.created_at,
    sync_status: (row.sync_status as SyncStatus) || 'synced',
  };
}

function mapSqliteMessage(row: RawMessageSqliteRow): LocalMessage {
  const normalized = normalizeMessageRow({
    id: row.id,
    contact_id: row.contact_id,
    content: row.content,
    type: row.type,
    is_completed: Boolean(row.is_completed),
    is_priority: Boolean(row.is_priority),
    is_pinned: Boolean(row.is_pinned),
    is_edited: Boolean(row.is_edited),
    reply_to_id: row.reply_to_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  });

  return {
    ...normalized,
    sync_status: (row.sync_status as SyncStatus) || 'synced',
  };
}

export async function readAllLocalContacts(): Promise<LocalContact[]> {
  const db = await getSqliteDb();
  const rows = await db.getAllAsync<RawContactSqliteRow>(
    'SELECT * FROM contacts ORDER BY is_pinned DESC, last_message_at DESC',
  );
  return rows.map(mapSqliteContact);
}

export async function readAllLocalMessages(): Promise<LocalMessage[]> {
  const db = await getSqliteDb();
  const rows = await db.getAllAsync<RawMessageSqliteRow>(
    'SELECT * FROM messages WHERE deleted_at IS NULL ORDER BY created_at ASC',
  );
  return rows.map(mapSqliteMessage);
}

export async function getOutboxCount(): Promise<number> {
  const db = await getSqliteDb();
  const row = await db.getFirstAsync<{ total: number }>(
    'SELECT COUNT(*) as total FROM outbox',
  );
  return row?.total ?? 0;
}

export async function upsertLocalContact(
  contact: Contact,
  syncStatus: SyncStatus = 'synced',
  silent = false,
): Promise<void> {
  const db = await getSqliteDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO contacts
      (id, name, icon, is_pinned, is_locked, last_message_at, created_at, sync_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      contact.id,
      contact.name,
      contact.icon,
      contact.is_pinned ? 1 : 0,
      contact.is_locked ? 1 : 0,
      contact.last_message_at,
      contact.created_at,
      syncStatus,
    ],
  );
  if (!silent) notifyDbChanged();
}

export async function deleteLocalContactCascade(
  contactId: string,
  silent = false,
): Promise<void> {
  const db = await getSqliteDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `DELETE FROM outbox WHERE entity = 'message' AND record_id IN (
        SELECT id FROM messages WHERE contact_id = ?
      )`,
      [contactId],
    );
    await db.runAsync('DELETE FROM messages WHERE contact_id = ?', [contactId]);
    await db.runAsync('DELETE FROM contacts WHERE id = ?', [contactId]);
  });
  if (!silent) notifyDbChanged();
}

export async function upsertLocalMessage(
  message: Message,
  syncStatus: SyncStatus = 'synced',
  silent = false,
): Promise<void> {
  const db = await getSqliteDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO messages
      (id, contact_id, content, type, is_completed, is_priority, is_pinned, is_edited, reply_to_id, created_at, updated_at, deleted_at, sync_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      message.id,
      message.contact_id,
      message.content,
      message.type,
      message.is_completed ? 1 : 0,
      message.is_priority ? 1 : 0,
      message.is_pinned ? 1 : 0,
      message.is_edited ? 1 : 0,
      message.reply_to_id ?? null,
      message.created_at,
      message.updated_at,
      message.deleted_at ?? null,
      syncStatus,
    ],
  );
  if (!silent) notifyDbChanged();
}

export async function deleteLocalMessage(
  messageId: string,
  silent = false,
): Promise<void> {
  const db = await getSqliteDb();
  await db.runAsync('DELETE FROM messages WHERE id = ?', [messageId]);
  if (!silent) notifyDbChanged();
}

export async function enqueueSqliteOutbox(params: {
  entity: 'contact' | 'message';
  action: 'upsert' | 'delete';
  recordId: string;
  payload: Contact | Message | { id: string };
}): Promise<void> {
  const db = await getSqliteDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'DELETE FROM outbox WHERE entity = ? AND record_id = ?',
      [params.entity, params.recordId],
    );
    await db.runAsync(
      `INSERT INTO outbox (entity, action, record_id, payload, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [
        params.entity,
        params.action,
        params.recordId,
        JSON.stringify(params.payload),
        new Date().toISOString(),
      ],
    );
  });
  notifyDbChanged();
}

export async function listSqliteOutbox(): Promise<OutboxRow[]> {
  const db = await getSqliteDb();
  return db.getAllAsync<OutboxRow>('SELECT * FROM outbox ORDER BY seq ASC');
}

export async function removeSqliteOutboxSeq(seq: number): Promise<void> {
  const db = await getSqliteDb();
  await db.runAsync('DELETE FROM outbox WHERE seq = ?', [seq]);
  notifyDbChanged();
}
