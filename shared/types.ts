import type {
  Database,
  Json,
  Tables,
  TablesInsert,
  TablesUpdate,
} from './database.types.ts';

export type { Database, Json, Tables, TablesInsert, TablesUpdate };

export const MESSAGE_TYPES = ['note', 'todo', 'idea', 'code', 'link'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export type MessageFilter =
  | 'all'
  | 'todo_active'
  | 'todo_completed'
  | 'idea'
  | 'code'
  | 'link';

export type QuickCommand = '/todo' | '/todo [!]' | '/ide' | '/code';

export interface QuickCommandOption {
  command: QuickCommand;
  label: string;
  description: string;
}

export const QUICK_COMMANDS: readonly QuickCommandOption[] = [
  { command: '/todo', label: '/todo', description: 'Checklist tugas' },
  { command: '/todo [!]', label: '/todo [!]', description: 'Tugas prioritas' },
  { command: '/ide', label: '/ide', description: 'Catatan ide' },
  { command: '/code', label: '/code', description: 'Snippet kode' },
] as const;

export const DEFAULT_CONTACT_NAME = 'Quick Inbox';
export const DEFAULT_CONTACT_ICON = '📌';
export const FALLBACK_CONTACT_ICON = '📝';
export const MAX_PINNED_MESSAGES = 3;

export type Contact = Tables<'contacts'>;
export type ContactInsert = TablesInsert<'contacts'>;
export type ContactUpdate = TablesUpdate<'contacts'>;

export type Message = Omit<Tables<'messages'>, 'type'> & {
  type: MessageType;
};

export type MessageInsert = Omit<TablesInsert<'messages'>, 'type'> & {
  type?: MessageType;
};

export type MessageUpdate = Omit<TablesUpdate<'messages'>, 'type'> & {
  type?: MessageType;
};

export interface TodoItem {
  id: string;
  text: string;
  completed: boolean;
}

export interface ParsedTodoList {
  title: string;
  items: TodoItem[];
  completedCount: number;
  totalCount: number;
  allCompleted: boolean;
}

export interface ParsedMessageInput {
  content: string;
  type: MessageType;
  is_priority: boolean;
  urls: string[];
}

export interface ParsedEditedMessage extends ParsedMessageInput {
  is_completed: boolean;
  is_edited: true;
}

export interface ContactSummary extends Contact {
  lastMessage: Message | null;
  lastMessagePreview: string;
  activeTodoCount: number;
}

export type SyncStatus = 'synced' | 'pending_upsert' | 'pending_delete';

export interface LocalContact extends Contact {
  sync_status?: SyncStatus;
}

export interface LocalMessage extends Message {
  sync_status?: SyncStatus;
}

export type RealtimeEventType = 'INSERT' | 'UPDATE' | 'DELETE';

export interface RealtimeRowChange<T> {
  eventType: RealtimeEventType;
  newRow: T | null;
  oldRow: Partial<T> | null;
}
