import type { Contact, LocalContact, LocalMessage, Message } from '@chatpad/shared';
import Dexie, { type EntityTable } from 'dexie';

export interface OutboxMutation {
  seq?: number;
  entity: 'contact' | 'message';
  action: 'upsert' | 'delete';
  recordId: string;
  payload: Contact | Message | { id: string };
  createdAt: string;
}

export class ChatPadLocalDB extends Dexie {
  contacts!: EntityTable<LocalContact, 'id'>;
  messages!: EntityTable<LocalMessage, 'id'>;
  outbox!: EntityTable<OutboxMutation, 'seq'>;

  constructor() {
    super('ChatPadDesktopCache');
    this.version(1).stores({
      contacts: 'id, name, is_pinned, is_locked, last_message_at, sync_status',
      messages:
        'id, contact_id, type, is_completed, is_pinned, reply_to_id, created_at, deleted_at, sync_status',
      outbox: '++seq, entity, action, recordId, createdAt',
    });
  }
}

export const localDb = new ChatPadLocalDB();

export async function enqueueOutboxMutation(
  mutation: Omit<OutboxMutation, 'seq' | 'createdAt'>,
): Promise<void> {
  // Collapse older queued mutations for the same entity + recordId
  await localDb.transaction('rw', localDb.outbox, async () => {
    await localDb.outbox
      .where('recordId')
      .equals(mutation.recordId)
      .and((item) => item.entity === mutation.entity)
      .delete();

    await localDb.outbox.add({
      ...mutation,
      createdAt: new Date().toISOString(),
    });
  });
}
