import {
  MESSAGE_TYPES,
  type Contact,
  type ContactSummary,
  type Message,
  type MessageFilter,
  type MessageType,
  type ParsedEditedMessage,
  type ParsedMessageInput,
  type ParsedTodoList,
  type QuickCommand,
  type TodoItem,
} from './types.ts';

export const DEFAULT_TODO_TITLE = 'Daftar Tugas';
const TODO_CHECKBOX_LINE_REGEX = /^-\s*\[([ xX])\]\s+(.+)$/;
const TODO_BULLET_LINE_REGEX = /^(?:[-*•]|\d+[.)])\s+(.+)$/;

const URL_REGEX = /\bhttps?:\/\/[^\s<>"'`]+/gi;
const TRAILING_PUNCTUATION_REGEX = /[.,;:!?]+$/;

const COMMAND_PREFIX_STRIP_REGEX =
  /^(?:\/todo\s*\[!\](?:\s+|\n|$)|\/todo(?:\s+|\n|$)|\/ide(?:\s+|\n|$)|\/code(?:[ \t]+|\n|$))/i;

export function isMessageType(value: string): value is MessageType {
  return (MESSAGE_TYPES as readonly string[]).includes(value);
}

export function normalizeMessageRow(
  row: Omit<Message, 'type'> & { type: string },
): Message {
  return {
    ...row,
    type: isMessageType(row.type) ? row.type : 'note',
  };
}

/**
 * Extracts valid HTTP/HTTPS URLs from text while trimming sentence-ending punctuation.
 */
export function extractUrls(text: string): string[] {
  const matches = text.match(URL_REGEX);
  if (!matches) return [];

  const cleaned = matches
    .map((raw) => {
      let url = raw.replace(TRAILING_PUNCTUATION_REGEX, '');
      // Trim unbalanced closing parenthesis/bracket at the end of markdown or prose links
      while (
        url.endsWith(')') &&
        (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)
      ) {
        url = url.slice(0, -1);
      }
      while (
        url.endsWith(']') &&
        (url.match(/\[/g)?.length ?? 0) < (url.match(/\]/g)?.length ?? 0)
      ) {
        url = url.slice(0, -1);
      }
      return url;
    })
    .filter((url) => url.length > 'https://'.length);

  return Array.from(new Set(cleaned));
}

/**
 * Serializes a multi-item To-Do list (WhatsApp Poll-style checklist) into clean Markdown.
 */
export function serializeTodoList(
  title: string,
  items: readonly Pick<TodoItem, 'text' | 'completed'>[],
): string {
  const cleanTitle = title.replace(/\s+/g, ' ').trim() || DEFAULT_TODO_TITLE;
  const cleanItems = items
    .map((item) => ({
      text: item.text.replace(/\s+/g, ' ').trim(),
      completed: Boolean(item.completed),
    }))
    .filter((item) => item.text.length > 0);

  if (cleanItems.length === 0) return '';

  const lines = cleanItems.map(
    (item) => `- [${item.completed ? 'x' : ' '}] ${item.text}`,
  );
  return `${cleanTitle}\n${lines.join('\n')}`;
}

/**
 * Parses a stored todo message content (either structured multi-item Markdown or single-line text)
 * into a structured Poll-style checklist model.
 */
export function parseTodoList(
  content: string,
  fallbackCompleted = false,
): ParsedTodoList {
  const lines = content
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      title: DEFAULT_TODO_TITLE,
      items: [],
      completedCount: 0,
      totalCount: 0,
      allCompleted: false,
    };
  }

  const hasStructuredCheckboxes = lines.some((line) =>
    TODO_CHECKBOX_LINE_REGEX.test(line),
  );

  if (hasStructuredCheckboxes) {
    let title = DEFAULT_TODO_TITLE;
    const items: TodoItem[] = [];

    lines.forEach((line, idx) => {
      const match = line.match(TODO_CHECKBOX_LINE_REGEX);
      if (match) {
        items.push({
          id: String(items.length),
          text: match[2].trim(),
          completed: match[1].toLowerCase() === 'x',
        });
      } else if (idx === 0) {
        title = line;
      }
    });

    const completedCount = items.filter((i) => i.completed).length;
    const totalCount = items.length;
    return {
      title,
      items,
      completedCount,
      totalCount,
      allCompleted: totalCount > 0 && completedCount === totalCount,
    };
  }

  // Multiline plain todo without explicit [ ]: first line is title, remaining lines are items
  if (lines.length > 1) {
    const title = lines[0];
    const items: TodoItem[] = lines.slice(1).map((rawLine, idx) => {
      const bulletMatch = rawLine.match(TODO_BULLET_LINE_REGEX);
      return {
        id: String(idx),
        text: (bulletMatch ? bulletMatch[1] : rawLine).trim(),
        completed: fallbackCompleted,
      };
    });
    const completedCount = items.filter((i) => i.completed).length;
    return {
      title,
      items,
      completedCount,
      totalCount: items.length,
      allCompleted: items.length > 0 && completedCount === items.length,
    };
  }

  // Single-line todo
  return {
    title: DEFAULT_TODO_TITLE,
    items: [
      {
        id: '0',
        text: lines[0],
        completed: fallbackCompleted,
      },
    ],
    completedCount: fallbackCompleted ? 1 : 0,
    totalCount: 1,
    allCompleted: fallbackCompleted,
  };
}

export function toggleTodoListItem(
  content: string,
  fallbackCompleted: boolean,
  itemId: string,
): { content: string; is_completed: boolean } {
  const parsed = parseTodoList(content, fallbackCompleted);
  const nextItems = parsed.items.map((item) =>
    item.id === itemId ? { ...item, completed: !item.completed } : item,
  );
  const allCompleted =
    nextItems.length > 0 && nextItems.every((item) => item.completed);

  if (parsed.items.length === 1 && !content.includes('- [')) {
    return {
      content: nextItems[0].text,
      is_completed: allCompleted,
    };
  }

  return {
    content: serializeTodoList(parsed.title, nextItems),
    is_completed: allCompleted,
  };
}

export function setAllTodoListItems(
  content: string,
  fallbackCompleted: boolean,
  completed: boolean,
): { content: string; is_completed: boolean } {
  const parsed = parseTodoList(content, fallbackCompleted);
  const nextItems = parsed.items.map((item) => ({ ...item, completed }));

  if (parsed.items.length === 1 && !content.includes('- [')) {
    return {
      content: nextItems[0].text,
      is_completed: completed,
    };
  }

  return {
    content: serializeTodoList(parsed.title, nextItems),
    is_completed: completed,
  };
}

export function countRemainingTodoItems(
  message: Pick<Message, 'content' | 'type' | 'is_completed'>,
): number {
  if (message.type !== 'todo' || message.is_completed) return 0;
  const parsed = parseTodoList(message.content, message.is_completed);
  return Math.max(0, parsed.totalCount - parsed.completedCount);
}

function normalizeTodoCommandBody(rawBody: string): string {
  const lines = rawBody
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length <= 1) return lines[0] ?? '';

  // Already serialized with - [ ] or - [x]
  if (lines.some((l) => TODO_CHECKBOX_LINE_REGEX.test(l))) {
    const parsed = parseTodoList(lines.join('\n'), false);
    return serializeTodoList(parsed.title, parsed.items);
  }

  // Convert multiline "/todo Judul\nItem 1\nItem 2" into structured checklist
  const title = lines[0];
  const items = lines.slice(1).map((line) => {
    const bulletMatch = line.match(TODO_BULLET_LINE_REGEX);
    return {
      text: (bulletMatch ? bulletMatch[1] : line).trim(),
      completed: false,
    };
  });
  return serializeTodoList(title, items);
}

/**
 * Smart Parser for ChatPad stream input:
 * - `/todo [!] [teks]` -> todo (is_priority = true)
 * - `/todo [teks]`     -> todo (is_priority = false)
 * - `/ide [teks]`      -> idea
 * - `/code [teks]`     -> code (preserves multiline indentation)
 * - contains URL       -> link
 * - plain text         -> note
 */
export function parseMessageInput(rawInput: string): ParsedMessageInput {
  const normalized = rawInput.replace(/\r\n/g, '\n');
  const trimmedStart = normalized.replace(/^\s+/, '');
  const trimmed = trimmedStart.replace(/\s+$/, '');

  if (!trimmed) {
    return { content: '', type: 'note', is_priority: false, urls: [] };
  }

  // 1. Urgent To-Do: /todo [!] [teks]
  const priorityTodoMatch = trimmedStart.match(/^\/todo\s*\[!\](?:\s+|\n)([\s\S]+)$/i);
  if (priorityTodoMatch) {
    const content = normalizeTodoCommandBody(priorityTodoMatch[1]);
    if (content) {
      return {
        content,
        type: 'todo',
        is_priority: true,
        urls: extractUrls(content),
      };
    }
  }

  // 2. Normal To-Do: /todo [teks]
  const todoMatch = trimmedStart.match(/^\/todo(?:\s+|\n)([\s\S]+)$/i);
  if (todoMatch) {
    const content = normalizeTodoCommandBody(todoMatch[1]);
    if (content) {
      return {
        content,
        type: 'todo',
        is_priority: false,
        urls: extractUrls(content),
      };
    }
  }

  // 3. Idea: /ide [teks]
  const ideaMatch = trimmedStart.match(/^\/ide(?:\s+|\n)([\s\S]+)$/i);
  if (ideaMatch) {
    const content = ideaMatch[1].trim();
    if (content) {
      return {
        content,
        type: 'idea',
        is_priority: false,
        urls: extractUrls(content),
      };
    }
  }

  // 4. Code block: /code [teks] (strip only separator after /code, keep code indentation)
  const codeMatch = trimmedStart.match(/^\/code(?:[ \t]+|\n)([\s\S]+)$/i);
  if (codeMatch) {
    const content = codeMatch[1].replace(/\s+$/, '');
    if (content.trim().length > 0) {
      return {
        content,
        type: 'code',
        is_priority: false,
        urls: [],
      };
    }
  }

  // 5. Link detection
  const urls = extractUrls(trimmed);
  if (urls.length > 0) {
    return {
      content: trimmed,
      type: 'link',
      is_priority: false,
      urls,
    };
  }

  // 6. Default plain note
  return {
    content: trimmed,
    type: 'note',
    is_priority: false,
    urls: [],
  };
}

/**
 * Reconstructs raw command string when entering message edit mode
 * so changing or removing the prefix re-parses the message type accurately.
 */
export function formatMessageForEdit(
  message: Pick<Message, 'content' | 'type' | 'is_priority'>,
): string {
  switch (message.type) {
    case 'todo':
      return message.is_priority
        ? `/todo [!] ${message.content}`
        : `/todo ${message.content}`;
    case 'idea':
      return `/ide ${message.content}`;
    case 'code':
      return message.content.includes('\n')
        ? `/code\n${message.content}`
        : `/code ${message.content}`;
    case 'link':
    case 'note':
    default:
      return message.content;
  }
}

/**
 * Re-parses edited message input and preserves completion state only if still a todo.
 */
export function parseEditedMessage(
  rawInput: string,
  previous: Pick<Message, 'type' | 'is_completed'>,
): ParsedEditedMessage {
  const parsed = parseMessageInput(rawInput);
  let nextCompleted = false;
  if (parsed.type === 'todo') {
    nextCompleted = parsed.content.includes('- [')
      ? parseTodoList(parsed.content, previous.is_completed).allCompleted
      : previous.is_completed;
  }
  return {
    ...parsed,
    is_completed: nextCompleted,
    is_edited: true,
  };
}

/**
 * Inserts, swaps, or toggles off a slash command prefix in the input bar.
 */
export function applyQuickCommand(
  currentInput: string,
  command: QuickCommand,
): string {
  const trimmedStart = currentInput.replace(/^\s+/, '');
  const lower = trimmedStart.toLowerCase();

  const isSameCommand =
    (command === '/todo [!]' && /^\/todo\s*\[!\](?:\s+|\n|$)/i.test(trimmedStart)) ||
    (command === '/todo' &&
      /^\/todo(?:\s+|\n|$)/i.test(trimmedStart) &&
      !/^\/todo\s*\[!\]/i.test(trimmedStart)) ||
    (command === '/ide' && /^\/ide(?:\s+|\n|$)/i.test(trimmedStart)) ||
    (command === '/code' && /^\/code(?:\s+|\n|$)/i.test(trimmedStart));

  const body = trimmedStart.replace(COMMAND_PREFIX_STRIP_REGEX, '');

  if (isSameCommand) {
    return body;
  }

  if (!body && !lower) {
    return `${command} `;
  }

  const separator = command === '/code' && body.includes('\n') ? '\n' : ' ';
  return body ? `${command}${separator}${body}` : `${command} `;
}

/**
 * Short single-line preview for contact list rows and reply headers.
 */
export function formatMessagePreview(
  message: Pick<
    Message,
    'content' | 'type' | 'is_completed' | 'is_priority' | 'deleted_at'
  > | null,
  maxLength = 64,
): string {
  if (!message || message.deleted_at) return 'Belum ada catatan';

  const singleLine = message.content.replace(/\s+/g, ' ').trim();
  let prefixed = singleLine;

  switch (message.type) {
    case 'todo': {
      const parsed = parseTodoList(message.content, message.is_completed);
      const box = parsed.allCompleted ? '☑' : '☐';
      const bang = message.is_priority && !parsed.allCompleted ? '[!] ' : '';
      if (parsed.totalCount > 1) {
        prefixed = `${box} ${bang}${parsed.title} (${parsed.completedCount}/${parsed.totalCount})`;
      } else if (
        parsed.totalCount === 1 &&
        parsed.title !== DEFAULT_TODO_TITLE
      ) {
        prefixed = `${box} ${bang}${parsed.title}: ${parsed.items[0].text}`;
      } else {
        prefixed = `${box} ${bang}${parsed.items[0]?.text ?? singleLine}`;
      }
      break;
    }
    case 'idea':
      prefixed = `💡 ${singleLine}`;
      break;
    case 'code':
      prefixed = `</> ${singleLine}`;
      break;
    case 'link':
      prefixed = `🔗 ${singleLine}`;
      break;
    default:
      prefixed = singleLine;
  }

  return prefixed.length > maxLength
    ? `${prefixed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
    : prefixed;
}

/**
 * Filters active (non-deleted) messages by category and optional keyword search.
 */
export function filterMessages(
  messages: readonly Message[],
  filter: MessageFilter = 'all',
  searchQuery = '',
): Message[] {
  const needle = searchQuery.trim().toLowerCase();

  return messages.filter((msg) => {
    if (msg.deleted_at !== null) return false;

    switch (filter) {
      case 'todo_active':
        if (msg.type !== 'todo' || msg.is_completed) return false;
        break;
      case 'todo_completed':
        if (msg.type !== 'todo' || !msg.is_completed) return false;
        break;
      case 'idea':
        if (msg.type !== 'idea') return false;
        break;
      case 'code':
        if (msg.type !== 'code') return false;
        break;
      case 'link':
        if (msg.type !== 'link') return false;
        break;
      case 'all':
      default:
        break;
    }

    if (needle && !msg.content.toLowerCase().includes(needle)) {
      return false;
    }

    return true;
  });
}

/**
 * Builds sorted ContactSummary items (pinned first, then latest activity)
 * with last message preview and active /todo badge counts.
 */
export function buildContactSummaries(
  contacts: readonly Contact[],
  messages: readonly Message[],
): ContactSummary[] {
  const byContact = new Map<
    string,
    { lastMessage: Message | null; activeTodoCount: number }
  >();

  for (const msg of messages) {
    if (msg.deleted_at !== null) continue;

    let entry = byContact.get(msg.contact_id);
    if (!entry) {
      entry = { lastMessage: null, activeTodoCount: 0 };
      byContact.set(msg.contact_id, entry);
    }

    if (msg.type === 'todo' && !msg.is_completed) {
      entry.activeTodoCount += countRemainingTodoItems(msg);
    }

    if (
      !entry.lastMessage ||
      msg.created_at.localeCompare(entry.lastMessage.created_at) >= 0
    ) {
      entry.lastMessage = msg;
    }
  }

  return [...contacts]
    .map((contact) => {
      const stats = byContact.get(contact.id);
      const lastMessage = stats?.lastMessage ?? null;
      return {
        ...contact,
        lastMessage,
        lastMessagePreview: contact.is_locked
          ? '🔒 Kontak terkunci'
          : formatMessagePreview(lastMessage),
        activeTodoCount: stats?.activeTodoCount ?? 0,
      };
    })
    .sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
      return b.last_message_at.localeCompare(a.last_message_at);
    });
}
