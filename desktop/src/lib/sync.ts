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
import { enqueueOutboxMutation, localDb } from './db';

function stripContactMeta(contact: LocalContact): Contact {
  const { sync_status: _ignored, ...clean } = contact;
  return clean;
}

function stripMessageMeta(message: LocalMessage): Message {
  const { sync_status: _ignored, ...clean } = message;
  return clean;
}

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const supabaseClient: ChatPadSupabaseClient | null =
  supabaseUrl && supabaseAnonKey
    ? createChatPadClient({ supabaseUrl, supabaseAnonKey })
    : null;

export type ConnectionState = 'connecting' | 'online' | 'offline' | 'error';

export async function ensureLocalQuickInbox(): Promise<Contact> {
  const existing = await localDb.contacts.toArray();
  if (existing.length > 0) {
    const quick = existing.find((c) => c.name === DEFAULT_CONTACT_NAME);
    return quick ?? existing[0];
  }

  const now = new Date().toISOString();
  const fallbackInbox: Contact = {
    id: crypto.randomUUID(),
    name: DEFAULT_CONTACT_NAME,
    icon: DEFAULT_CONTACT_ICON,
    is_pinned: true,
    is_locked: false,
    last_message_at: now,
    created_at: now,
  };

  await localDb.contacts.put({ ...fallbackInbox, sync_status: 'pending_upsert' });
  await enqueueOutboxMutation({
    entity: 'contact',
    action: 'upsert',
    recordId: fallbackInbox.id,
    payload: fallbackInbox,
  });

  return fallbackInbox;
}

/**
 * Pushes queued offline mutations from IndexedDB outbox to Supabase in order.
 */
export async function flushOutbox(): Promise<void> {
  if (!supabaseClient || !navigator.onLine) return;

  const items = await localDb.outbox.orderBy('seq').toArray();
  for (const item of items) {
    if (item.entity === 'contact') {
      if (item.action === 'upsert') {
        const contact = stripContactMeta(item.payload as LocalContact);
        const { error } = await supabaseClient.from('contacts').upsert(contact);
        if (error) throw error;
        await localDb.contacts.update(contact.id, { sync_status: 'synced' });
      } else {
        const { error } = await supabaseClient
          .from('contacts')
          .delete()
          .eq('id', item.recordId);
        if (error) throw error;
      }
    } else if (item.entity === 'message') {
      if (item.action === 'upsert') {
        const message = stripMessageMeta(item.payload as LocalMessage);
        const { error } = await supabaseClient.from('messages').upsert(message);
        if (error) throw error;
        await localDb.messages.update(message.id, { sync_status: 'synced' });
      } else {
        const { error } = await supabaseClient
          .from('messages')
          .delete()
          .eq('id', item.recordId);
        if (error) throw error;
      }
    }

    if (item.seq !== undefined) {
      await localDb.outbox.delete(item.seq);
    }
  }
}

/**
 * Reconciles IndexedDB offline cache with Supabase remote state.
 */
export async function syncWithRemote(): Promise<void> {
  if (!supabaseClient) {
    await ensureLocalQuickInbox();
    throw new Error(
      'Konfigurasi VITE_SUPABASE_URL atau VITE_SUPABASE_ANON_KEY belum ditemukan di file .env.',
    );
  }

  if (!navigator.onLine) {
    await ensureLocalQuickInbox();
    return;
  }

  // Remove local cold-start placeholder Quick Inbox before flushing outbox so we don't push a duplicate
  const remoteContactsBeforeFlush = await fetchContacts(supabaseClient);
  const remoteQuickInbox = remoteContactsBeforeFlush.find(
    (c) => c.name === DEFAULT_CONTACT_NAME,
  );
  if (remoteQuickInbox) {
    const localDuplicate = await localDb.contacts
      .where('name')
      .equals(DEFAULT_CONTACT_NAME)
      .and((c) => c.id !== remoteQuickInbox.id && c.sync_status === 'pending_upsert')
      .first();

    if (localDuplicate) {
      const orphanMsgs = await localDb.messages
        .where('contact_id')
        .equals(localDuplicate.id)
        .toArray();
      if (orphanMsgs.length === 0) {
        await localDb.transaction(
          'rw',
          localDb.contacts,
          localDb.outbox,
          async () => {
            await localDb.contacts.put({
              ...remoteQuickInbox,
              sync_status: 'synced',
            });
            await localDb.contacts.delete(localDuplicate.id);
            await localDb.outbox
              .where('recordId')
              .equals(localDuplicate.id)
              .delete();
          },
        );
      }
    }
  }

  await flushOutbox();

  await ensureDefaultContact(supabaseClient);
  const [remoteContacts, remoteMessages] = await Promise.all([
    fetchContacts(supabaseClient),
    fetchMessages(supabaseClient),
  ]);

  const remoteContactIds = new Set(remoteContacts.map((c) => c.id));
  const remoteMessageIds = new Set(remoteMessages.map((m) => m.id));

  await localDb.transaction('rw', localDb.contacts, localDb.messages, async () => {
    const localContacts = await localDb.contacts.toArray();
    for (const lc of localContacts) {
      if (lc.sync_status === 'synced' && !remoteContactIds.has(lc.id)) {
        await localDb.contacts.delete(lc.id);
      }
    }

    for (const rc of remoteContacts) {
      const existing = await localDb.contacts.get(rc.id);
      if (!existing || existing.sync_status !== 'pending_upsert') {
        await localDb.contacts.put({ ...rc, sync_status: 'synced' });
      }
    }

    const localMessages = await localDb.messages.toArray();
    for (const lm of localMessages) {
      if (lm.sync_status === 'synced' && !remoteMessageIds.has(lm.id)) {
        await localDb.messages.delete(lm.id);
      }
    }

    for (const rm of remoteMessages) {
      const existing = await localDb.messages.get(rm.id);
      if (!existing || existing.sync_status !== 'pending_upsert') {
        await localDb.messages.put({ ...rm, sync_status: 'synced' });
      }
    }
  });
}

export function startRealtimeListeners(
  onStatusChange?: (state: ConnectionState, errMsg?: string) => void,
): () => void {
  if (!supabaseClient) {
    onStatusChange?.(
      'error',
      'Kredensial Supabase belum diatur pada file .env.',
    );
    return () => {};
  }

  return subscribeChatPadRealtime(
    supabaseClient,
    {
      onContactChange: ({ eventType, newRow, oldRow }) => {
        void (async () => {
          if (eventType === 'DELETE') {
            const targetId = oldRow?.id;
            if (!targetId) return;
            await localDb.transaction(
              'rw',
              localDb.contacts,
              localDb.messages,
              async () => {
                await localDb.contacts.delete(targetId);
                await localDb.messages
                  .where('contact_id')
                  .equals(targetId)
                  .delete();
              },
            );
            return;
          }
          if (newRow) {
            await localDb.contacts.put({ ...newRow, sync_status: 'synced' });
          }
        })();
      },
      onMessageChange: ({ eventType, newRow, oldRow }) => {
        void (async () => {
          if (eventType === 'DELETE') {
            const targetId = oldRow?.id;
            if (targetId) {
              await localDb.messages.delete(targetId);
            }
            return;
          }
          if (newRow) {
            if (newRow.deleted_at !== null) {
              await localDb.messages.delete(newRow.id);
              return;
            }
            await localDb.messages.put({ ...newRow, sync_status: 'synced' });
            const parent = await localDb.contacts.get(newRow.contact_id);
            if (
              parent &&
              newRow.created_at.localeCompare(parent.last_message_at) > 0
            ) {
              await localDb.contacts.update(parent.id, {
                last_message_at: newRow.created_at,
              });
            }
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
          onStatusChange?.(
            navigator.onLine ? 'connecting' : 'offline',
            err?.message,
          );
        }
      },
    },
    'chatpad-desktop-realtime',
  );
}

// ============================================================================
// Offline-First Mutations (Optimistic Dexie + Remote Push / Outbox Fallback)
// ============================================================================

async function pushContactOrQueue(rawContact: LocalContact): Promise<void> {
  const contact = stripContactMeta(rawContact);
  if (!supabaseClient || !navigator.onLine) {
    await enqueueOutboxMutation({
      entity: 'contact',
      action: 'upsert',
      recordId: contact.id,
      payload: contact,
    });
    return;
  }

  const { error } = await supabaseClient.from('contacts').upsert(contact);
  if (error) {
    await enqueueOutboxMutation({
      entity: 'contact',
      action: 'upsert',
      recordId: contact.id,
      payload: contact,
    });
    throw error;
  }
  await localDb.contacts.update(contact.id, { sync_status: 'synced' });
}

async function pushMessageOrQueue(rawMessage: LocalMessage): Promise<void> {
  const message = stripMessageMeta(rawMessage);
  if (!supabaseClient || !navigator.onLine) {
    await enqueueOutboxMutation({
      entity: 'message',
      action: 'upsert',
      recordId: message.id,
      payload: message,
    });
    return;
  }

  const { error } = await supabaseClient.from('messages').upsert(message);
  if (error) {
    await enqueueOutboxMutation({
      entity: 'message',
      action: 'upsert',
      recordId: message.id,
      payload: message,
    });
    throw error;
  }
  await localDb.messages.update(message.id, { sync_status: 'synced' });
}

export async function createContactAction(
  input: Pick<ContactInsert, 'name' | 'icon' | 'is_pinned' | 'is_locked'>,
): Promise<Contact> {
  const name = input.name.trim();
  if (!name) throw new Error('Nama kontak tidak boleh kosong.');

  const now = new Date().toISOString();
  const contact: Contact = {
    id: crypto.randomUUID(),
    name,
    icon: input.icon?.trim() || FALLBACK_CONTACT_ICON,
    is_pinned: Boolean(input.is_pinned),
    is_locked: Boolean(input.is_locked),
    last_message_at: now,
    created_at: now,
  };

  await localDb.contacts.put({ ...contact, sync_status: 'pending_upsert' });
  void pushContactOrQueue(contact).catch(() => {
    // Kept safely in Dexie outbox for automatic retry
  });
  return contact;
}

export async function updateContactAction(
  contactId: string,
  patch: ContactUpdate,
): Promise<Contact> {
  const current = await localDb.contacts.get(contactId);
  if (!current) throw new Error('Kontak tidak ditemukan.');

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

  await localDb.contacts.put({ ...updated, sync_status: 'pending_upsert' });
  void pushContactOrQueue(updated).catch(() => {});
  return updated;
}

export async function deleteContactAction(contactId: string): Promise<void> {
  await localDb.transaction(
    'rw',
    localDb.contacts,
    localDb.messages,
    localDb.outbox,
    async () => {
      const childIds = await localDb.messages
        .where('contact_id')
        .equals(contactId)
        .primaryKeys();
      await localDb.messages.where('contact_id').equals(contactId).delete();
      await localDb.contacts.delete(contactId);

      for (const msgId of childIds) {
        await localDb.outbox.where('recordId').equals(msgId).delete();
      }
    },
  );

  if (!supabaseClient || !navigator.onLine) {
    await enqueueOutboxMutation({
      entity: 'contact',
      action: 'delete',
      recordId: contactId,
      payload: { id: contactId },
    });
    return;
  }

  const { error } = await supabaseClient
    .from('contacts')
    .delete()
    .eq('id', contactId);
  if (error) {
    await enqueueOutboxMutation({
      entity: 'contact',
      action: 'delete',
      recordId: contactId,
      payload: { id: contactId },
    });
  }
}

export async function sendMessageAction(params: {
  contactId: string;
  rawInput: string;
  replyToId?: string | null;
}): Promise<Message> {
  const parsed = parseMessageInput(params.rawInput);
  if (!parsed.content) {
    throw new Error('Isi pesan tidak boleh kosong.');
  }

  const now = new Date().toISOString();
  const message: Message = {
    id: crypto.randomUUID(),
    contact_id: params.contactId,
    content: parsed.content,
    type: parsed.type,
    is_completed: false,
    is_priority: parsed.is_priority,
    is_pinned: false,
    is_edited: false,
    reply_to_id: params.replyToId ?? null,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  await localDb.transaction('rw', localDb.messages, localDb.contacts, async () => {
    await localDb.messages.put({ ...message, sync_status: 'pending_upsert' });
    await localDb.contacts.update(params.contactId, { last_message_at: now });
  });

  void pushMessageOrQueue(message).catch(() => {});
  return message;
}

export async function editMessageAction(
  current: Message,
  rawInput: string,
): Promise<Message> {
  const parsed = parseEditedMessage(rawInput, current);
  if (!parsed.content) {
    throw new Error('Isi pesan tidak boleh kosong.');
  }

  const updated: Message = {
    ...current,
    content: parsed.content,
    type: parsed.type,
    is_priority: parsed.is_priority,
    is_completed: parsed.is_completed,
    is_edited: true,
    updated_at: new Date().toISOString(),
  };

  await localDb.messages.put({ ...updated, sync_status: 'pending_upsert' });
  void pushMessageOrQueue(updated).catch(() => {});
  return updated;
}

export async function sendTodoListAction(params: {
  contactId: string;
  title: string;
  items: { text: string; completed?: boolean }[];
  isPriority: boolean;
  replyToId?: string | null;
}): Promise<Message> {
  const content = serializeTodoList(
    params.title,
    params.items.map((i) => ({
      text: i.text,
      completed: Boolean(i.completed),
    })),
  );
  if (!content) {
    throw new Error('Tambahkan minimal satu item tugas.');
  }

  const parsed = parseTodoList(content, false);
  const now = new Date().toISOString();
  const message: Message = {
    id: crypto.randomUUID(),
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

  await localDb.transaction('rw', localDb.messages, localDb.contacts, async () => {
    await localDb.messages.put({ ...message, sync_status: 'pending_upsert' });
    await localDb.contacts.update(params.contactId, { last_message_at: now });
  });

  void pushMessageOrQueue(message).catch(() => {});
  return message;
}

export async function editTodoListAction(
  current: Message,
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
    ...current,
    content,
    type: 'todo',
    is_priority: params.isPriority,
    is_completed: parsed.allCompleted,
    is_edited: true,
    updated_at: new Date().toISOString(),
  };

  await localDb.messages.put({ ...updated, sync_status: 'pending_upsert' });
  void pushMessageOrQueue(updated).catch(() => {});
  return updated;
}

export async function toggleTodoItemAction(
  current: Message,
  itemId: string,
): Promise<Message> {
  const toggled = toggleTodoListItem(
    current.content,
    current.is_completed,
    itemId,
  );
  const updated: Message = {
    ...current,
    content: toggled.content,
    is_completed: toggled.is_completed,
    updated_at: new Date().toISOString(),
  };

  await localDb.messages.put({ ...updated, sync_status: 'pending_upsert' });
  void pushMessageOrQueue(updated).catch(() => {});
  return updated;
}

export async function setAllTodoItemsAction(
  current: Message,
  completed: boolean,
): Promise<Message> {
  const next = setAllTodoListItems(
    current.content,
    current.is_completed,
    completed,
  );
  const updated: Message = {
    ...current,
    content: next.content,
    is_completed: next.is_completed,
    updated_at: new Date().toISOString(),
  };

  await localDb.messages.put({ ...updated, sync_status: 'pending_upsert' });
  void pushMessageOrQueue(updated).catch(() => {});
  return updated;
}

export async function toggleTodoCompletedAction(
  current: Message,
): Promise<Message> {
  const updated: Message = {
    ...current,
    is_completed: !current.is_completed,
    updated_at: new Date().toISOString(),
  };

  await localDb.messages.put({ ...updated, sync_status: 'pending_upsert' });
  void pushMessageOrQueue(updated).catch(() => {});
  return updated;
}

export async function softDeleteMessageAction(current: Message): Promise<void> {
  const now = new Date().toISOString();
  const softDeleted: Message = {
    ...current,
    is_pinned: false,
    deleted_at: now,
    updated_at: now,
  };

  await localDb.messages.delete(current.id);
  void pushMessageOrQueue(softDeleted).catch(() => {});
}

export async function togglePinMessageAction(
  current: Message,
): Promise<Message> {
  const nextPinned = !current.is_pinned;

  if (nextPinned) {
    const activePinnedCount = await localDb.messages
      .where('contact_id')
      .equals(current.contact_id)
      .filter((m) => m.is_pinned && m.deleted_at === null && m.id !== current.id)
      .count();

    if (activePinnedCount >= MAX_PINNED_MESSAGES) {
      throw new Error(
        `Maksimal ${MAX_PINNED_MESSAGES} pesan yang dapat di-pin pada satu kontak.`,
      );
    }
  }

  const updated: Message = {
    ...current,
    is_pinned: nextPinned,
    updated_at: new Date().toISOString(),
  };

  await localDb.messages.put({ ...updated, sync_status: 'pending_upsert' });
  void pushMessageOrQueue(updated).catch(() => {});
  return updated;
}

export async function forwardMessageAction(
  source: Message,
  targetContactId: string,
): Promise<Message> {
  const now = new Date().toISOString();
  const forwarded: Message = {
    id: crypto.randomUUID(),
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

  await localDb.transaction('rw', localDb.messages, localDb.contacts, async () => {
    await localDb.messages.put({ ...forwarded, sync_status: 'pending_upsert' });
    await localDb.contacts.update(targetContactId, { last_message_at: now });
  });

  const targetContact = await localDb.contacts.get(targetContactId);
  if (targetContact) {
    const cleanTarget: Contact = {
      id: targetContact.id,
      name: targetContact.name,
      icon: targetContact.icon,
      is_pinned: targetContact.is_pinned,
      is_locked: targetContact.is_locked,
      last_message_at: now,
      created_at: targetContact.created_at,
    };
    void pushContactOrQueue(cleanTarget).catch(() => {});
  }

  void pushMessageOrQueue(forwarded).catch(() => {});
  return forwarded;
}
