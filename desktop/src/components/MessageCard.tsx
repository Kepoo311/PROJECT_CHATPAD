import {
  extractUrls,
  formatMessagePreview,
  parseTodoList,
  type LocalMessage,
  type Message,
} from '@chatpad/shared';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CornerUpLeft,
  ExternalLink,
  Forward,
  Lightbulb,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { copyToClipboard, openExternalUrl } from '../lib/security';

interface MessageCardProps {
  message: LocalMessage;
  parentMessage: Message | null;
  replyCount: number;
  isHighlighted: boolean;
  onToggleTodoItem: (message: LocalMessage, itemId: string) => void;
  onSetAllTodoItems: (message: LocalMessage, completed: boolean) => void;
  onReply: (message: LocalMessage) => void;
  onEdit: (message: LocalMessage) => void;
  onTogglePin: (message: LocalMessage) => void;
  onForward: (message: LocalMessage) => void;
  onDelete: (message: LocalMessage) => void;
  onJumpToMessage: (messageId: string) => void;
}

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function renderTextWithLinks(text: string): ReactNode[] {
  const urls = extractUrls(text);
  if (urls.length === 0) return [text];

  const regex = /(\bhttps?:\/\/[^\s<>"'`]+)/gi;
  const parts = text.split(regex);

  return parts.map((part, idx) => {
    const cleanCandidate = urls.find((u) => part.startsWith(u));
    if (cleanCandidate) {
      const trailing = part.slice(cleanCandidate.length);
      return (
        <span key={idx}>
          <a
            href={cleanCandidate}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void openExternalUrl(cleanCandidate);
            }}
            className="underline decoration-current underline-offset-2 font-medium text-[var(--accent-primary)] dark:text-[var(--accent-ink)] hover:opacity-85 break-all"
          >
            {cleanCandidate}
          </a>
          {trailing}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function MessageCard({
  message,
  parentMessage,
  replyCount,
  isHighlighted,
  onToggleTodoItem,
  onSetAllTodoItems,
  onReply,
  onEdit,
  onTogglePin,
  onForward,
  onDelete,
  onJumpToMessage,
}: MessageCardProps) {
  const [copied, setCopied] = useState(false);

  const todoList = useMemo(
    () =>
      message.type === 'todo'
        ? parseTodoList(message.content, message.is_completed)
        : null,
    [message.content, message.is_completed, message.type],
  );

  const handleCopyCode = async () => {
    await copyToClipboard(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const isReply = Boolean(message.reply_to_id);
  const isUrgentTodo = message.type === 'todo' && message.is_priority;
  const isIdea = message.type === 'idea';
  const urls = message.type === 'link' ? extractUrls(message.content) : [];

  let cardSurfaceStyle =
    isReply && message.type === 'note'
      ? 'bg-[var(--accent-soft)] border-[var(--todo-card-border)]'
      : 'bg-[var(--bg-surface)] border-[var(--border-default)]';
  if (message.type === 'todo') {
    cardSurfaceStyle =
      isUrgentTodo && !todoList?.allCompleted
        ? 'bg-[var(--todo-card-bg)] border-[var(--todo-card-border)] border-l-4 border-l-[var(--urgent-ink)]'
        : 'bg-[var(--todo-card-bg)] border-[var(--todo-card-border)]';
  } else if (isIdea) {
    cardSurfaceStyle = 'bg-[var(--idea-bg)] border-[var(--idea-border)]';
  }

  const maxCardWidth =
    message.type === 'todo'
      ? 'w-full max-w-lg sm:w-[440px]'
      : message.type === 'code'
        ? 'w-full max-w-2xl sm:w-[78%]'
        : isReply
          ? 'w-fit min-w-[240px] max-w-[78%]'
          : 'w-fit min-w-[200px] max-w-[78%]';

  const alignmentClass = isReply
    ? 'ml-auto rounded-xl rounded-tr-sm'
    : 'mr-auto rounded-xl rounded-tl-sm';

  return (
    <article
      id={`msg-${message.id}`}
      aria-label={`Catatan ${message.type}`}
      className={`border transition-colors ${alignmentClass} ${maxCardWidth} ${cardSurfaceStyle} ${
        isHighlighted ? 'ring-2 ring-[var(--accent-focus)] shadow-lg' : ''
      }`}
    >
      <div className="p-3.5">
        {/* Parent Reply Quote (Progress Thread) */}
        {message.reply_to_id && (
          <button
            type="button"
            onClick={() => {
              if (parentMessage) onJumpToMessage(parentMessage.id);
            }}
            disabled={!parentMessage}
            className="mb-2.5 w-full text-left rounded-lg px-3 py-1.5 text-xs bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border border-[var(--border-default)] hover:border-[var(--border-strong)] disabled:opacity-60 flex items-center gap-2"
          >
            <CornerUpLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {parentMessage
                ? `Membalas: ${formatMessagePreview(parentMessage, 72)}`
                : 'Pesan asal telah dihapus'}
            </span>
          </button>
        )}

        {/* Semantic Header Badges for Idea / Urgent Todo / Pinned */}
        {(isUrgentTodo || isIdea || message.is_pinned) && (
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {isUrgentTodo && (
              <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold bg-[var(--bg-surface)] text-[var(--urgent-ink)] border border-[var(--urgent-border)]">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                Prioritas
              </span>
            )}
            {isIdea && (
              <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold bg-[var(--bg-surface)] text-[var(--idea-ink)] border border-[var(--idea-border)]">
                <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                Ide
              </span>
            )}
            {message.is_pinned && (
              <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                <Pin className="w-3 h-3" aria-hidden="true" />
                Disematkan
              </span>
            )}
          </div>
        )}

        {/* Body per Message Type */}
        {message.type === 'todo' && todoList ? (
          <div className="space-y-3">
            {/* Poll-Style Title & Progress Subtitle */}
            <div>
              <h3 className="text-base font-bold text-[var(--ink-primary)] leading-snug break-words">
                {todoList.title}
              </h3>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                <CheckCircle2
                  className="w-3.5 h-3.5 text-[var(--todo-fill-bg)] shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {todoList.allCompleted
                    ? `Semua tugas selesai (${todoList.completedCount}/${todoList.totalCount})`
                    : `Centang tugas yang selesai (${todoList.completedCount}/${todoList.totalCount})`}
                </span>
              </p>
            </div>

            {/* Poll-Style Checklist Options with Circular Ring + Horizontal Fill Bar */}
            <div className="space-y-2">
              {todoList.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="checkbox"
                  aria-checked={item.completed}
                  aria-label={
                    item.completed
                      ? `Tandai belum selesai: ${item.text}`
                      : `Tandai selesai: ${item.text}`
                  }
                  onClick={() => onToggleTodoItem(message, item.id)}
                  className="w-full text-left rounded-lg px-2 py-1.5 hover:bg-black/5 dark:hover:bg-white/5 flex items-start gap-3 transition-colors"
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                      item.completed
                        ? 'bg-[var(--todo-fill-bg)] border-[var(--todo-fill-bg)] text-white'
                        : 'border-[var(--ink-secondary)] bg-transparent'
                    }`}
                  >
                    {item.completed && (
                      <Check className="w-3 h-3 stroke-[3]" />
                    )}
                  </span>

                  <span className="flex-1 min-w-0 block">
                    <span className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-sm leading-snug break-words ${
                          item.completed
                            ? 'line-through text-[var(--ink-secondary)]'
                            : 'text-[var(--ink-primary)] font-medium'
                        }`}
                      >
                        {item.text}
                      </span>
                      <span className="text-xs font-semibold tabular-nums text-[var(--ink-secondary)] shrink-0">
                        {item.completed ? '1' : '0'}
                      </span>
                    </span>

                    <span
                      aria-hidden="true"
                      className="mt-1.5 block h-2 w-full rounded-full bg-[var(--todo-track-bg)] overflow-hidden"
                    >
                      <span
                        className="block h-full rounded-full bg-[var(--todo-fill-bg)] transition-all"
                        style={{ width: item.completed ? '100%' : '0%' }}
                      />
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : message.type === 'code' ? (
          <div className="rounded-md overflow-hidden border border-[#2c3634] bg-[#141918] text-[#e6ecea]">
            <div className="flex items-center justify-between px-3 py-1.5 bg-[#1c2422] border-b border-[#2c3634]">
              <span className="text-xs font-mono text-[#a6b3ad]">Kode</span>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium bg-[#26312e] text-[#ecf0ee] hover:bg-[#31403c] active:bg-[#3b4d48]"
              >
                {copied ? (
                  <>
                    <Check
                      className="w-3.5 h-3.5 text-[#5fe0b7]"
                      aria-hidden="true"
                    />
                    Tersalin
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Salin kode
                  </>
                )}
              </button>
            </div>
            <pre className="p-3 text-xs sm:text-[13px] leading-relaxed font-mono overflow-x-auto whitespace-pre">
              <code>{message.content}</code>
            </pre>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-[var(--ink-primary)]">
              {renderTextWithLinks(message.content)}
            </p>
            {urls.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {urls.map((url) => {
                  let host = url;
                  try {
                    host = new URL(url).hostname;
                  } catch {
                    host = url;
                  }
                  return (
                    <a
                      key={url}
                      href={url}
                      onClick={(e) => {
                        e.preventDefault();
                        void openExternalUrl(url);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--ink-primary)] border border-[var(--border-default)] hover:border-[var(--border-strong)]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      Buka {host}
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Footer Metadata & Action Controls */}
        <div className="mt-2.5 pt-2 border-t border-[var(--border-default)]/60 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-secondary)]">
          <div className="flex items-center gap-2">
            <time dateTime={message.created_at}>
              {formatTime(message.created_at)}
            </time>
            {message.is_edited && (
              <span className="italic font-medium">diedit</span>
            )}
            {replyCount > 0 && (
              <span className="rounded-md px-1.5 py-0.5 bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-medium">
                {replyCount} log progres
              </span>
            )}
            {message.sync_status === 'pending_upsert' && (
              <span title="Menunggu koneksi untuk disinkronkan">Tertunda</span>
            )}
          </div>

          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="Aksi pesan"
          >
            <button
              type="button"
              onClick={() => onReply(message)}
              aria-label="Balas atau tambah progres"
              title="Balas / Tambah Progres"
              className="inline-flex items-center justify-center p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/5 active:opacity-80 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <CornerUpLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onEdit(message)}
              aria-label="Edit pesan"
              title="Edit Pesan"
              className="inline-flex items-center justify-center p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/5 active:opacity-80 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onTogglePin(message)}
              aria-label={
                message.is_pinned ? 'Lepas sematan pesan' : 'Sematkan pesan'
              }
              title={message.is_pinned ? 'Lepas Pin' : 'Pin Pesan (Maks 3)'}
              className="inline-flex items-center justify-center p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/5 active:opacity-80 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              {message.is_pinned ? (
                <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Pin className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onForward(message)}
              aria-label="Teruskan ke kontak lain"
              title="Teruskan ke Kontak Lain"
              className="inline-flex items-center justify-center p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/5 active:opacity-80 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <Forward className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(message)}
              aria-label="Hapus pesan"
              title="Hapus Pesan"
              className="inline-flex items-center justify-center p-1.5 rounded-md hover:bg-[var(--urgent-bg)] active:opacity-80 text-[var(--urgent-ink)]"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Poll-Style Bottom Action Bar for Multi-Todo Cards (matches WhatsApp "View votes" footer) */}
      {message.type === 'todo' && todoList && (
        <div className="border-t border-[var(--todo-card-border)] px-3 py-1">
          <button
            type="button"
            onClick={() => onSetAllTodoItems(message, !todoList.allCompleted)}
            className="w-full rounded-lg text-center text-xs font-semibold text-[var(--accent-primary)] dark:text-[var(--accent-ink)] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            {todoList.allCompleted
              ? 'Buka kembali semua tugas'
              : 'Tandai semua selesai'}
          </button>
        </div>
      )}
    </article>
  );
}
