import {
  DEFAULT_CONTACT_NAME,
  QUICK_COMMANDS,
  applyQuickCommand,
  buildContactSummaries,
  filterMessages,
  formatMessageForEdit,
  formatMessagePreview,
  type Contact,
  type LocalMessage,
  type MessageFilter,
  type QuickCommand,
} from '@chatpad/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  ArrowLeft,
  CornerUpLeft,
  Fingerprint,
  ListChecks,
  Lock,
  LockOpen,
  Minimize2,
  Moon,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { MessageCard } from './components/MessageCard';
import {
  ContactFormModal,
  ContactQuickActionsModal,
  DeleteContactModal,
  ForwardMessageModal,
  SecuritySettingsModal,
  TodoListComposerModal,
} from './components/Modals';
import { localDb } from './lib/db';
import {
  applyDesktopUpdate,
  checkForDesktopUpdates,
  getDesktopUpdaterStatus,
  getSecurityStatus,
  isRunningInElectron,
  minimizeWindowToTray,
  promptBiometricAuth,
  verifyMasterPin,
} from './lib/security';
import {
  createContactAction,
  deleteContactAction,
  editMessageAction,
  editTodoListAction,
  ensureLocalQuickInbox,
  flushOutbox,
  forwardMessageAction,
  sendMessageAction,
  sendTodoListAction,
  setAllTodoItemsAction,
  softDeleteMessageAction,
  startRealtimeListeners,
  syncWithRemote,
  togglePinMessageAction,
  toggleTodoItemAction,
  updateContactAction,
  type ConnectionState,
} from './lib/sync';
import type { DesktopUpdaterStatus, SecurityStatus } from './types/electron';

const FILTER_TABS: readonly { id: MessageFilter; label: string }[] = [
  { id: 'all', label: 'Semua' },
  { id: 'todo_active', label: 'To-Do Aktif' },
  { id: 'todo_completed', label: 'Selesai' },
  { id: 'idea', label: 'Ide' },
  { id: 'code', label: 'Kode' },
  { id: 'link', label: 'Link' },
] as const;

const THEME_STORAGE_KEY = 'chatpad.desktop.theme';

export function App() {
  // Theme state (Light & Dark both verified WCAG AA)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', isDark);
    document.body.classList.toggle('dark', isDark);
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  // Security & Lock states
  const [securityStatus, setSecurityStatus] = useState<SecurityStatus>({
    hasPin: false,
    appLockEnabled: false,
    safeStorageAvailable: false,
    biometricSupported: false,
  });
  const [securityLoaded, setSecurityLoaded] = useState(false);
  const [appLocked, setAppLocked] = useState(false);
  const [appUnlockPin, setAppUnlockPin] = useState('');
  const [appUnlockError, setAppUnlockError] = useState('');

  const [unlockedContactIds, setUnlockedContactIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [roomUnlockPin, setRoomUnlockPin] = useState('');
  const [roomUnlockError, setRoomUnlockError] = useState('');

  // Sync & Data states (Loading, Error, Empty covered per R-27)
  const [initialLoading, setInitialLoading] = useState(true);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>('connecting');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncingManual, setSyncingManual] = useState(false);
  const [updaterStatus, setUpdaterStatus] =
    useState<DesktopUpdaterStatus | null>(null);
  const [bootStepText, setBootStepText] = useState(
    'Memeriksa brankas keamanan...',
  );

  // Navigation & Responsive Split-Pane state
  const [activeContactId, setActiveContactId] = useState<string | null>(null);
  const [mobileShowStream, setMobileShowStream] = useState(false);
  const [contactQuery, setContactQuery] = useState('');

  // Stream Filter, Search & Composer states
  const [activeFilter, setActiveFilter] = useState<MessageFilter>('all');
  const [messageQuery, setMessageQuery] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);

  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<LocalMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<LocalMessage | null>(
    null,
  );
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<{
    kind: 'error' | 'info';
    text: string;
  } | null>(null);

  // Modals
  const [contactModalState, setContactModalState] = useState<{
    open: boolean;
    editing: Contact | null;
  }>({ open: false, editing: null });
  const [contextMenuContact, setContextMenuContact] = useState<Contact | null>(
    null,
  );
  const [deletingContact, setDeletingContact] = useState<Contact | null>(null);
  const [forwardingMessage, setForwardingMessage] =
    useState<LocalMessage | null>(null);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [todoModalState, setTodoModalState] = useState<{
    open: boolean;
    editing: LocalMessage | null;
    defaultPriority: boolean;
  }>({ open: false, editing: null, defaultPriority: false });

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);

  // Reactive IndexedDB queries via Dexie
  const rawContacts = useLiveQuery(() => localDb.contacts.toArray(), []);
  const rawMessages = useLiveQuery(() => localDb.messages.toArray(), []);
  const outboxCount = useLiveQuery(() => localDb.outbox.count(), []) ?? 0;

  const contacts = rawContacts ?? [];
  const allMessages = useMemo(
    () => (rawMessages ?? []).filter((m) => m.deleted_at === null),
    [rawMessages],
  );

  const contactSummaries = useMemo(
    () => buildContactSummaries(contacts, allMessages),
    [contacts, allMessages],
  );

  const filteredContacts = useMemo(() => {
    const q = contactQuery.trim().toLowerCase();
    if (!q) return contactSummaries;
    return contactSummaries.filter((c) => c.name.toLowerCase().includes(q));
  }, [contactSummaries, contactQuery]);

  const activeContact = useMemo(
    () =>
      contactSummaries.find((c) => c.id === activeContactId) ??
      contactSummaries[0] ??
      null,
    [contactSummaries, activeContactId],
  );

  useEffect(() => {
    if (!activeContactId && contactSummaries.length > 0) {
      const quickInbox =
        contactSummaries.find((c) => c.name === DEFAULT_CONTACT_NAME) ??
        contactSummaries[0];
      setActiveContactId(quickInbox.id);
    }
  }, [activeContactId, contactSummaries]);

  const refreshSecurityStatus = useCallback(async () => {
    const status = await getSecurityStatus();
    setSecurityStatus(status);
    return status;
  }, []);

  // Boot Security + Local Cache + Remote Sync + Realtime
  useEffect(() => {
    let mounted = true;

    void (async () => {
      const minSplash = new Promise((r) => window.setTimeout(r, 480));
      const status = await refreshSecurityStatus();
      if (!mounted) return;
      if (status.appLockEnabled && status.hasPin) {
        setAppLocked(true);
      }
      setSecurityLoaded(true);

      try {
        setBootStepText('Memuat database IndexedDB lokal...');
        await ensureLocalQuickInbox();
        setBootStepText('Menyiapkan ruang catatan...');
        await minSplash;
        if (mounted) setInitialLoading(false);
        await syncWithRemote();
        if (mounted) {
          setSyncError(null);
          setConnectionState(navigator.onLine ? 'online' : 'offline');
        }
      } catch (err) {
        if (mounted) {
          setInitialLoading(false);
          setConnectionState(navigator.onLine ? 'error' : 'offline');
          setSyncError(
            err instanceof Error
              ? err.message
              : 'Gagal menyinkronkan data dengan Supabase.',
          );
        }
      }
    })();

    const stopRealtime = startRealtimeListeners((state, errMsg) => {
      if (!mounted) return;
      setConnectionState(state);
      if (errMsg) setSyncError(errMsg);
    });

    const handleOnline = () => {
      setConnectionState('connecting');
      void flushOutbox()
        .then(() => syncWithRemote())
        .then(() => {
          setSyncError(null);
          setConnectionState('online');
        })
        .catch((err) => {
          setConnectionState('error');
          setSyncError(
            err instanceof Error ? err.message : 'Sinkronisasi tertunda.',
          );
        });
    };

    const handleOffline = () => {
      setConnectionState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const offFocus = window.electronAPI?.onFocusComposer(() => {
      composerRef.current?.focus();
    });
    const offLock = window.electronAPI?.onLockNow(() => {
      setUnlockedContactIds(new Set());
      setAppLocked(true);
    });
    const offUpdater = window.electronAPI?.onUpdateStatus((nextStatus) => {
      if (mounted) setUpdaterStatus(nextStatus);
    });
    void getDesktopUpdaterStatus().then((initialUpdater) => {
      if (mounted) setUpdaterStatus(initialUpdater);
    });

    return () => {
      mounted = false;
      stopRealtime();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      offFocus?.();
      offLock?.();
      offUpdater?.();
    };
  }, [refreshSecurityStatus]);

  // Escape cancels active Reply or Edit in composer when no modal is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !contactModalState.open &&
        !deletingContact &&
        !forwardingMessage &&
        !securityModalOpen &&
        !todoModalState.open
      ) {
        if (editingMessage) {
          setEditingMessage(null);
          setDraft('');
        } else if (replyingTo) {
          setReplyingTo(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    contactModalState.open,
    deletingContact,
    editingMessage,
    forwardingMessage,
    replyingTo,
    securityModalOpen,
    todoModalState.open,
  ]);

  const handleManualSync = async () => {
    if (syncingManual) return;
    setSyncingManual(true);
    setSyncError(null);
    const minSpin = new Promise((r) => window.setTimeout(r, 650));
    try {
      await Promise.all([
        syncWithRemote(),
        minSpin,
        checkForDesktopUpdates().then((u) => setUpdaterStatus(u)),
      ]);
      setConnectionState(navigator.onLine ? 'online' : 'offline');
    } catch (err) {
      await minSpin;
      setConnectionState('error');
      setSyncError(
        err instanceof Error ? err.message : 'Sinkronisasi gagal dijalankan.',
      );
    } finally {
      setSyncingManual(false);
    }
  };

  // Messages for active contact
  const roomMessages = useMemo(() => {
    if (!activeContact) return [];
    return (rawMessages ?? [])
      .filter(
        (m) => m.contact_id === activeContact.id && m.deleted_at === null,
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }, [rawMessages, activeContact]);

  const visibleMessages = useMemo(
    () => filterMessages(roomMessages, activeFilter, messageQuery) as LocalMessage[],
    [roomMessages, activeFilter, messageQuery],
  );

  const pinnedMessages = useMemo(
    () => roomMessages.filter((m) => m.is_pinned).slice(0, 3),
    [roomMessages],
  );

  const messageById = useMemo(() => {
    const map = new Map<string, LocalMessage>();
    for (const m of roomMessages) map.set(m.id, m);
    return map;
  }, [roomMessages]);

  const replyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of roomMessages) {
      if (m.reply_to_id) {
        counts.set(m.reply_to_id, (counts.get(m.reply_to_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [roomMessages]);

  const isRoomLocked = Boolean(
    activeContact?.is_locked && !unlockedContactIds.has(activeContact.id),
  );

  const jumpToMessage = (messageId: string) => {
    if (activeFilter !== 'all' || messageQuery) {
      setActiveFilter('all');
      setMessageQuery('');
    }
    window.setTimeout(() => {
      const el = document.getElementById(`msg-${messageId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(messageId);
      window.setTimeout(() => {
        setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
      }, 2000);
    }, 60);
  };

  // Unlock App Lock handlers
  const handleAppBiometricUnlock = async () => {
    setAppUnlockError('');
    const res = await promptBiometricAuth('Buka kunci aplikasi ChatPad');
    if (res.ok) {
      setAppLocked(false);
      setAppUnlockPin('');
    } else {
      setAppUnlockError(
        'Windows Hello tidak tersedia atau dibatalkan. Masukkan Master PIN Anda.',
      );
    }
  };

  const handleAppPinUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setAppUnlockError('');
    const res = await verifyMasterPin(appUnlockPin);
    if (!res.ok) {
      setAppUnlockError(res.error ?? 'Master PIN salah.');
      return;
    }
    setAppLocked(false);
    setAppUnlockPin('');
  };

  // Unlock Locked Contact handlers
  const handleRoomBiometricUnlock = async () => {
    if (!activeContact) return;
    setRoomUnlockError('');
    const res = await promptBiometricAuth(
      `Buka ruang catatan terkunci "${activeContact.name}"`,
    );
    if (res.ok) {
      setUnlockedContactIds((prev) => new Set(prev).add(activeContact.id));
      setRoomUnlockPin('');
    } else {
      setRoomUnlockError(
        'Windows Hello tidak tersedia atau dibatalkan. Gunakan Master PIN.',
      );
    }
  };

  const handleRoomPinUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeContact) return;
    setRoomUnlockError('');
    const res = await verifyMasterPin(roomUnlockPin);
    if (!res.ok) {
      setRoomUnlockError(res.error ?? 'Master PIN salah.');
      return;
    }
    setUnlockedContactIds((prev) => new Set(prev).add(activeContact.id));
    setRoomUnlockPin('');
  };

  // Composer Submit (Send or Edit)
  const submitComposer = async () => {
    if (!activeContact || isRoomLocked) return;
    const text = draft.trim();
    if (!text) return;

    setBannerNotice(null);
    try {
      if (editingMessage) {
        await editMessageAction(editingMessage, draft);
        setEditingMessage(null);
        setDraft('');
      } else {
        await sendMessageAction({
          contactId: activeContact.id,
          rawInput: draft,
          replyToId: replyingTo?.id ?? null,
        });
        setDraft('');
        setReplyingTo(null);
        window.setTimeout(() => {
          streamEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 40);
      }
    } catch (err) {
      setBannerNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pesan.',
      });
    }
  };

  const handleComposerKeyDown = (
    e: ReactKeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitComposer();
    }
  };

  const handleQuickCommandClick = (cmd: QuickCommand) => {
    if (
      !editingMessage &&
      draft.trim().length === 0 &&
      (cmd === '/todo' || cmd === '/todo [!]')
    ) {
      setTodoModalState({
        open: true,
        editing: null,
        defaultPriority: cmd === '/todo [!]',
      });
      return;
    }
    setDraft((prev) => applyQuickCommand(prev, cmd));
    composerRef.current?.focus();
  };

  const activeDraftCommand = useMemo<QuickCommand | null>(() => {
    const trimmed = draft.trimStart();
    if (/^\/todo\s*\[!\]/i.test(trimmed)) return '/todo [!]';
    if (/^\/todo(?:\s|$)/i.test(trimmed)) return '/todo';
    if (/^\/ide(?:\s|$)/i.test(trimmed)) return '/ide';
    if (/^\/code(?:\s|$)/i.test(trimmed)) return '/code';
    return null;
  }, [draft]);

  // ============================================================================
  // Render Full-Screen App Lock Gate if App Lock is Active
  // ============================================================================
  if (!securityLoaded || initialLoading || rawContacts === undefined) {
    return (
      <div
        className={`${
          theme === 'dark' ? 'dark ' : ''
        }h-full flex flex-col items-center justify-center p-6 bg-[var(--bg-canvas)] text-[var(--ink-primary)]`}
      >
        <div className="flex flex-col items-center gap-3 max-w-xs text-center">
          <img
            src="./logo.png"
            alt="Logo ChatPad"
            width={76}
            height={76}
            className="w-19 h-19 rounded-2xl shadow-md mb-1"
          />
          <h1 className="text-2xl font-bold tracking-tight">ChatPad</h1>
          <p className="text-xs text-[var(--ink-secondary)]">
            Catatan Aliran Pribadi Lintas Perangkat
          </p>
          <div className="w-44 h-1 rounded-full overflow-hidden bg-[var(--border-default)] mt-1">
            <div className="w-20 h-full rounded-full bg-[var(--accent-primary)] chatpad-splash-bar" />
          </div>
          <p className="text-xs font-medium text-[var(--ink-secondary)]">
            {bootStepText}
          </p>
        </div>
      </div>
    );
  }

  if (appLocked) {
    return (
      <div
        className={`${
          theme === 'dark' ? 'dark ' : ''
        }h-full flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]`}
      >
        <header className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)]">
          <div className="flex items-center gap-2.5">
            <img
              src="./logo.png"
              alt=""
              width={24}
              height={24}
              className="w-6 h-6 rounded-md shrink-0"
            />
            <span className="text-sm font-semibold">ChatPad Desktop</span>
          </div>
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label={
              theme === 'light' ? 'Aktifkan mode gelap' : 'Aktifkan mode terang'
            }
            className="p-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]"
          >
            {theme === 'light' ? (
              <Moon className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Sun className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                <Lock className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-lg font-bold">ChatPad Terkunci</h1>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Buka dengan Windows Hello atau Master PIN
                </p>
              </div>
            </div>

            {securityStatus.biometricSupported && (
              <button
                type="button"
                onClick={() => void handleAppBiometricUnlock()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold bg-[var(--accent-soft)] text-[var(--accent-ink)] border border-[var(--border-default)] hover:border-[var(--border-strong)]"
              >
                <Fingerprint className="w-4 h-4" aria-hidden="true" />
                Gunakan Windows Hello
              </button>
            )}

            <form
              onSubmit={(e) => void handleAppPinUnlock(e)}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="app-unlock-pin"
                  className="block text-xs font-medium mb-1"
                >
                  Master PIN
                </label>
                <input
                  id="app-unlock-pin"
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  value={appUnlockPin}
                  onChange={(e) => setAppUnlockPin(e.target.value)}
                  placeholder="Masukkan 4-8 angka PIN"
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                />
              </div>

              {appUnlockError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-[var(--urgent-ink)]"
                >
                  {appUnlockError}
                </p>
              )}

              <button
                type="submit"
                className="w-full rounded-lg py-2.5 text-sm font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white"
              >
                Buka ChatPad
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // ============================================================================
  // Main Split-Pane Workspace
  // ============================================================================
  return (
    <div
      className={`${
        theme === 'dark' ? 'dark ' : ''
      }h-full flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]`}
    >
      {/* Global Top Bar Landmark */}
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="./logo.png"
            alt=""
            width={26}
            height={26}
            className="w-6.5 h-6.5 rounded-md shrink-0"
          />
          <h1 className="text-base font-bold tracking-tight truncate">
            ChatPad
          </h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium border ${
              connectionState === 'online'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)] border-transparent'
                : connectionState === 'error'
                  ? 'bg-[var(--urgent-bg)] text-[var(--urgent-ink)] border-[var(--urgent-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--ink-secondary)] border-[var(--border-default)]'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                connectionState === 'online'
                  ? 'bg-[var(--accent-primary)] dark:bg-[#4ad2a6]'
                  : connectionState === 'error'
                    ? 'bg-[var(--urgent-ink)]'
                    : 'bg-[var(--ink-secondary)]'
              }`}
              aria-hidden="true"
            />
            {syncingManual
              ? 'Menyinkronkan...'
              : connectionState === 'online'
                ? 'Tersinkron'
                : connectionState === 'connecting'
                  ? 'Menyambungkan'
                  : connectionState === 'offline'
                    ? `Offline${outboxCount > 0 ? ` (${outboxCount} antrean)` : ''}`
                    : 'Gangguan Sync'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleManualSync()}
            disabled={syncingManual}
            aria-label="Sinkronkan ulang dengan server"
            title="Sinkronkan Ulang"
            className="inline-flex items-center justify-center p-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            <RefreshCw
              className={`w-4 h-4 ${syncingManual ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => setSecurityModalOpen(true)}
            aria-label="Pengaturan keamanan Biometrik dan Master PIN"
            title="Keamanan Biometrik & Master PIN"
            className="inline-flex items-center justify-center p-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <Shield className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label={
              theme === 'light' ? 'Aktifkan mode gelap' : 'Aktifkan mode terang'
            }
            title={theme === 'light' ? 'Mode Gelap' : 'Mode Terang'}
            className="inline-flex items-center justify-center p-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {theme === 'light' ? (
              <Moon className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Sun className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {isRunningInElectron() && (
            <button
              type="button"
              onClick={() => void minimizeWindowToTray()}
              aria-label="Sembunyikan jendela ke System Tray"
              title="Minimize ke System Tray (Ctrl+Shift+N untuk buka kembali)"
              className="inline-flex items-center justify-center p-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <Minimize2 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {updaterStatus?.pendingReady && (
        <div
          role="status"
          className="shrink-0 flex items-center justify-between gap-3 px-4 py-2 border-b border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-ink)] text-xs font-medium"
        >
          <span className="truncate">
            Pembaruan Desktop tersedia
            {updaterStatus.pendingNote ? `: ${updaterStatus.pendingNote}` : '.'}
          </span>
          <button
            type="button"
            onClick={() => void applyDesktopUpdate()}
            className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white"
          >
            {updaterStatus.pendingKind === 'native'
              ? 'Pasang & Mulai Ulang'
              : 'Muat Ulang Sekarang'}
          </button>
        </div>
      )}

      {/* Split-Pane Body */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[320px_1fr] overflow-hidden">
        {/* Left Pane: Contacts / Rooms Navigation */}
        <nav
          aria-label="Daftar kontak catatan"
          className={`flex flex-col min-h-0 border-r border-[var(--border-default)] bg-[var(--bg-sidebar)] ${
            mobileShowStream ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3 space-y-2.5 border-b border-[var(--border-default)]">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="contact-search-input"
                className="text-xs font-semibold text-[var(--ink-secondary)]"
              >
                Cari kontak / ruang
              </label>
              <button
                type="button"
                onClick={() =>
                  setContactModalState({ open: true, editing: null })
                }
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Kontak Baru
              </button>
            </div>

            <div className="relative">
              <Search
                className="w-4 h-4 text-[var(--ink-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="contact-search-input"
                type="search"
                value={contactQuery}
                onChange={(e) => setContactQuery(e.target.value)}
                placeholder="Filter nama kontak..."
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] pl-9 pr-3 py-1.5 text-sm text-[var(--ink-primary)]"
              />
            </div>
          </div>

          {/* Contacts List */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {initialLoading ? (
              <p className="p-4 text-xs text-[var(--ink-secondary)]">
                Memuat daftar ruang catatan...
              </p>
            ) : filteredContacts.length === 0 ? (
              <div className="p-4 text-center space-y-2">
                <p className="text-xs text-[var(--ink-secondary)]">
                  Tidak ada kontak yang cocok dengan pencarian.
                </p>
                {contactQuery && (
                  <button
                    type="button"
                    onClick={() => setContactQuery('')}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-default)]"
                  >
                    Tampilkan Semua Kontak
                  </button>
                )}
              </div>
            ) : (
              filteredContacts.map((contact) => {
                const isSelected = activeContact?.id === contact.id;
                const showUnlockedPreview =
                  !contact.is_locked || unlockedContactIds.has(contact.id);
                const previewText = showUnlockedPreview
                  ? formatMessagePreview(contact.lastMessage)
                  : '🔒 Kontak terkunci';

                return (
                  <div
                    key={contact.id}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      const rawTarget =
                        contacts.find((c) => c.id === contact.id) ?? null;
                      setContextMenuContact(rawTarget);
                    }}
                    className={`group relative flex items-center gap-1 rounded-xl p-1.5 transition-all border text-[var(--ink-primary)] ${
                      isSelected
                        ? 'bg-[var(--bg-surface)] border-[var(--accent-primary)] shadow-xs hover:border-[var(--accent-primary)]'
                        : 'bg-transparent border-transparent hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveContactId(contact.id);
                        setMobileShowStream(true);
                        setReplyingTo(null);
                        setEditingMessage(null);
                      }}
                      className="flex-1 min-w-0 text-left rounded-lg p-1 active:scale-[0.985] transition-transform"
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className="w-10 h-10 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-lg shrink-0"
                          aria-hidden="true"
                        >
                          {contact.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-sm truncate flex items-center gap-1">
                              {contact.name}
                              {contact.is_locked && (
                                <Lock
                                  className="w-3 h-3 text-[var(--ink-secondary)] shrink-0"
                                  aria-label="Kontak terkunci"
                                />
                              )}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {contact.is_pinned && (
                                <Pin
                                  className="w-3 h-3 text-[var(--ink-secondary)]"
                                  aria-label="Disematkan"
                                />
                              )}
                              {contact.activeTodoCount > 0 && (
                                <span
                                  title={`${contact.activeTodoCount} To-Do belum selesai`}
                                  className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-md text-xs font-bold bg-[var(--accent-primary)] text-white"
                                >
                                  {contact.activeTodoCount}
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-[var(--ink-secondary)] truncate mt-0.5">
                            {previewText}
                          </p>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const rawTarget =
                          contacts.find((c) => c.id === contact.id) ?? null;
                        setContextMenuContact(rawTarget);
                      }}
                      aria-label={`Opsi kontak ${contact.name}`}
                      title="Opsi Kontak (Klik kanan juga bisa)"
                      className="shrink-0 p-1.5 rounded-lg text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] opacity-70 group-hover:opacity-100 focus:opacity-100"
                    >
                      <MoreVertical className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <footer className="px-3 py-2 border-t border-[var(--border-default)] text-[11px] text-[var(--ink-secondary)] flex items-center justify-between">
            <span>Pintasan global: Ctrl+Shift+N</span>
            <span>{contacts.length} ruang</span>
          </footer>
        </nav>

        {/* Right Pane: Active Room Stream */}
        <main
          aria-label="Ruang pesan aktif"
          className={`flex flex-col min-h-0 min-w-0 bg-[var(--bg-canvas)] ${
            !mobileShowStream ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Sync Error Banner (R-27 Error State) */}
          {syncError && (
            <div
              role="alert"
              className="shrink-0 px-4 py-2 bg-[var(--urgent-bg)] border-b border-[var(--urgent-border)] text-xs text-[var(--urgent-ink)] flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-1.5 truncate">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{syncError}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleManualSync()}
                className="shrink-0 rounded-md px-2.5 py-1 font-semibold bg-[var(--bg-surface)] border border-[var(--urgent-border)]"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* Transient Action Notice Banner */}
          {bannerNotice && (
            <div
              role="status"
              className={`shrink-0 px-4 py-2 border-b text-xs flex items-center justify-between gap-2 ${
                bannerNotice.kind === 'error'
                  ? 'bg-[var(--urgent-bg)] border-[var(--urgent-border)] text-[var(--urgent-ink)]'
                  : 'bg-[var(--accent-soft)] border-[var(--border-default)] text-[var(--accent-ink)]'
              }`}
            >
              <span>{bannerNotice.text}</span>
              <button
                type="button"
                onClick={() => setBannerNotice(null)}
                aria-label="Tutup pemberitahuan"
                className="p-1 rounded-md hover:bg-black/5"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {!activeContact ? (
            <div className="flex-1 flex items-center justify-center p-6 text-center">
              <div className="max-w-sm space-y-3">
                <h2 className="text-base font-semibold">
                  Pilih atau buat kontak catatan
                </h2>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Buat ruang catatan topik baru untuk mulai menyimpan tugas, ide,
                  tautan, dan potongan kode.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setContactModalState({ open: true, editing: null })
                  }
                  className="rounded-lg px-4 py-2 text-sm font-medium bg-[var(--accent-primary)] text-white"
                >
                  Buat Kontak Pertama
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Room Header */}
              <div className="shrink-0 px-4 py-2.5 border-b border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowStream(false)}
                    aria-label="Kembali ke daftar kontak"
                    className="md:hidden p-2 rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span
                    className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-lg shrink-0"
                    aria-hidden="true"
                  >
                    {activeContact.icon}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold truncate flex items-center gap-1.5">
                      {activeContact.name}
                      {activeContact.is_locked && (
                        <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                          {isRoomLocked ? (
                            <Lock className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <LockOpen className="w-3 h-3" aria-hidden="true" />
                          )}
                          {isRoomLocked ? 'Terkunci' : 'Terbuka'}
                        </span>
                      )}
                    </h2>
                    <p className="text-xs text-[var(--ink-secondary)] truncate">
                      {activeContact.activeTodoCount > 0
                        ? `${activeContact.activeTodoCount} To-Do belum selesai`
                        : 'Semua To-Do tuntas'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeContact.is_locked && !isRoomLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        setUnlockedContactIds((prev) => {
                          const next = new Set(prev);
                          next.delete(activeContact.id);
                          return next;
                        });
                      }}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium border border-[var(--border-default)] hover:bg-[var(--bg-subtle)] flex items-center gap-1"
                    >
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      Kunci Ruang
                    </button>
                  )}

                  {!isRoomLocked && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowSearchBar((s) => !s)}
                        aria-expanded={showSearchBar}
                        aria-label="Cari isi pesan"
                        title="Cari Pesan"
                        className={`inline-flex items-center justify-center p-2 rounded-lg border border-[var(--border-default)] text-[var(--ink-primary)] ${
                          showSearchBar
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <Search className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setContactModalState({
                            open: true,
                            editing: activeContact,
                          })
                        }
                        aria-label="Edit kontak aktif"
                        title="Edit Kontak"
                        className="inline-flex items-center justify-center p-2 rounded-lg border border-[var(--border-default)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        <Pencil className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => setDeletingContact(activeContact)}
                    aria-label="Hapus kontak aktif"
                    title="Hapus Kontak"
                    className="inline-flex items-center justify-center p-2 rounded-lg border border-[var(--border-default)] hover:bg-[var(--urgent-bg)] text-[var(--urgent-ink)]"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* If Contact is Locked and Not Yet Unlocked in Session */}
              {isRoomLocked ? (
                <div className="flex-1 flex items-center justify-center p-6">
                  <div className="w-full max-w-sm rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-xl space-y-4">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                        <Lock className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold">
                          Ruang "{activeContact.name}" Terkunci
                        </h3>
                        <p className="text-xs text-[var(--ink-secondary)]">
                          Verifikasi identitas untuk membaca dan menulis catatan
                        </p>
                      </div>
                    </div>

                    {securityStatus.biometricSupported && (
                      <button
                        type="button"
                        onClick={() => void handleRoomBiometricUnlock()}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold bg-[var(--accent-soft)] text-[var(--accent-ink)] border border-[var(--border-default)]"
                      >
                        <Fingerprint className="w-4 h-4" aria-hidden="true" />
                        Buka dengan Windows Hello
                      </button>
                    )}

                    <form
                      onSubmit={(e) => void handleRoomPinUnlock(e)}
                      className="space-y-3"
                    >
                      <div>
                        <label
                          htmlFor="room-unlock-pin"
                          className="block text-xs font-medium mb-1"
                        >
                          Master PIN
                        </label>
                        <input
                          id="room-unlock-pin"
                          type="password"
                          inputMode="numeric"
                          value={roomUnlockPin}
                          onChange={(e) => setRoomUnlockPin(e.target.value)}
                          placeholder="Masukkan Master PIN"
                          className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                        />
                      </div>

                      {roomUnlockError && (
                        <p
                          role="alert"
                          className="text-xs font-medium text-[var(--urgent-ink)]"
                        >
                          {roomUnlockError}
                        </p>
                      )}

                      <button
                        type="submit"
                        className="w-full rounded-lg py-2 text-sm font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white"
                      >
                        Buka Ruang Catatan
                      </button>
                    </form>
                  </div>
                </div>
              ) : (
                <>
                  {/* Category Filter Tabs & Optional Keyword Search */}
                  <div className="shrink-0 px-4 py-2 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)] space-y-2">
                    <div
                      role="tablist"
                      aria-label="Filter tipe catatan"
                      className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
                    >
                      {FILTER_TABS.map((tab) => {
                        const selected = activeFilter === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={selected}
                            onClick={() => setActiveFilter(tab.id)}
                            className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold border transition-colors ${
                              selected
                                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                : 'bg-[var(--bg-surface)] text-[var(--ink-secondary)] border-[var(--border-default)] hover:text-[var(--ink-primary)]'
                            }`}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>

                    {showSearchBar && (
                      <div className="flex items-center gap-2 pt-0.5">
                        <label
                          htmlFor="message-search-input"
                          className="text-xs font-medium text-[var(--ink-secondary)] shrink-0"
                        >
                          Kata kunci:
                        </label>
                        <input
                          id="message-search-input"
                          type="search"
                          autoFocus
                          value={messageQuery}
                          onChange={(e) => setMessageQuery(e.target.value)}
                          placeholder="Cari kata di dalam ruang ini..."
                          className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                        />
                        {messageQuery && (
                          <button
                            type="button"
                            onClick={() => setMessageQuery('')}
                            className="rounded-md px-2 py-1 text-xs border border-[var(--border-default)] bg-[var(--bg-surface)]"
                          >
                            Bersihkan
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Pinned Messages Header Bar (Max 3) */}
                  {pinnedMessages.length > 0 && (
                    <div
                      aria-label="Pesan disematkan"
                      className="shrink-0 px-4 py-2 border-b border-[var(--border-default)] bg-[var(--bg-surface)] space-y-1"
                    >
                      <p className="text-[11px] font-semibold text-[var(--ink-secondary)] flex items-center gap-1">
                        <Pin className="w-3 h-3" aria-hidden="true" />
                        Disematkan ({pinnedMessages.length}/3)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                        {pinnedMessages.map((pm) => (
                          <div
                            key={pm.id}
                            className="flex items-center justify-between gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => jumpToMessage(pm.id)}
                              className="truncate text-left font-medium flex-1 hover:underline"
                            >
                              {formatMessagePreview(pm, 48)}
                            </button>
                            <button
                              type="button"
                              onClick={() => void togglePinMessageAction(pm)}
                              aria-label="Lepas pin pesan"
                              title="Lepas Pin"
                              className="p-1 rounded hover:bg-[var(--bg-subtle)] text-[var(--ink-secondary)] shrink-0"
                            >
                              <PinOff className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Messages Stream Area */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {initialLoading ? (
                      <p className="text-xs text-[var(--ink-secondary)] text-center py-8">
                        Memuat aliran catatan...
                      </p>
                    ) : visibleMessages.length === 0 ? (
                      <div className="max-w-md mx-auto my-8 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-center space-y-3">
                        <h3 className="text-sm font-semibold">
                          {roomMessages.length === 0
                            ? `Ruang "${activeContact.name}" masih kosong`
                            : 'Tidak ada catatan yang sesuai filter'}
                        </h3>
                        <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                          {roomMessages.length === 0
                            ? 'Ketik catatan biasa, tempel URL, atau pilih tombol perintah cepat di bawah untuk membuat checklist tugas, ide, atau potongan kode.'
                            : 'Ubah kategori filter atau bersihkan kata kunci pencarian untuk melihat seluruh catatan.'}
                        </p>
                        {roomMessages.length === 0 ? (
                          <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                            {QUICK_COMMANDS.map((item) => (
                              <button
                                key={item.command}
                                type="button"
                                onClick={() =>
                                  handleQuickCommandClick(item.command)
                                }
                                className="rounded-md px-2.5 py-1 text-xs font-mono font-medium border border-[var(--border-default)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]"
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveFilter('all');
                              setMessageQuery('');
                            }}
                            className="rounded-lg px-3.5 py-1.5 text-xs font-semibold bg-[var(--accent-primary)] text-white"
                          >
                            Reset Filter
                          </button>
                        )}
                      </div>
                    ) : (
                      visibleMessages.map((msg) => (
                        <MessageCard
                          key={msg.id}
                          message={msg}
                          parentMessage={
                            msg.reply_to_id
                              ? (messageById.get(msg.reply_to_id) ?? null)
                              : null
                          }
                          replyCount={replyCounts.get(msg.id) ?? 0}
                          isHighlighted={highlightedMsgId === msg.id}
                          onToggleTodoItem={(m, itemId) =>
                            void toggleTodoItemAction(m, itemId)
                          }
                          onSetAllTodoItems={(m, completed) =>
                            void setAllTodoItemsAction(m, completed)
                          }
                          onReply={(m) => {
                            setEditingMessage(null);
                            setReplyingTo(m);
                            composerRef.current?.focus();
                          }}
                          onEdit={(m) => {
                            setReplyingTo(null);
                            if (m.type === 'todo') {
                              setEditingMessage(null);
                              setTodoModalState({
                                open: true,
                                editing: m,
                                defaultPriority: m.is_priority,
                              });
                              return;
                            }
                            setEditingMessage(m);
                            setDraft(formatMessageForEdit(m));
                            composerRef.current?.focus();
                          }}
                          onTogglePin={(m) => {
                            void togglePinMessageAction(m).catch((err) => {
                              setBannerNotice({
                                kind: 'error',
                                text:
                                  err instanceof Error
                                    ? err.message
                                    : 'Gagal menyematkan pesan.',
                              });
                            });
                          }}
                          onForward={(m) => setForwardingMessage(m)}
                          onDelete={(m) => void softDeleteMessageAction(m)}
                          onJumpToMessage={jumpToMessage}
                        />
                      ))
                    )}
                    <div ref={streamEndRef} />
                  </div>

                  {/* Composer Area */}
                  <div className="shrink-0 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
                    {/* Active Reply or Edit Context Banner */}
                    {(replyingTo || editingMessage) && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          {editingMessage ? (
                            <Pencil
                              className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <CornerUpLeft
                              className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">
                            {editingMessage
                              ? `Mengedit pesan: ubah atau hapus prefix (/todo, /ide, /code) untuk mengubah tipe`
                              : `Log progres untuk: ${formatMessagePreview(replyingTo, 68)}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (editingMessage) {
                              setEditingMessage(null);
                              setDraft('');
                            } else {
                              setReplyingTo(null);
                            }
                          }}
                          aria-label="Batalkan mode balas atau edit"
                          className="rounded-md px-2 py-0.5 font-medium hover:bg-[var(--bg-subtle)] shrink-0"
                        >
                          Batal
                        </button>
                      </div>
                    )}

                    {/* Quick Command Toolbar (Buat Daftar To-Do + /todo, /todo [!], /ide, /code) */}
                    <div
                      role="toolbar"
                      aria-label="Perintah cepat parser"
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setTodoModalState({
                            open: true,
                            editing: null,
                            defaultPriority: false,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold bg-[var(--accent-soft)] text-[var(--accent-ink)] border border-[var(--todo-card-border)] hover:opacity-90"
                      >
                        <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                        Daftar To-Do
                      </button>
                      {QUICK_COMMANDS.map((item) => {
                        const active = activeDraftCommand === item.command;
                        return (
                          <button
                            key={item.command}
                            type="button"
                            onClick={() => handleQuickCommandClick(item.command)}
                            title={item.description}
                            className={`rounded-md px-2.5 py-1 text-xs font-mono font-semibold border transition-colors ${
                              active
                                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                : 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] border-[var(--border-default)] hover:bg-[var(--bg-subtle)]'
                            }`}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                      <span className="text-[11px] text-[var(--ink-secondary)] ml-auto hidden sm:inline">
                        Enter kirim, Shift+Enter baris baru
                      </span>
                    </div>

                    {/* Input Bar */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitComposer();
                      }}
                      className="flex items-end gap-2"
                    >
                      <div className="flex-1">
                        <label
                          htmlFor="message-composer"
                          className="block text-xs font-medium text-[var(--ink-secondary)] mb-1"
                        >
                          {editingMessage
                            ? 'Edit isi catatan'
                            : `Tulis catatan di ${activeContact.name}`}
                        </label>
                        <textarea
                          id="message-composer"
                          ref={composerRef}
                          rows={2}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={handleComposerKeyDown}
                          placeholder="Ketik catatan, tempel URL, atau awali dengan /todo, /todo [!], /ide, /code..."
                          className="w-full resize-y max-h-40 min-h-[44px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={!draft.trim()}
                        className="h-[44px] px-4 rounded-lg font-semibold text-sm bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Send className="w-4 h-4" aria-hidden="true" />
                        {editingMessage ? 'Simpan' : 'Kirim'}
                      </button>
                    </form>
                  </div>
                </>
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals */}
      {contactModalState.open && (
        <ContactFormModal
          initialContact={contactModalState.editing}
          hasPinConfigured={securityStatus.hasPin}
          onClose={() => setContactModalState({ open: false, editing: null })}
          onRequirePinSetup={() => {
            setContactModalState({ open: false, editing: null });
            setSecurityModalOpen(true);
          }}
          onSave={async (values) => {
            if (contactModalState.editing) {
              await updateContactAction(contactModalState.editing.id, values);
              if (values.is_locked) {
                setUnlockedContactIds((prev) =>
                  new Set(prev).add(contactModalState.editing!.id),
                );
              }
            } else {
              const created = await createContactAction(values);
              if (created.is_locked) {
                setUnlockedContactIds((prev) => new Set(prev).add(created.id));
              }
              setActiveContactId(created.id);
              setMobileShowStream(true);
            }
          }}
        />
      )}

      {contextMenuContact && (
        <ContactQuickActionsModal
          contact={contextMenuContact}
          isUnlocked={unlockedContactIds.has(contextMenuContact.id)}
          hasPinConfigured={securityStatus.hasPin}
          biometricSupported={securityStatus.biometricSupported}
          onClose={() => setContextMenuContact(null)}
          onTogglePin={(target) => {
            void updateContactAction(target.id, {
              is_pinned: !target.is_pinned,
            });
          }}
          onEdit={(target) => {
            setContactModalState({ open: true, editing: target });
          }}
          onToggleLock={(target, nextLocked) => {
            void updateContactAction(target.id, { is_locked: nextLocked });
            if (!nextLocked) {
              setUnlockedContactIds((prev) => {
                const next = new Set(prev);
                next.delete(target.id);
                return next;
              });
            }
          }}
          onRelockSession={(target) => {
            setUnlockedContactIds((prev) => {
              const next = new Set(prev);
              next.delete(target.id);
              return next;
            });
          }}
          onRequirePinSetup={() => setSecurityModalOpen(true)}
          onDelete={(target) => setDeletingContact(target)}
          onMarkUnlocked={(contactId) => {
            setUnlockedContactIds((prev) => new Set(prev).add(contactId));
          }}
        />
      )}

      {deletingContact && (
        <DeleteContactModal
          contact={deletingContact}
          biometricSupported={securityStatus.biometricSupported}
          onClose={() => setDeletingContact(null)}
          onConfirmDelete={async () => {
            const deletedId = deletingContact.id;
            await deleteContactAction(deletedId);
            if (activeContactId === deletedId) {
              setActiveContactId(null);
              setMobileShowStream(false);
            }
          }}
        />
      )}

      {forwardingMessage && (
        <ForwardMessageModal
          message={forwardingMessage}
          contacts={contacts}
          onClose={() => setForwardingMessage(null)}
          onForwardTo={async (targetId) => {
            await forwardMessageAction(forwardingMessage, targetId);
            const target = contacts.find((c) => c.id === targetId);
            setBannerNotice({
              kind: 'info',
              text: `Pesan diteruskan ke "${target?.name ?? 'kontak tujuan'}".`,
            });
          }}
        />
      )}

      {securityModalOpen && (
        <SecuritySettingsModal
          status={securityStatus}
          updaterStatus={updaterStatus}
          onUpdaterChange={(next) => setUpdaterStatus(next)}
          onClose={() => setSecurityModalOpen(false)}
          onRefreshStatus={async () => {
            await refreshSecurityStatus();
          }}
          onLockAppNow={() => {
            setUnlockedContactIds(new Set());
            setAppLocked(true);
          }}
        />
      )}

      {todoModalState.open && activeContact && (
        <TodoListComposerModal
          initialMessage={todoModalState.editing}
          defaultPriority={todoModalState.defaultPriority}
          onClose={() =>
            setTodoModalState({
              open: false,
              editing: null,
              defaultPriority: false,
            })
          }
          onSubmit={async (values) => {
            if (todoModalState.editing) {
              await editTodoListAction(todoModalState.editing, values);
            } else {
              await sendTodoListAction({
                contactId: activeContact.id,
                title: values.title,
                items: values.items,
                isPriority: values.isPriority,
                replyToId: replyingTo?.id ?? null,
              });
              setReplyingTo(null);
              window.setTimeout(() => {
                streamEndRef.current?.scrollIntoView({ behavior: 'smooth' });
              }, 40);
            }
          }}
        />
      )}
    </div>
  );
}
