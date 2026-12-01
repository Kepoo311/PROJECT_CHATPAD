import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyQuickCommand,
  buildContactSummaries,
  extractUrls,
  filterMessages,
  formatMessageForEdit,
  parseEditedMessage,
  parseMessageInput,
  parseTodoList,
  serializeTodoList,
  setAllTodoListItems,
  toggleTodoListItem,
} from './parser.ts';
import type { Contact, Message } from './types.ts';

test('parseMessageInput classifies plain notes and links', () => {
  const note = parseMessageInput('Beli galon sore ini');
  assert.equal(note.type, 'note');
  assert.equal(note.content, 'Beli galon sore ini');
  assert.equal(note.is_priority, false);
  assert.deepEqual(note.urls, []);

  const link = parseMessageInput('Baca dokumentasi https://supabase.com/docs.');
  assert.equal(link.type, 'link');
  assert.deepEqual(link.urls, ['https://supabase.com/docs']);
});

test('parseMessageInput classifies /todo and /todo [!]', () => {
  const normal = parseMessageInput('/todo Kirim invoice bulanan');
  assert.equal(normal.type, 'todo');
  assert.equal(normal.content, 'Kirim invoice bulanan');
  assert.equal(normal.is_priority, false);

  const urgent = parseMessageInput('/todo [!] Renew SSL domain utama');
  assert.equal(urgent.type, 'todo');
  assert.equal(urgent.content, 'Renew SSL domain utama');
  assert.equal(urgent.is_priority, true);
});

test('parseMessageInput classifies /ide and preserves multiline /code indentation', () => {
  const idea = parseMessageInput('/ide Bikin shortcut global Ctrl+Shift+N');
  assert.equal(idea.type, 'idea');
  assert.equal(idea.content, 'Bikin shortcut global Ctrl+Shift+N');

  const code = parseMessageInput('/code\n  const sum = (a, b) => a + b;\n  return sum(1, 2);');
  assert.equal(code.type, 'code');
  assert.equal(code.content, '  const sum = (a, b) => a + b;\n  return sum(1, 2);');
});

test('formatMessageForEdit and parseEditedMessage handle prefix changes cleanly', () => {
  const raw = formatMessageForEdit({
    content: 'Deploy aplikasi desktop',
    type: 'todo',
    is_priority: true,
  });
  assert.equal(raw, '/todo [!] Deploy aplikasi desktop');

  // Changing prefix from /todo [!] to /ide resets is_completed and is_priority
  const editedToIdea = parseEditedMessage('/ide Deploy otomatis via GitHub Actions', {
    type: 'todo',
    is_completed: true,
  });
  assert.equal(editedToIdea.type, 'idea');
  assert.equal(editedToIdea.is_priority, false);
  assert.equal(editedToIdea.is_completed, false);
  assert.equal(editedToIdea.is_edited, true);

  // Keeping /todo preserves completion state
  const editedStayTodo = parseEditedMessage('/todo Deploy aplikasi desktop v1.1', {
    type: 'todo',
    is_completed: true,
  });
  assert.equal(editedStayTodo.type, 'todo');
  assert.equal(editedStayTodo.is_completed, true);
});

test('applyQuickCommand swaps and toggles prefixes without duplication', () => {
  assert.equal(applyQuickCommand('', '/todo'), '/todo ');
  assert.equal(applyQuickCommand('Beli kopi', '/todo'), '/todo Beli kopi');
  assert.equal(applyQuickCommand('/todo Beli kopi', '/ide'), '/ide Beli kopi');
  assert.equal(applyQuickCommand('/ide Beli kopi', '/ide'), 'Beli kopi');
  assert.equal(applyQuickCommand('/todo Beli kopi', '/todo [!]'), '/todo [!] Beli kopi');
});

test('extractUrls handles balanced parentheses and trailing punctuation', () => {
  const urls = extractUrls(
    'Lihat (https://en.wikipedia.org/wiki/TypeScript_(programming_language)) dan https://expo.dev!',
  );
  assert.deepEqual(urls, [
    'https://en.wikipedia.org/wiki/TypeScript_(programming_language)',
    'https://expo.dev',
  ]);
});

test('filterMessages and buildContactSummaries compute todo counts and sort pinned rooms', () => {
  const contacts: Contact[] = [
    {
      id: 'c1',
      name: 'Work',
      icon: '💼',
      is_pinned: false,
      is_locked: false,
      last_message_at: '2026-11-30T15:00:00Z',
      created_at: '2026-11-30T10:00:00Z',
    },
    {
      id: 'c2',
      name: 'Quick Inbox',
      icon: '📌',
      is_pinned: true,
      is_locked: false,
      last_message_at: '2026-11-30T12:00:00Z',
      created_at: '2026-11-30T10:00:00Z',
    },
  ];

  const messages: Message[] = [
    {
      id: 'm1',
      contact_id: 'c1',
      content: 'Task aktif',
      type: 'todo',
      is_completed: false,
      is_priority: true,
      is_pinned: false,
      is_edited: false,
      reply_to_id: null,
      created_at: '2026-11-30T14:00:00Z',
      updated_at: '2026-11-30T14:00:00Z',
      deleted_at: null,
    },
    {
      id: 'm2',
      contact_id: 'c1',
      content: 'Task selesai',
      type: 'todo',
      is_completed: true,
      is_priority: false,
      is_pinned: false,
      is_edited: false,
      reply_to_id: null,
      created_at: '2026-11-30T15:00:00Z',
      updated_at: '2026-11-30T15:00:00Z',
      deleted_at: null,
    },
  ];

  assert.equal(filterMessages(messages, 'todo_active').length, 1);
  assert.equal(filterMessages(messages, 'todo_completed').length, 1);

  const summaries = buildContactSummaries(contacts, messages);
  assert.equal(summaries[0].id, 'c2'); // pinned first
  assert.equal(summaries[1].activeTodoCount, 1);
});

test('multi-item Poll-style To-Do serialization, toggling, and badge counts work accurately', () => {
  const content = serializeTodoList('Belanja Mingguan', [
    { text: 'Beli kopi', completed: false },
    { text: 'Bayar listrik', completed: true },
    { text: 'Isi air galon', completed: false },
  ]);

  const parsed = parseTodoList(content, false);
  assert.equal(parsed.title, 'Belanja Mingguan');
  assert.equal(parsed.totalCount, 3);
  assert.equal(parsed.completedCount, 1);
  assert.equal(parsed.allCompleted, false);

  const afterOneToggle = toggleTodoListItem(content, false, '0');
  assert.equal(afterOneToggle.is_completed, false);
  assert.equal(parseTodoList(afterOneToggle.content, false).completedCount, 2);

  const afterAllToggle = toggleTodoListItem(afterOneToggle.content, false, '2');
  assert.equal(afterAllToggle.is_completed, true);
  assert.equal(parseTodoList(afterAllToggle.content, true).allCompleted, true);

  const resetAll = setAllTodoListItems(afterAllToggle.content, true, false);
  assert.equal(resetAll.is_completed, false);
  assert.equal(parseTodoList(resetAll.content, false).completedCount, 0);

  // Multiline /todo command automatically turns into structured checklist
  const fromSlash = parseMessageInput('/todo Target Pagi\nOlahraga\nSarapan');
  assert.equal(fromSlash.type, 'todo');
  const slashParsed = parseTodoList(fromSlash.content, false);
  assert.equal(slashParsed.title, 'Target Pagi');
  assert.equal(slashParsed.totalCount, 2);
});
