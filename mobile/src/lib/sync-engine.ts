import {
  DEFAULT_CONTACT_ICON,
  DEFAULT_CONTACT_NAME,
  FALLBACK_CONTACT_ICON,
  MAX_PINNED_MESSAGES,
  createChatPadClient,
  ensureDefaultContact,
  fetchContacts,
  fetchMessages,
  parseEditedMessage,
  parseMessageInput,
  parseTodoList,
  serializeTodoList,
  setAllTodoListItems,
  subscribeChatPadRealtime,
  toggleTodoListItem,
  type ChatPadSupabaseClient,
  type Contact,
  type ContactInsert,
  type ContactUpdate,
  type LocalContact,
  type LocalMessage,
  type Message,
} from '@chatpad/shared';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import {
  deleteLocalContactCascade,
  deleteLocalMessage,
  enqueueSqliteOutbox,
  getSqliteDb,
  listSqliteOutbox,
  notifyDbChanged,
  readAllLocalContacts,
  readAllLocalMessages,
  removeSqliteOutboxSeq,
  upsertLocalContact,
  upsertLocalMessage,
} from './sqlite-db';

const extra = (Constants.expoConfig?.extra ?? {}) as {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
};

const supabaseUrl = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ??
  extra.supabaseUrl ??
  ''
).trim();
const supabaseAnonKey = (
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??
  extra.supabaseAnonKey ??
  ''
).trim();

export const mobileSupabase: ChatPadSupabaseClient | null =
  supabaseUrl && supabaseAnonKey
    ? createChatPadClient({ supabaseUrl, supabaseAnonKey })
    : null;

export type MobileConnectionState =
  | 'connecting'
  | 'online'
  | 'offline'
  | 'error';

function stripContactMeta(contact: LocalContact): Contact {
  const { sync_status: _ignored, ...clean } = contact;
  return clean;
}

function stripMessageMeta(message: LocalMessage): Message {
  const { sync_status: _ignored, ...clean } = message;
  return clean;
}

export async function ensureMobileQuickInbox(): Promise<Contact> {
  const existing = await readAllLocalContacts();
  if (existing.length > 0) {
    const quick = existing.find((c) => c.name === DEFAULT_CONTACT_NAME);
    return stripContactMeta(quick ?? existing[0]);
  }

  const now = new Date().toISOString();
  const fallback: Contact = {
    id: Crypto.randomUUID(),
    name: DEFAULT_CONTACT_NAME,
    icon: DEFAULT_CONTACT_ICON,
    is_pinned: true,
    is_locked: false,
    last_message_at: now,
    created_at: now,
  };

  await upsertLocalContact(fallback, 'pending_upsert');
  await enqueueSqliteOutbox({
    entity: 'contact',
    action: 'upsert',
    recordId: fallback.id,
    payload: fallback,
  });
  return fallback;
}

export async function flushMobileOutbox(): Promise<void> {
  if (!mobileSupabase) return;

  const items = await listSqliteOutbox();
  for (const item of items) {
    const parsedPayload = JSON.parse(item.payload) as
      | LocalContact
      | LocalMessage
      | { id: string };

    if (item.entity === 'contact') {
      if (item.action === 'upsert') {
        const contact = stripContactMeta(parsedPayload as LocalContact);
        const { error } = await mobileSupabase.from('contacts').upsert(contact);
        if (error) throw error;
        await upsertLocalContact(contact, 'synced', true);
      } else {
        const { error } = await mobileSupabase
          .from('contacts')
          .delete()
          .eq('id', item.record_id);
        if (error) throw error;
      }
    } else if (item.entity === 'message') {
      if (item.action === 'upsert') {
        const message = stripMessageMeta(parsedPayload as LocalMessage);
        const { error } = await mobileSupabase.from('messages').upsert(message);
        if (error) throw error;
        if (message.deleted_at === null) {
          await upsertLocalMessage(message, 'synced', true);
        }
      } else {
        const { error } = await mobileSupabase
          .from('messages')
          .delete()
          .eq('id', item.record_id);
        if (error) throw error;
      }
    }

    await removeSqliteOutboxSeq(item.seq);
  }
}

export async function syncMobileWithRemote(): Promise<void> {
  if (!mobileSupabase) {
    await ensureMobileQuickInbox();
    throw new Error(
      'EXPO_PUBLIC_SUPABASE_URL atau EXPO_PUBLIC_SUPABASE_ANON_KEY belum ditemukan.',
    );
  }

  // Deduplicate cold-start local Quick Inbox placeholder if remote already has one
  const remoteBeforeFlush = await fetchContacts(mobileSupabase);
  const remoteQuickInbox = remoteBeforeFlush.find(
    (c) => c.name === DEFAULT_CONTACT_NAME,
  );

  if (remoteQuickInbox) {
    const localContacts = await readAllLocalContacts();
    const localDup = localContacts.find(
      (c) =>
        c.name === DEFAULT_CONTACT_NAME &&
        c.id !== remoteQuickInbox.id &&
        c.sync_status === 'pending_upsert',
    );
    if (localDup) {
      const localMessages = await readAllLocalMessages();
      const hasOrphans = localMessages.some((m) => m.contact_id === localDup.id);
      if (!hasOrphans) {
        const db = await getSqliteDb();
        await db.withTransactionAsync(async () => {
          await upsertLocalContact(remoteQuickInbox, 'synced', true);
          await db.runAsync('DELETE FROM contacts WHERE id = ?', [localDup.id]);
          await db.runAsync(
            "DELETE FROM outbox WHERE entity = 'contact' AND record_id = ?",
            [localDup.id],
          );
        });
      }
    }
  }

  await flushMobileOutbox();
  await ensureDefaultContact(mobileSupabase);

  const [remoteContacts, remoteMessages] = await Promise.all([
    fetchContacts(mobileSupabase),
    fetchMessages(mobileSupabase),
  ]);

  const remoteContactIds = new Set(remoteContacts.map((c) => c.id));
  const remoteMessageIds = new Set(remoteMessages.map((m) => m.id));

  const [localContacts, localMessages] = await Promise.all([
    readAllLocalContacts(),
    readAllLocalMessages(),
  ]);

  const db = await getSqliteDb();
  await db.withTransactionAsync(async () => {
    for (const lc of localContacts) {
      if (lc.sync_status === 'synced' && !remoteContactIds.has(lc.id)) {
        await db.runAsync('DELETE FROM contacts WHERE id = ?', [lc.id]);
      }
    }

    for (const rc of remoteContacts) {
      const existing = localContacts.find((c) => c.id === rc.id);
      if (!existing || existing.sync_status !== 'pending_upsert') {
        await upsertLocalContact(rc, 'synced', true);
      }
    }

    for (const lm of localMessages) {
      if (lm.sync_status === 'synced' && !remoteMessageIds.has(lm.id)) {
        await db.runAsync('DELETE FROM messages WHERE id = ?', [lm.id]);
      }
    }

    for (const rm of remoteMessages) {
      const existing = localMessages.find((m) => m.id === rm.id);
      if (!existing || existing.sync_status !== 'pending_upsert') {
        await upsertLocalMessage(rm, 'synced', true);
      }
    }
  });

  notifyDbChanged();
}

export function startMobileRealtimeListeners(
  onStatusChange?: (state: MobileConnectionState, errMsg?: string) => void,
): () => void {
  if (!mobileSupabase) {
    onStatusChange?.('error', 'Kredensial Supabase belum diatur.');
    return () => {};
  }

  return subscribeChatPadRealtime(
    mobileSupabase,
    {
      onContactChange: ({ eventType, newRow, oldRow }) => {
        void (async () => {
          if (eventType === 'DELETE') {
            if (oldRow?.id) await deleteLocalContactCascade(oldRow.id);
            return;
          }
          if (newRow) {
            await upsertLocalContact(newRow, 'synced');
          }
        })();
      },
      onMessageChange: ({ eventType, newRow, oldRow }) => {
        void (async () => {
          if (eventType === 'DELETE') {
            if (oldRow?.id) await deleteLocalMessage(oldRow.id);
            return;
          }
          if (newRow) {
            if (newRow.deleted_at !== null) {
              await deleteLocalMessage(newRow.id);
              return;
            }
            await upsertLocalMessage(newRow, 'synced');
          }
        })();
      },
      onStatusChange: (status, err) => {
        if (status === 'SUBSCRIBED') {
          onStatusChange?.('online');
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          onStatusChange?.('offline', err?.message);
        }
      },
    },
    'chatpad-mobile-realtime',
  );
}

// ============================================================================
// Offline-First Mutations (Optimistic SQLite + Supabase Push / Outbox Queue)
// ============================================================================

async function pushContactOrQueue(raw: LocalContact): Promise<void> {
  const contact = stripContactMeta(raw);
  if (!mobileSupabase) {
    await enqueueSqliteOutbox({
      entity: 'contact',
      action: 'upsert',
      recordId: contact.id,
      payload: contact,
    });
    return;
  }

  const { error } = await mobileSupabase.from('contacts').upsert(contact);
  if (error) {
    await enqueueSqliteOutbox({
      entity: 'contact',
      action: 'upsert',
      recordId: contact.id,
      payload: contact,
    });
    return;
  }
  await upsertLocalContact(contact, 'synced');
}

async function pushMessageOrQueue(raw: LocalMessage): Promise<void> {
  const message = stripMessageMeta(raw);
  if (!mobileSupabase) {
    await enqueueSqliteOutbox({
      entity: 'message',
      action: 'upsert',
      recordId: message.id,
      payload: message,
    });
    return;
  }

  const { error } = await mobileSupabase.from('messages').upsert(message);
  if (error) {
    await enqueueSqliteOutbox({
      entity: 'message',
      action: 'upsert',
      recordId: message.id,
      payload: message,
    });
    return;
  }
  if (message.deleted_at === null) {
    await upsertLocalMessage(message, 'synced');
  }
}

async function touchLocalContactTimestamp(
  contactId: string,
  iso: string,
): Promise<void> {
  const db = await getSqliteDb();
  await db.runAsync(
    'UPDATE contacts SET last_message_at = ? WHERE id = ? AND last_message_at < ?',
    [iso, contactId, iso],
  );
}

export async function createMobileContact(
  input: Pick<ContactInsert, 'name' | 'icon' | 'is_pinned' | 'is_locked'>,
): Promise<Contact> {
  const name = input.name.trim();
  if (!name) throw new Error('Nama kontak tidak boleh kosong.');

  const now = new Date().toISOString();
  const contact: Contact = {
    id: Crypto.randomUUID(),
    name,
    icon: input.icon?.trim() || FALLBACK_CONTACT_ICON,
    is_pinned: Boolean(input.is_pinned),
    is_locked: Boolean(input.is_locked),
    last_message_at: now,
    created_at: now,
  };

  await upsertLocalContact(contact, 'pending_upsert');
  void pushContactOrQueue(contact);
  return contact;
}

export async function updateMobileContact(
  current: LocalContact,
  patch: ContactUpdate,
): Promise<Contact> {
  const nextName =
    typeof patch.name === 'string' ? patch.name.trim() : current.name;
  if (!nextName) throw new Error('Nama kontak tidak boleh kosong.');

  const updated: Contact = {
    id: current.id,
    name: nextName,
    icon:
      typeof patch.icon === 'string'
        ? patch.icon.trim() || FALLBACK_CONTACT_ICON
        : current.icon,
    is_pinned:
      typeof patch.is_pinned === 'boolean' ? patch.is_pinned : current.is_pinned,
    is_locked:
      typeof patch.is_locked === 'boolean' ? patch.is_locked : current.is_locked,
    last_message_at: patch.last_message_at ?? current.last_message_at,
    created_at: current.created_at,
  };

  await upsertLocalContact(updated, 'pending_upsert');
  void pushContactOrQueue(updated);
  return updated;
}

export async function deleteMobileContact(contactId: string): Promise<void> {
  await deleteLocalContactCascade(contactId);

  if (!mobileSupabase) {
    await enqueueSqliteOutbox({
      entity: 'contact',
      action: 'delete',
      recordId: contactId,
      payload: { id: contactId },
    });
    return;
  }

  const { error } = await mobileSupabase
    .from('contacts')
    .delete()
    .eq('id', contactId);
  if (error) {
    await enqueueSqliteOutbox({
      entity: 'contact',
      action: 'delete',
      recordId: contactId,
      payload: { id: contactId },
    });
  }
}

export async function sendMobileMessage(params: {
  contactId: string;
  rawInput: string;
  replyToId?: string | null;
}): Promise<Message> {
  const parsed = parseMessageInput(params.rawInput);
  if (!parsed.content) {
    throw new Error('Isi pesan tidak boleh kosong.');
  }

  const isCompleted =
    parsed.type === 'todo' && parsed.content.includes('- [')
      ? parseTodoList(parsed.content, false).allCompleted
      : false;

  const now = new Date().toISOString();
  const message: Message = {
    id: Crypto.randomUUID(),
    contact_id: params.contactId,
    content: parsed.content,
    type: parsed.type,
    is_completed: isCompleted,
    is_priority: parsed.is_priority,
    is_pinned: false,
    is_edited: false,
    reply_to_id: params.replyToId ?? null,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  await touchLocalContactTimestamp(params.contactId, now);
  await upsertLocalMessage(message, 'pending_upsert');
  void pushMessageOrQueue(message);
  return message;
}

export async function editMobileMessage(
  current: LocalMessage,
  rawInput: string,
): Promise<Message> {
  const parsed = parseEditedMessage(rawInput, current);
  if (!parsed.content) {
    throw new Error('Isi pesan tidak boleh kosong.');
  }

  const updated: Message = {
    ...stripMessageMeta(current),
    content: parsed.content,
    type: parsed.type,
    is_priority: parsed.is_priority,
    is_completed: parsed.is_completed,
    is_edited: true,
    updated_at: new Date().toISOString(),
  };

  await upsertLocalMessage(updated, 'pending_upsert');
  void pushMessageOrQueue(updated);
  return updated;
}

export async function sendMobileTodoList(params: {
  contactId: string;
  title: string;
  items: { text: string; completed?: boolean }[];
  isPriority: boolean;
  replyToId?: string | null;
}): Promise<Message> {
  const content = serializeTodoList(
    params.title,
    params.items.map((i) => ({ text: i.text, completed: Boolean(i.completed) })),
  );
  if (!content) {
    throw new Error('Tambahkan minimal satu item tugas.');
  }

  const parsed = parseTodoList(content, false);
  const now = new Date().toISOString();
  const message: Message = {
    id: Crypto.randomUUID(),
    contact_id: params.contactId,
    content,
    type: 'todo',
    is_completed: parsed.allCompleted,
    is_priority: params.isPriority,
    is_pinned: false,
    is_edited: false,
    reply_to_id: params.replyToId ?? null,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  await touchLocalContactTimestamp(params.contactId, now);
  await upsertLocalMessage(message, 'pending_upsert');
  void pushMessageOrQueue(message);
  return message;
}

export async function editMobileTodoList(
  current: LocalMessage,
  params: {
    title: string;
    items: { text: string; completed: boolean }[];
    isPriority: boolean;
  },
): Promise<Message> {
  const content = serializeTodoList(params.title, params.items);
  if (!content) {
    throw new Error('Tambahkan minimal satu item tugas.');
  }
  const parsed = parseTodoList(content, false);

  const updated: Message = {
    ...stripMessageMeta(current),
    content,
    type: 'todo',
    is_priority: params.isPriority,
    is_completed: parsed.allCompleted,
    is_edited: true,
    updated_at: new Date().toISOString(),
  };

  await upsertLocalMessage(updated, 'pending_upsert');
  void pushMessageOrQueue(updated);
  return updated;
}

export async function toggleMobileTodoItem(
  current: LocalMessage,
  itemId: string,
): Promise<Message> {
  const toggled = toggleTodoListItem(
    current.content,
    current.is_completed,
    itemId,
  );
  const updated: Message = {
    ...stripMessageMeta(current),
    content: toggled.content,
    is_completed: toggled.is_completed,
    updated_at: new Date().toISOString(),
  };

  await upsertLocalMessage(updated, 'pending_upsert');
  void pushMessageOrQueue(updated);
  return updated;
}

export async function setAllMobileTodoItems(
  current: LocalMessage,
  completed: boolean,
): Promise<Message> {
  const next = setAllTodoListItems(
    current.content,
    current.is_completed,
    completed,
  );
  const updated: Message = {
    ...stripMessageMeta(current),
    content: next.content,
    is_completed: next.is_completed,
    updated_at: new Date().toISOString(),
  };

  await upsertLocalMessage(updated, 'pending_upsert');
  void pushMessageOrQueue(updated);
  return updated;
}

export async function softDeleteMobileMessage(
  current: LocalMessage,
): Promise<void> {
  const now = new Date().toISOString();
  const softDeleted: Message = {
    ...stripMessageMeta(current),
    is_pinned: false,
    deleted_at: now,
    updated_at: now,
  };

  await deleteLocalMessage(current.id);
  void pushMessageOrQueue(softDeleted);
}

export async function toggleMobileMessagePin(
  current: LocalMessage,
): Promise<Message> {
  const nextPinned = !current.is_pinned;

  if (nextPinned) {
    const allLocal = await readAllLocalMessages();
    const pinnedCount = allLocal.filter(
      (m) =>
        m.contact_id === current.contact_id &&
        m.is_pinned &&
        m.deleted_at === null &&
        m.id !== current.id,
    ).length;

    if (pinnedCount >= MAX_PINNED_MESSAGES) {
      throw new Error(
        `Maksimal ${MAX_PINNED_MESSAGES} pesan yang dapat di-pin pada satu kontak.`,
      );
    }
  }

  const updated: Message = {
    ...stripMessageMeta(current),
    is_pinned: nextPinned,
    updated_at: new Date().toISOString(),
  };

  await upsertLocalMessage(updated, 'pending_upsert');
  void pushMessageOrQueue(updated);
  return updated;
}

export async function forwardMobileMessage(
  source: LocalMessage,
  targetContactId: string,
): Promise<Message> {
  const now = new Date().toISOString();
  const forwarded: Message = {
    id: Crypto.randomUUID(),
    contact_id: targetContactId,
    content: source.content,
    type: source.type,
    is_completed: source.type === 'todo' ? source.is_completed : false,
    is_priority: source.is_priority,
    is_pinned: false,
    is_edited: false,
    reply_to_id: null,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  await touchLocalContactTimestamp(targetContactId, now);
  await upsertLocalMessage(forwarded, 'pending_upsert');
  void pushMessageOrQueue(forwarded);
  return forwarded;
}
