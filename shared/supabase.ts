import {
  createClient,
  type RealtimeChannel,
  type SupabaseClient,
  type SupabaseClientOptions,
} from '@supabase/supabase-js';
import type { Database } from './database.types.ts';
import {
  normalizeMessageRow,
  parseEditedMessage,
  parseMessageInput,
} from './parser.ts';
import {
  DEFAULT_CONTACT_ICON,
  DEFAULT_CONTACT_NAME,
  MAX_PINNED_MESSAGES,
  type Contact,
  type ContactInsert,
  type ContactUpdate,
  type Message,
  type MessageUpdate,
  type RealtimeEventType,
  type RealtimeRowChange,
} from './types.ts';

export type ChatPadSupabaseClient = SupabaseClient<Database>;

export interface ChatPadSupabaseConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  options?: SupabaseClientOptions<'public'>;
}

let sharedClient: ChatPadSupabaseClient | null = null;

/**
 * Creates a typed Supabase client compatible with both Electron (Vite) and Expo (React Native).
 */
export function createChatPadClient(
  config: ChatPadSupabaseConfig,
): ChatPadSupabaseClient {
  const url = config.supabaseUrl.trim();
  const key = config.supabaseAnonKey.trim();

  if (!url || !key) {
    throw new Error(
      'Missing Supabase credentials: provide supabaseUrl and supabaseAnonKey.',
    );
  }

  return createClient<Database>(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      ...config.options?.auth,
    },
    realtime: {
      params: {
        eventsPerSecond: 20,
      },
      ...config.options?.realtime,
    },
    ...config.options,
  });
}

export function initSupabase(
  config: ChatPadSupabaseConfig,
): ChatPadSupabaseClient {
  sharedClient = createChatPadClient(config);
  return sharedClient;
}

export function getSupabase(): ChatPadSupabaseClient {
  if (!sharedClient) {
    throw new Error(
      'Supabase client has not been initialized. Call initSupabase() first.',
    );
  }
  return sharedClient;
}

// ============================================================================
// Contacts Repository Helpers
// ============================================================================

export async function fetchContacts(
  client: ChatPadSupabaseClient,
): Promise<Contact[]> {
  const { data, error } = await client
    .from('contacts')
    .select('*')
    .order('is_pinned', { ascending: false })
    .order('last_message_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

export async function ensureDefaultContact(
  client: ChatPadSupabaseClient,
): Promise<Contact> {
  const { data: existing, error: selectError } = await client
    .from('contacts')
    .select('*')
    .eq('name', DEFAULT_CONTACT_NAME)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (selectError) throw selectError;
  if (existing) return existing;

  const { data: created, error: insertError } = await client
    .from('contacts')
    .insert({
      name: DEFAULT_CONTACT_NAME,
      icon: DEFAULT_CONTACT_ICON,
      is_pinned: true,
      is_locked: false,
    })
    .select('*')
    .single();

  if (insertError) throw insertError;
  return created;
}

export async function createContact(
  client: ChatPadSupabaseClient,
  input: ContactInsert,
): Promise<Contact> {
  const name = input.name.trim();
  if (!name) throw new Error('Nama kontak tidak boleh kosong.');

  const { data, error } = await client
    .from('contacts')
    .insert({
      ...input,
      name,
      icon: input.icon?.trim() || undefined,
    })
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function updateContact(
  client: ChatPadSupabaseClient,
  contactId: string,
  patch: ContactUpdate,
): Promise<Contact> {
  const updatePayload: ContactUpdate = { ...patch };
  if (typeof updatePayload.name === 'string') {
    updatePayload.name = updatePayload.name.trim();
    if (!updatePayload.name) throw new Error('Nama kontak tidak boleh kosong.');
  }

  const { data, error } = await client
    .from('contacts')
    .update(updatePayload)
    .eq('id', contactId)
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function deleteContact(
  client: ChatPadSupabaseClient,
  contactId: string,
): Promise<void> {
  const { error } = await client.from('contacts').delete().eq('id', contactId);
  if (error) throw error;
}

// ============================================================================
// Messages Repository Helpers
// ============================================================================

export async function fetchMessages(
  client: ChatPadSupabaseClient,
  contactId?: string,
): Promise<Message[]> {
  let query = client
    .from('messages')
    .select('*')
    .is('deleted_at', null)
    .order('created_at', { ascending: true });

  if (contactId) {
    query = query.eq('contact_id', contactId);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []).map(normalizeMessageRow);
}

export interface SendMessageOptions {
  id?: string;
  contactId: string;
  rawInput: string;
  replyToId?: string | null;
  createdAt?: string;
}

export async function sendMessage(
  client: ChatPadSupabaseClient,
  options: SendMessageOptions,
): Promise<Message> {
  const parsed = parseMessageInput(options.rawInput);
  if (!parsed.content) {
    throw new Error('Isi pesan tidak boleh kosong.');
  }

  const { data, error } = await client
    .from('messages')
    .insert({
      id: options.id,
      contact_id: options.contactId,
      content: parsed.content,
      type: parsed.type,
      is_priority: parsed.is_priority,
      is_completed: false,
      is_pinned: false,
      is_edited: false,
      reply_to_id: options.replyToId ?? null,
      created_at: options.createdAt,
    })
    .select('*')
    .single();

  if (error) throw error;
  return normalizeMessageRow(data);
}

export async function editMessage(
  client: ChatPadSupabaseClient,
  message: Pick<Message, 'id' | 'type' | 'is_completed'>,
  rawInput: string,
): Promise<Message> {
  const parsed = parseEditedMessage(rawInput, message);
  if (!parsed.content) {
    throw new Error('Isi pesan tidak boleh kosong.');
  }

  const { data, error } = await client
    .from('messages')
    .update({
      content: parsed.content,
      type: parsed.type,
      is_priority: parsed.is_priority,
      is_completed: parsed.is_completed,
      is_edited: true,
    })
    .eq('id', message.id)
    .select('*')
    .single();

  if (error) throw error;
  return normalizeMessageRow(data);
}

export async function updateMessageFields(
  client: ChatPadSupabaseClient,
  messageId: string,
  patch: MessageUpdate,
): Promise<Message> {
  const { data, error } = await client
    .from('messages')
    .update(patch)
    .eq('id', messageId)
    .select('*')
    .single();

  if (error) throw error;
  return normalizeMessageRow(data);
}

export async function toggleTodoCompleted(
  client: ChatPadSupabaseClient,
  messageId: string,
  isCompleted: boolean,
): Promise<Message> {
  return updateMessageFields(client, messageId, { is_completed: isCompleted });
}

export async function softDeleteMessage(
  client: ChatPadSupabaseClient,
  messageId: string,
): Promise<Message> {
  return updateMessageFields(client, messageId, {
    deleted_at: new Date().toISOString(),
    is_pinned: false,
  });
}

/**
 * Pins or unpins a message while enforcing MAX_PINNED_MESSAGES (3) per contact.
 */
export async function setMessagePinned(
  client: ChatPadSupabaseClient,
  message: Pick<Message, 'id' | 'contact_id'>,
  shouldPin: boolean,
): Promise<Message> {
  if (shouldPin) {
    const { count, error: countError } = await client
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('contact_id', message.contact_id)
      .eq('is_pinned', true)
      .is('deleted_at', null)
      .neq('id', message.id);

    if (countError) throw countError;
    if ((count ?? 0) >= MAX_PINNED_MESSAGES) {
      throw new Error(
        `Maksimal ${MAX_PINNED_MESSAGES} pesan yang dapat di-pin pada satu kontak.`,
      );
    }
  }

  return updateMessageFields(client, message.id, { is_pinned: shouldPin });
}

export async function forwardMessage(
  client: ChatPadSupabaseClient,
  source: Pick<
    Message,
    'content' | 'type' | 'is_completed' | 'is_priority'
  >,
  targetContactId: string,
): Promise<Message> {
  const { data, error } = await client
    .from('messages')
    .insert({
      contact_id: targetContactId,
      content: source.content,
      type: source.type,
      is_completed: source.type === 'todo' ? source.is_completed : false,
      is_priority: source.is_priority,
      is_pinned: false,
      is_edited: false,
      reply_to_id: null,
    })
    .select('*')
    .single();

  if (error) throw error;
  return normalizeMessageRow(data);
}

// ============================================================================
// Realtime Subscription Helper
// ============================================================================

export interface ChatPadRealtimeHandlers {
  onContactChange?: (change: RealtimeRowChange<Contact>) => void;
  onMessageChange?: (change: RealtimeRowChange<Message>) => void;
  onStatusChange?: (status: string, err?: Error) => void;
}

export function subscribeChatPadRealtime(
  client: ChatPadSupabaseClient,
  handlers: ChatPadRealtimeHandlers,
  channelName = 'chatpad-sync',
): () => void {
  const channel: RealtimeChannel = client
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'contacts' },
      (payload) => {
        handlers.onContactChange?.({
          eventType: payload.eventType as RealtimeEventType,
          newRow:
            payload.new && Object.keys(payload.new).length > 0
              ? (payload.new as Contact)
              : null,
          oldRow:
            payload.old && Object.keys(payload.old).length > 0
              ? (payload.old as Partial<Contact>)
              : null,
        });
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'messages' },
      (payload) => {
        const rawNew =
          payload.new && Object.keys(payload.new).length > 0
            ? (payload.new as Omit<Message, 'type'> & { type: string })
            : null;
        const rawOld =
          payload.old && Object.keys(payload.old).length > 0
            ? (payload.old as Partial<Message>)
            : null;

        handlers.onMessageChange?.({
          eventType: payload.eventType as RealtimeEventType,
          newRow: rawNew ? normalizeMessageRow(rawNew) : null,
          oldRow: rawOld,
        });
      },
    )
    .subscribe((status, err) => {
      handlers.onStatusChange?.(status, err);
    });

  return () => {
    void client.removeChannel(channel);
  };
}
