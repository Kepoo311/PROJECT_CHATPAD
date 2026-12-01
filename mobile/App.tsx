import 'expo-sqlite/localStorage/install';
import {
  DEFAULT_CONTACT_NAME,
  QUICK_COMMANDS,
  applyQuickCommand,
  buildContactSummaries,
  filterMessages,
  formatMessageForEdit,
  formatMessagePreview,
  type LocalContact,
  type LocalMessage,
  type MessageFilter,
  type QuickCommand,
} from '@chatpad/shared';
import * as Haptics from 'expo-haptics';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import {
  AlertCircle,
  ChevronLeft,
  CornerUpLeft,
  Fingerprint,
  ListChecks,
  Lock,
  LockOpen,
  Moon,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Send,
  Shield,
  Sun,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  FlatList,
  Image,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import {
  KeyboardProvider,
  useKeyboardContext,
  useResizeMode,
} from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  Extrapolation,
  ReduceMotion,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import {
  InteractiveButton,
  InteractiveContactRow,
  SpinningSyncButton,
  useAppReducedMotion,
} from './src/components/interactive-pressable';
import { MessageCard } from './src/components/message-card';
import {
  ContactContextMenuSheet,
  ContactFormModal,
  DeleteContactModal,
  ForwardMessageModal,
  MessageContextMenuSheet,
  SecuritySettingsModal,
  TodoListComposerModal,
} from './src/components/modals';
import {
  applyMobileOtaReload,
  checkAndFetchMobileOta,
} from './src/lib/ota-updater';
import {
  getMobileSecurityStatus,
  promptMobileBiometric,
  useLockedScreenCaptureGuard,
  verifyMobileMasterPin,
  type MobileSecurityStatus,
} from './src/lib/security-vault';
import {
  getOutboxCount,
  readAllLocalContacts,
  readAllLocalMessages,
  subscribeDbChanges,
} from './src/lib/sqlite-db';
import {
  createMobileContact,
  deleteMobileContact,
  editMobileMessage,
  editMobileTodoList,
  ensureMobileQuickInbox,
  forwardMobileMessage,
  sendMobileMessage,
  sendMobileTodoList,
  setAllMobileTodoItems,
  softDeleteMobileMessage,
  startMobileRealtimeListeners,
  syncMobileWithRemote,
  toggleMobileMessagePin,
  toggleMobileTodoItem,
  updateMobileContact,
  type MobileConnectionState,
} from './src/lib/sync-engine';
import { useChatPadTheme } from './src/theme/tokens';

const FILTER_TABS: readonly { id: MessageFilter; label: string }[] = [
  { id: 'all', label: 'Semua' },
  { id: 'todo_active', label: 'To-Do Aktif' },
  { id: 'todo_completed', label: 'Selesai' },
  { id: 'idea', label: 'Ide' },
  { id: 'code', label: 'Kode' },
  { id: 'link', label: 'Link' },
] as const;

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function ChatPadSplashLoader({
  stepText,
  isDark,
  bgCanvas,
  inkPrimary,
  inkSecondary,
  accentPrimary,
  borderDefault,
}: {
  stepText: string;
  isDark: boolean;
  bgCanvas: string;
  inkPrimary: string;
  inkSecondary: string;
  accentPrimary: string;
  borderDefault: string;
}) {
  const pulse = useSharedValue(0.96);
  const barProgress = useSharedValue(0);

  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
    pulse.set(
      withRepeat(
        withSequence(
          withTiming(1.02, {
            duration: 900,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
          withTiming(0.97, {
            duration: 900,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        ),
        -1,
        true,
      ),
    );
    barProgress.set(
      withRepeat(
        withTiming(1, {
          duration: 1150,
          easing: Easing.bezier(0.4, 0, 0.2, 1),
          reduceMotion: ReduceMotion.Never,
        }),
        -1,
        false,
      ),
    );
  }, [barProgress, pulse]);

  const logoAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.get() }],
  }));

  const barAnimStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(barProgress.get(), [0, 1], [-120, 180]),
      },
    ],
  }));

  return (
    <SafeAreaView
      style={[
        styles.splashScreenRoot,
        { backgroundColor: isDark ? '#0B172A' : bgCanvas },
      ]}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.splashCenterContent}>
        <Animated.View style={[styles.splashLogoWrap, logoAnimStyle]}>
          <Image
            source={require('./assets/brand-logo.png')}
            style={styles.splashLogoImg}
          />
        </Animated.View>

        <Text style={[styles.splashBrandTitle, { color: inkPrimary }]}>
          ChatPad
        </Text>
        <Text style={[styles.splashSubtitle, { color: inkSecondary }]}>
          Catatan Aliran Pribadi Lintas Perangkat
        </Text>

        <View
          style={[
            styles.splashTrack,
            { backgroundColor: borderDefault },
          ]}
        >
          <Animated.View
            style={[
              styles.splashTrackBar,
              { backgroundColor: accentPrimary },
              barAnimStyle,
            ]}
          />
        </View>

        <Text style={[styles.splashStepText, { color: inkSecondary }]}>
          {stepText}
        </Text>
      </View>
    </SafeAreaView>
  );
}

function ChatPadMobileWorkspace() {
  useResizeMode();
  const { palette, toggleTheme } = useChatPadTheme();
  const { width: windowWidth } = useWindowDimensions();
  const safeInsets = useSafeAreaInsets();
  const { reanimated: keyboardAnim } = useKeyboardContext();
  const reducedMotion = useAppReducedMotion();

  // Security states
  const [securityStatus, setSecurityStatus] = useState<MobileSecurityStatus>({
    hasPin: false,
    appLockEnabled: false,
    biometricAvailable: false,
    secureHardwareBacked: Platform.OS !== 'web',
  });
  const [securityReady, setSecurityReady] = useState(false);
  const [appLocked, setAppLocked] = useState(false);
  const [appPinInput, setAppPinInput] = useState('');
  const [appPinError, setAppPinError] = useState('');

  const [unlockedContactIds, setUnlockedContactIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [roomPinInput, setRoomPinInput] = useState('');
  const [roomPinError, setRoomPinError] = useState('');

  // Navigation: Opens into Contacts directory first ('contacts' -> progress = 0)
  const [screen, setScreen] = useState<'chat' | 'contacts'>('contacts');
  const screenProgress = useSharedValue(0);
  const [activeContactId, setActiveContactId] = useState<string | null>(null);

  // Offline SQLite + Supabase Sync states
  const [contacts, setContacts] = useState<LocalContact[]>([]);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [outboxCount, setOutboxCount] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);
  const [syncingManual, setSyncingManual] = useState(false);
  const [connectionState, setConnectionState] =
    useState<MobileConnectionState>('connecting');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<{
    kind: 'error' | 'info';
    text: string;
  } | null>(null);

  // Filters, Search & Composer states
  const [contactQuery, setContactQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<MessageFilter>('all');
  const [showMessageSearch, setShowMessageSearch] = useState(false);
  const [messageQuery, setMessageQuery] = useState('');

  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<LocalMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<LocalMessage | null>(
    null,
  );
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  // Modals & Action Sheets
  const [contextMenuMsg, setContextMenuMsg] = useState<LocalMessage | null>(
    null,
  );
  const [contextMenuContact, setContextMenuContact] =
    useState<LocalContact | null>(null);
  const [todoModalState, setTodoModalState] = useState<{
    open: boolean;
    editing: LocalMessage | null;
    defaultPriority: boolean;
  }>({ open: false, editing: null, defaultPriority: false });
  const [contactModalState, setContactModalState] = useState<{
    open: boolean;
    editing: LocalContact | null;
  }>({ open: false, editing: null });
  const [deletingContact, setDeletingContact] = useState<LocalContact | null>(
    null,
  );
  const [forwardingMessage, setForwardingMessage] =
    useState<LocalMessage | null>(null);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [otaUpdateReady, setOtaUpdateReady] = useState(false);
  const [bootStepText, setBootStepText] = useState(
    'Memeriksa brankas keamanan...',
  );

  const anyModalOpen = Boolean(
    todoModalState.open ||
      contactModalState.open ||
      securityModalOpen ||
      deletingContact ||
      contextMenuMsg ||
      contextMenuContact ||
      forwardingMessage,
  );

  const flatListRef = useRef<FlatList<LocalMessage> | null>(null);
  const composerInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (screen === 'chat' && !anyModalOpen && !appLocked) {
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 60);
      }
    });
    return () => sub.remove();
  }, [anyModalOpen, appLocked, screen]);

  // Smooth UI-thread screen transition helper
  const navigateToScreen = useCallback(
    (target: 'chat' | 'contacts') => {
      Keyboard.dismiss();
      setScreen(target);
      const toVal = target === 'chat' ? 1 : 0;
      if (reducedMotion) {
        screenProgress.set(
          withTiming(toVal, {
            duration: 180,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      } else {
        screenProgress.set(
          withSpring(toVal, {
            duration: 290,
            dampingRatio: 0.94,
            overshootClamping: true,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
    },
    [reducedMotion, screenProgress],
  );

  // Android Hardware Back Button -> smooth slide back to Contacts (or cancel active edit/reply)
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (editingMessage) {
        setEditingMessage(null);
        setDraft('');
        return true;
      }
      if (replyingTo) {
        setReplyingTo(null);
        return true;
      }
      if (showMessageSearch) {
        setShowMessageSearch(false);
        setMessageQuery('');
        return true;
      }
      if (screen === 'chat') {
        navigateToScreen('contacts');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [
    editingMessage,
    navigateToScreen,
    replyingTo,
    screen,
    showMessageSearch,
  ]);

  // Interactive Left-Edge Swipe-Back Gesture on Chat Screen -> Contacts
  const commitBackToContacts = useCallback(() => {
    Keyboard.dismiss();
    setScreen('contacts');
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, []);

  const edgeSwipeBackGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!reducedMotion && screen === 'chat')
        .hitSlop({ left: 0, width: 26 })
        .activeOffsetX([14, 999])
        .failOffsetY([-14, 14])
        .onUpdate((e) => {
          const safeWidth = Math.max(windowWidth, 320);
          const dragRatio = Math.max(0, Math.min(1, e.translationX / safeWidth));
          screenProgress.set(1 - dragRatio);
        })
        .onEnd((e) => {
          const safeWidth = Math.max(windowWidth, 320);
          const shouldClose =
            e.translationX > safeWidth * 0.32 || e.velocityX > 520;
          if (shouldClose) {
            screenProgress.set(
              withSpring(0, {
                duration: 260,
                dampingRatio: 0.92,
                velocity: -e.velocityX / safeWidth,
                overshootClamping: true,
                reduceMotion: ReduceMotion.Never,
              }),
            );
            scheduleOnRN(commitBackToContacts);
          } else {
            screenProgress.set(
              withSpring(1, {
                duration: 260,
                dampingRatio: 0.92,
                velocity: -e.velocityX / safeWidth,
                overshootClamping: true,
                reduceMotion: ReduceMotion.Never,
              }),
            );
          }
        }),
    [
      commitBackToContacts,
      reducedMotion,
      screen,
      screenProgress,
      windowWidth,
    ],
  );

  const contactsLayerAnimatedStyle = useAnimatedStyle(() => {
    const p = screenProgress.get();
    return {
      opacity: interpolate(p, [0, 1], [1, 0.7], Extrapolation.CLAMP),
      transform: [
        {
          translateX: reducedMotion
            ? 0
            : interpolate(
              p,
              [0, 1],
              [0, -windowWidth * 0.24],
              Extrapolation.CLAMP,
            ),
        },
      ],
    };
  });

  const chatLayerAnimatedStyle = useAnimatedStyle(() => {
    const p = screenProgress.get();
    return {
      opacity: reducedMotion ? p : 1,
      transform: [
        {
          translateX: reducedMotion
            ? 0
            : interpolate(p, [0, 1], [windowWidth, 0], Extrapolation.CLAMP),
        },
      ],
    };
  });

  const appLockKeyboardStyle = useAnimatedStyle(() => {
    const kbHeight = Math.max(0, -keyboardAnim.height.value);
    return {
      paddingBottom: Math.max(0, kbHeight - safeInsets.bottom),
    };
  });

  const contactsKeyboardSpacerStyle = useAnimatedStyle(() => {
    if (screen !== 'contacts' || anyModalOpen) {
      return { height: 0 };
    }
    const kbHeight = Math.max(0, -keyboardAnim.height.value);
    return {
      height: Math.max(0, kbHeight - safeInsets.bottom),
    };
  });

  const chatKeyboardPaddingStyle = useAnimatedStyle(() => {
    if (screen !== 'chat' || anyModalOpen) {
      return { paddingBottom: 0 };
    }
    const kbHeight = Math.max(0, -keyboardAnim.height.value);
    return {
      paddingBottom: Math.max(0, kbHeight - safeInsets.bottom),
    };
  });

  const reloadFromSqlite = useCallback(async () => {
    const [localContacts, localMessages, pendingCount] = await Promise.all([
      readAllLocalContacts(),
      readAllLocalMessages(),
      getOutboxCount(),
    ]);
    setContacts(localContacts);
    setMessages(localMessages);
    setOutboxCount(pendingCount);
  }, []);

  const refreshSecurityStatus = useCallback(async () => {
    const status = await getMobileSecurityStatus();
    setSecurityStatus(status);
    return status;
  }, []);

  // Boot SQLite, Security, Remote Sync & Realtime
  useEffect(() => {
    let mounted = true;
    const unsubDb = subscribeDbChanges(() => {
      if (mounted) void reloadFromSqlite();
    });

    void (async () => {
      const minSplashHold = new Promise((r) => setTimeout(r, 520));
      const sec = await refreshSecurityStatus();
      if (!mounted) return;
      if (sec.appLockEnabled && sec.hasPin) {
        setAppLocked(true);
        if (sec.biometricAvailable) {
          void promptMobileBiometric('Buka kunci ChatPad').then((res) => {
            if (mounted && res.ok) setAppLocked(false);
          });
        }
      }
      setSecurityReady(true);

      try {
        setBootStepText('Memuat database SQLite lokal...');
        await ensureMobileQuickInbox();
        await reloadFromSqlite();
        setBootStepText('Menyiapkan ruang catatan...');
        await minSplashHold;
        if (mounted) {
          setInitialLoading(false);
          void SplashScreen.hideAsync().catch(() => undefined);
        }

        await syncMobileWithRemote();
        if (mounted) {
          setSyncError(null);
          setConnectionState('online');
        }

        void checkAndFetchMobileOta().then((otaRes) => {
          if (mounted && otaRes.status === 'ready') {
            setOtaUpdateReady(true);
          }
        });
      } catch (err) {
        if (mounted) {
          setInitialLoading(false);
          setConnectionState('error');
          setSyncError(
            err instanceof Error
              ? err.message
              : 'Gagal menyinkronkan data dari server.',
          );
        }
      }
    })();

    const stopRealtime = startMobileRealtimeListeners((state, errMsg) => {
      if (!mounted) return;
      setConnectionState(state);
      if (errMsg) setSyncError(errMsg);
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void checkAndFetchMobileOta().then((otaRes) => {
          if (mounted && otaRes.status === 'ready') {
            setOtaUpdateReady(true);
          }
        });
        void syncMobileWithRemote()
          .then(() => {
            if (mounted) {
              setSyncError(null);
              setConnectionState('online');
            }
          })
          .catch(() => { });
      }
    });

    return () => {
      mounted = false;
      unsubDb();
      stopRealtime();
      appStateSub.remove();
    };
  }, [refreshSecurityStatus, reloadFromSqlite]);

  const contactSummaries = useMemo(
    () => buildContactSummaries(contacts, messages),
    [contacts, messages],
  );

  const activeSummary = useMemo(() => {
    if (contactSummaries.length === 0) return null;
    if (activeContactId) {
      const match = contactSummaries.find((c) => c.id === activeContactId);
      if (match) return match;
    }
    return (
      contactSummaries.find((c) => c.name === DEFAULT_CONTACT_NAME) ??
      contactSummaries[0]
    );
  }, [activeContactId, contactSummaries]);

  const activeLocalContact = useMemo(
    () => contacts.find((c) => c.id === activeSummary?.id) ?? null,
    [contacts, activeSummary?.id],
  );

  // Screen capture protection whenever App Lock is shown OR viewing a locked room
  useLockedScreenCaptureGuard(
    appLocked || Boolean(activeSummary?.is_locked && screen === 'chat'),
  );

  const isRoomLocked = Boolean(
    activeSummary?.is_locked && !unlockedContactIds.has(activeSummary.id),
  );

  const filteredContacts = useMemo(() => {
    const q = contactQuery.trim().toLowerCase();
    if (!q) return contactSummaries;
    return contactSummaries.filter((c) => c.name.toLowerCase().includes(q));
  }, [contactSummaries, contactQuery]);

  const roomMessages = useMemo(() => {
    if (!activeSummary) return [];
    return messages
      .filter(
        (m) => m.contact_id === activeSummary.id && m.deleted_at === null,
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }, [messages, activeSummary]);

  const visibleMessages = useMemo(
    () =>
      filterMessages(
        roomMessages,
        activeFilter,
        messageQuery,
      ) as LocalMessage[],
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

  const activeDraftCommand = useMemo<QuickCommand | null>(() => {
    const trimmed = draft.trimStart();
    if (/^\/todo\s*\[!\]/i.test(trimmed)) return '/todo [!]';
    if (/^\/todo(?:\s|$)/i.test(trimmed)) return '/todo';
    if (/^\/ide(?:\s|$)/i.test(trimmed)) return '/ide';
    if (/^\/code(?:\s|$)/i.test(trimmed)) return '/code';
    return null;
  }, [draft]);

  // Guaranteed visible spin (min 650ms) so fast syncs still show responsive rotation
  const handleManualSync = async () => {
    if (syncingManual) return;
    setSyncingManual(true);
    setSyncError(null);
    const minSpinDelay = new Promise((resolve) => setTimeout(resolve, 650));
    try {
      await Promise.all([
        syncMobileWithRemote(),
        minSpinDelay,
        checkAndFetchMobileOta().then((otaRes) => {
          if (otaRes.status === 'ready') {
            setOtaUpdateReady(true);
          }
        }),
      ]);
      setConnectionState('online');
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
      }
    } catch (err) {
      await minSpinDelay;
      setConnectionState('error');
      setSyncError(
        err instanceof Error ? err.message : 'Sinkronisasi gagal dijalankan.',
      );
    } finally {
      setSyncingManual(false);
    }
  };

  const jumpToMessage = useCallback(
    (messageId: string) => {
      if (activeFilter !== 'all' || messageQuery) {
        setActiveFilter('all');
        setMessageQuery('');
      }
      setTimeout(() => {
        const index = visibleMessages.findIndex((m) => m.id === messageId);
        if (index >= 0) {
          flatListRef.current?.scrollToIndex({
            index,
            animated: true,
            viewPosition: 0.5,
          });
        }
        setHighlightedMsgId(messageId);
        setTimeout(() => {
          setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
        }, 2000);
      }, 80);
    },
    [activeFilter, messageQuery, visibleMessages],
  );

  const handleQuickCommandPress = (cmd: QuickCommand) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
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
    composerInputRef.current?.focus();
  };

  const handleSendOrSave = async () => {
    if (!activeSummary || isRoomLocked) return;
    const trimmed = draft.trim();
    if (!trimmed) return;

    setBannerNotice(null);
    try {
      if (editingMessage) {
        await editMobileMessage(editingMessage, draft);
        setEditingMessage(null);
        setDraft('');
      } else {
        await sendMobileMessage({
          contactId: activeSummary.id,
          rawInput: draft,
          replyToId: replyingTo?.id ?? null,
        });
        setDraft('');
        setReplyingTo(null);
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 60);
      }
      if (Platform.OS !== 'web') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
    } catch (err) {
      setBannerNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim catatan.',
      });
    }
  };

  // ============================================================================
  // Loading & App Lock Screens
  // ============================================================================

  if (!securityReady || initialLoading) {
    return (
      <ChatPadSplashLoader
        stepText={bootStepText}
        isDark={palette.isDark}
        bgCanvas={palette.bgCanvas}
        inkPrimary={palette.inkPrimary}
        inkSecondary={palette.inkSecondary}
        accentPrimary={palette.accentPrimary}
        borderDefault={palette.borderDefault}
      />
    );
  }

  if (appLocked) {
    return (
      <SafeAreaView
        style={[styles.rootContainer, { backgroundColor: palette.bgCanvas }]}
      >
        <StatusBar style={palette.isDark ? 'light' : 'dark'} />
        <View
          style={[
            styles.topBar,
            {
              backgroundColor: palette.bgSidebar,
              borderBottomColor: palette.borderDefault,
            },
          ]}
        >
          <View style={styles.brandRow}>
            <Image
              source={require('./assets/brand-logo.png')}
              style={styles.brandLogoImg}
            />
            <Text style={[styles.appBrandTitle, { color: palette.inkPrimary }]}>
              ChatPad Mobile
            </Text>
          </View>
          <InteractiveButton
            isDark={palette.isDark}
            onPress={toggleTheme}
            accessibilityLabel="Ubah tema"
            style={[
              styles.iconSquareBtn,
              {
                backgroundColor: palette.bgSurface,
                borderColor: palette.borderDefault,
              },
            ]}
          >
            {palette.isDark ? (
              <Sun size={18} color={palette.inkPrimary} />
            ) : (
              <Moon size={18} color={palette.inkPrimary} />
            )}
          </InteractiveButton>
        </View>

        <Animated.View style={[styles.centeredScreen, appLockKeyboardStyle]}>
          <View
            style={[
              styles.lockCard,
                {
                  backgroundColor: palette.bgSurface,
                  borderColor: palette.borderDefault,
                },
              ]}
            >
              <View style={styles.lockCardHeader}>
                <View
                  style={[
                    styles.lockBadgeCircle,
                    { backgroundColor: palette.accentSoft },
                  ]}
                >
                  <Lock size={20} color={palette.accentInk} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.lockTitle, { color: palette.inkPrimary }]}>
                    ChatPad Terkunci
                  </Text>
                  <Text style={{ fontSize: 12, color: palette.inkSecondary }}>
                    Verifikasi sidik jari / wajah atau Master PIN
                  </Text>
                </View>
              </View>

              {securityStatus.biometricAvailable ? (
                <InteractiveButton
                  isDark={palette.isDark}
                  scaleTo={0.98}
                  onPress={() => {
                    void (async () => {
                      setAppPinError('');
                      const res = await promptMobileBiometric(
                        'Buka kunci aplikasi ChatPad',
                      );
                      if (res.ok) {
                        setAppLocked(false);
                        setAppPinInput('');
                      } else {
                        setAppPinError(res.error ?? 'Gunakan Master PIN.');
                      }
                    })();
                  }}
                  style={[
                    styles.biometricBtn,
                    {
                      backgroundColor: palette.accentSoft,
                      borderColor: palette.todoCardBorder,
                    },
                  ]}
                >
                  <Fingerprint size={18} color={palette.accentInk} />
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: '700',
                      color: palette.accentInk,
                    }}
                  >
                    Gunakan Biometrik
                  </Text>
                </InteractiveButton>
              ) : null}

              <View style={{ gap: 6 }}>
                <Text style={[styles.inputLabel, { color: palette.inkPrimary }]}>
                  Master PIN
                </Text>
                <TextInput
                  value={appPinInput}
                  onChangeText={setAppPinInput}
                  secureTextEntry
                  keyboardType="number-pad"
                  placeholder="Masukkan 4-8 angka PIN"
                  placeholderTextColor={palette.inkSecondary}
                  style={[
                    styles.pinInput,
                    {
                      backgroundColor: palette.bgCanvas,
                      borderColor: palette.borderDefault,
                      color: palette.inkPrimary,
                    },
                  ]}
                />
              </View>

              {appPinError ? (
                <Text style={{ fontSize: 12, color: palette.urgentInk }}>
                  {appPinError}
                </Text>
              ) : null}

              <InteractiveButton
                isDark={palette.isDark}
                scaleTo={0.98}
                onPress={() => {
                  void (async () => {
                    setAppPinError('');
                    const check = await verifyMobileMasterPin(appPinInput);
                    if (!check.ok) {
                      setAppPinError(check.error ?? 'Master PIN salah.');
                      return;
                    }
                    Keyboard.dismiss();
                    setAppLocked(false);
                    setAppPinInput('');
                  })();
                }}
                style={[
                  styles.unlockPrimaryBtn,
                  { backgroundColor: palette.accentPrimary },
                ]}
              >
                <Text style={styles.unlockPrimaryBtnText}>Buka ChatPad</Text>
              </InteractiveButton>
          </View>
        </Animated.View>
      </SafeAreaView>
    );
  }

  // ============================================================================
  // Main Workspace: Dual-Layer Smooth Slide (Contacts Pane <-> Chat-First Pane)
  // ============================================================================

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.rootContainer, { backgroundColor: palette.bgCanvas }]}
    >
      <StatusBar style={palette.isDark ? 'light' : 'dark'} />

      {otaUpdateReady ? (
        <View
          style={[
            styles.otaReadyBanner,
            {
              backgroundColor: palette.accentSoft,
              borderBottomColor: palette.accentPrimary,
            },
          ]}
        >
          <Text
            style={{
              flex: 1,
              fontSize: 12,
              fontWeight: '700',
              color: palette.accentInk,
            }}
          >
            Pembaruan OTA tersedia dan siap dipasang.
          </Text>
          <InteractiveButton
            isDark={palette.isDark}
            scaleTo={0.94}
            onPress={() => void applyMobileOtaReload()}
            style={[
              styles.otaReloadBtn,
              { backgroundColor: palette.accentPrimary },
            ]}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#ffffff' }}>
              Muat Ulang
            </Text>
          </InteractiveButton>
        </View>
      ) : null}

      <View style={styles.stageContainer}>
        {/* LAYER 1: Contacts / Rooms Directory Pane (Always mounted underneath for 60/120fps slide) */}
        <Animated.View
          pointerEvents={screen === 'contacts' ? 'auto' : 'none'}
          style={[
            styles.stageLayer,
            { backgroundColor: palette.bgCanvas },
            contactsLayerAnimatedStyle,
          ]}
        >
          <View
            style={[
              styles.topBar,
              {
                backgroundColor: palette.bgSidebar,
                borderBottomColor: palette.borderDefault,
              },
            ]}
          >
            <View style={styles.brandRow}>
              <Image
                source={require('./assets/brand-logo.png')}
                style={styles.brandLogoImg}
              />
              <Text
                style={[styles.appBrandTitle, { color: palette.inkPrimary }]}
              >
                ChatPad
              </Text>
              <View
                style={[
                  styles.syncChip,
                  {
                    backgroundColor: syncingManual
                      ? palette.accentSoft
                      : connectionState === 'online'
                        ? palette.accentSoft
                        : connectionState === 'error'
                          ? palette.urgentBg
                          : palette.bgSurface,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color: syncingManual
                      ? palette.accentInk
                      : connectionState === 'online'
                        ? palette.accentInk
                        : connectionState === 'error'
                          ? palette.urgentInk
                          : palette.inkSecondary,
                  }}
                >
                  {syncingManual
                    ? 'Menyinkronkan...'
                    : connectionState === 'online'
                      ? 'Tersinkron'
                      : connectionState === 'offline'
                        ? `Offline${outboxCount > 0 ? ` (${outboxCount})` : ''}`
                        : connectionState === 'error'
                          ? 'Gangguan'
                          : 'Menyambungkan'}
                </Text>
              </View>
            </View>

            <View style={styles.topActionsRow}>
              <SpinningSyncButton
                syncing={syncingManual}
                onPress={() => void handleManualSync()}
                palette={palette}
              />

              <InteractiveButton
                isDark={palette.isDark}
                onPress={() => setSecurityModalOpen(true)}
                accessibilityLabel="Pengaturan keamanan"
                style={[
                  styles.iconSquareBtn,
                  {
                    backgroundColor: palette.bgSurface,
                    borderColor: palette.borderDefault,
                  },
                ]}
                hoverStyle={{ borderColor: palette.accentPrimary }}
              >
                <Shield size={17} color={palette.inkPrimary} />
              </InteractiveButton>

              <InteractiveButton
                isDark={palette.isDark}
                onPress={toggleTheme}
                accessibilityLabel="Ganti tema terang atau gelap"
                style={[
                  styles.iconSquareBtn,
                  {
                    backgroundColor: palette.bgSurface,
                    borderColor: palette.borderDefault,
                  },
                ]}
                hoverStyle={{ borderColor: palette.accentPrimary }}
              >
                {palette.isDark ? (
                  <Sun size={17} color={palette.inkPrimary} />
                ) : (
                  <Moon size={17} color={palette.inkPrimary} />
                )}
              </InteractiveButton>
            </View>
          </View>

          {/* Search & New Contact Header */}
          <View
            style={[
              styles.contactsSubHeader,
              {
                backgroundColor: palette.bgSidebar,
                borderBottomColor: palette.borderDefault,
              },
            ]}
          >
            <View
              style={[
                styles.searchFieldWrap,
                {
                  backgroundColor: palette.bgSurface,
                  borderColor: palette.borderDefault,
                },
              ]}
            >
              <Search size={16} color={palette.inkSecondary} />
              <TextInput
                value={contactQuery}
                onChangeText={setContactQuery}
                placeholder="Cari ruang catatan..."
                placeholderTextColor={palette.inkSecondary}
                style={[
                  styles.searchFieldInput,
                  { color: palette.inkPrimary },
                ]}
              />
            </View>

            <InteractiveButton
              isDark={palette.isDark}
              onPress={() =>
                setContactModalState({ open: true, editing: null })
              }
              style={[
                styles.newContactBtn,
                { backgroundColor: palette.accentPrimary },
              ]}
            >
              <Plus size={16} color="#ffffff" />
              <Text style={styles.newContactBtnText}>Baru</Text>
            </InteractiveButton>
          </View>

          {/* Contacts FlatList */}
          <FlatList
            data={filteredContacts}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.contactsListContent}
            ListFooterComponent={
              <Animated.View style={contactsKeyboardSpacerStyle} />
            }
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Text style={{ fontSize: 13, color: palette.inkSecondary }}>
                  Tidak ada kontak yang sesuai pencarian.
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const isSelected = Boolean(
                activeContactId && item.id === activeContactId,
              );
              const unlocked =
                !item.is_locked || unlockedContactIds.has(item.id);
              const preview = unlocked
                ? formatMessagePreview(item.lastMessage)
                : '🔒 Kontak terkunci';

              return (
                <InteractiveContactRow
                  isSelected={isSelected}
                  palette={palette}
                  onPress={() => {
                    if (Platform.OS !== 'web') {
                      void Haptics.selectionAsync();
                    }
                    setActiveContactId(item.id);
                    setReplyingTo(null);
                    setEditingMessage(null);
                    navigateToScreen('chat');
                  }}
                  onLongPress={() => {
                    if (Platform.OS !== 'web') {
                      void Haptics.impactAsync(
                        Haptics.ImpactFeedbackStyle.Medium,
                      );
                    }
                    const target =
                      contacts.find((c) => c.id === item.id) ?? null;
                    setContextMenuContact(target);
                  }}
                  style={styles.contactRowCard}
                >
                  <View
                    style={[
                      styles.contactAvatar,
                      { backgroundColor: palette.bgSubtle },
                    ]}
                  >
                    <Text style={{ fontSize: 20 }}>{item.icon}</Text>
                  </View>

                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.contactRowTop}>
                      <View style={styles.contactNameWrap}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.contactNameText,
                            { color: palette.inkPrimary },
                          ]}
                        >
                          {item.name}
                        </Text>
                        {item.is_locked ? (
                          <Lock size={13} color={palette.inkSecondary} />
                        ) : null}
                      </View>

                      <View style={styles.contactBadgesRight}>
                        {item.is_pinned ? (
                          <Pin size={13} color={palette.inkSecondary} />
                        ) : null}
                        {item.activeTodoCount > 0 ? (
                          <View
                            style={[
                              styles.todoCountBadge,
                              { backgroundColor: palette.accentPrimary },
                            ]}
                          >
                            <Text style={styles.todoCountBadgeText}>
                              {item.activeTodoCount}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 12, color: palette.inkSecondary }}
                    >
                      {preview}
                    </Text>
                  </View>
                </InteractiveContactRow>
              );
            }}
          />
        </Animated.View>

        {/* LAYER 2: Chat-First Active Room Stream Pane (Slides smoothly over Contacts) */}
        <GestureDetector gesture={edgeSwipeBackGesture}>
          <Animated.View
            pointerEvents={screen === 'chat' ? 'auto' : 'none'}
            style={[
              styles.stageLayer,
              styles.chatLayerShadow,
              {
                backgroundColor: palette.bgCanvas,
                borderLeftColor: palette.borderDefault,
              },
              chatLayerAnimatedStyle,
            ]}
          >
            <Animated.View
              style={[styles.rootContainer, chatKeyboardPaddingStyle]}
            >
              {/* Active Room Header */}
              <View
                style={[
                  styles.topBar,
                  {
                    backgroundColor: palette.bgSurface,
                    borderBottomColor: palette.borderDefault,
                  },
                ]}
              >
                <View style={styles.roomHeaderLeft}>
                  <InteractiveButton
                    isDark={palette.isDark}
                    onPress={() => navigateToScreen('contacts')}
                    accessibilityLabel="Buka daftar kontak"
                    style={[
                      styles.backContactsBtn,
                      {
                        backgroundColor: palette.bgSubtle,
                        borderColor: palette.borderDefault,
                      },
                    ]}
                    hoverStyle={{ borderColor: palette.accentPrimary }}
                  >
                    <ChevronLeft size={18} color={palette.inkPrimary} />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: palette.inkPrimary,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {contacts.length}
                    </Text>
                  </InteractiveButton>

                  {activeSummary ? (
                    <InteractiveButton
                      isDark={palette.isDark}
                      scaleTo={0.985}
                      onPress={() => navigateToScreen('contacts')}
                      containerStyle={styles.roomTitleFlexContainer}
                      style={styles.roomTitleWrap}
                    >
                      <Text style={{ fontSize: 19 }}>{activeSummary.icon}</Text>
                      <View style={{ flex: 1 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.roomTitleText,
                              { color: palette.inkPrimary },
                            ]}
                          >
                            {activeSummary.name}
                          </Text>
                          {activeSummary.is_locked ? (
                            isRoomLocked ? (
                              <Lock size={13} color={palette.inkSecondary} />
                            ) : (
                              <LockOpen
                                size={13}
                                color={palette.accentPrimary}
                              />
                            )
                          ) : null}
                        </View>
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: 11, color: palette.inkSecondary }}
                        >
                          {syncingManual
                            ? 'Menyinkronkan...'
                            : activeSummary.activeTodoCount > 0
                              ? `${activeSummary.activeTodoCount} tugas belum selesai`
                              : connectionState === 'online'
                                ? 'Tersinkron real-time'
                                : 'Cache lokal aktif'}
                        </Text>
                      </View>
                    </InteractiveButton>
                  ) : null}
                </View>

                {activeSummary ? (
                  <View style={styles.topActionsRow}>
                    <SpinningSyncButton
                      syncing={syncingManual}
                      onPress={() => void handleManualSync()}
                      palette={palette}
                      size={16}
                    />

                    {activeSummary.is_locked && !isRoomLocked ? (
                      <InteractiveButton
                        isDark={palette.isDark}
                        onPress={() => {
                          setUnlockedContactIds((prev) => {
                            const next = new Set(prev);
                            next.delete(activeSummary.id);
                            return next;
                          });
                        }}
                        accessibilityLabel="Kunci kembali ruang ini"
                        style={[
                          styles.iconSquareBtn,
                          {
                            backgroundColor: palette.bgSubtle,
                            borderColor: palette.borderDefault,
                          },
                        ]}
                        hoverStyle={{ borderColor: palette.accentPrimary }}
                      >
                        <Lock size={16} color={palette.inkPrimary} />
                      </InteractiveButton>
                    ) : null}

                    {!isRoomLocked ? (
                      <>
                        <InteractiveButton
                          isDark={palette.isDark}
                          onPress={() => setShowMessageSearch((v) => !v)}
                          accessibilityLabel="Cari pesan"
                          style={[
                            styles.iconSquareBtn,
                            {
                              backgroundColor: showMessageSearch
                                ? palette.accentSoft
                                : palette.bgCanvas,
                              borderColor: showMessageSearch
                                ? palette.accentPrimary
                                : palette.borderDefault,
                            },
                          ]}
                          hoverStyle={{ borderColor: palette.accentPrimary }}
                        >
                          <Search size={16} color={palette.inkPrimary} />
                        </InteractiveButton>

                        <InteractiveButton
                          isDark={palette.isDark}
                          onPress={() =>
                            setContactModalState({
                              open: true,
                              editing: activeLocalContact,
                            })
                          }
                          accessibilityLabel="Edit kontak"
                          style={[
                            styles.iconSquareBtn,
                            {
                              backgroundColor: palette.bgCanvas,
                              borderColor: palette.borderDefault,
                            },
                          ]}
                          hoverStyle={{ borderColor: palette.accentPrimary }}
                        >
                          <Pencil size={16} color={palette.inkPrimary} />
                        </InteractiveButton>
                      </>
                    ) : null}

                    <InteractiveButton
                      isDark={palette.isDark}
                      onPress={() => setDeletingContact(activeLocalContact)}
                      accessibilityLabel="Hapus kontak"
                      style={[
                        styles.iconSquareBtn,
                        {
                          backgroundColor: palette.bgCanvas,
                          borderColor: palette.borderDefault,
                        },
                      ]}
                      hoverStyle={{ borderColor: palette.urgentInk }}
                    >
                      <Trash2 size={16} color={palette.urgentInk} />
                    </InteractiveButton>
                  </View>
                ) : null}
              </View>

              {/* Sync Error Banner */}
              {syncError ? (
                <View
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: palette.urgentBg,
                      borderBottomColor: palette.urgentBorder,
                    },
                  ]}
                >
                  <AlertCircle size={15} color={palette.urgentInk} />
                  <Text
                    numberOfLines={2}
                    style={{ fontSize: 12, color: palette.urgentInk, flex: 1 }}
                  >
                    {syncError}
                  </Text>
                  <InteractiveButton
                    isDark={palette.isDark}
                    onPress={() => void handleManualSync()}
                    style={[
                      styles.retrySmallBtn,
                      {
                        backgroundColor: palette.bgSurface,
                        borderColor: palette.urgentBorder,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: palette.urgentInk,
                      }}
                    >
                      Coba Lagi
                    </Text>
                  </InteractiveButton>
                </View>
              ) : null}

              {/* Transient Notice Banner */}
              {bannerNotice ? (
                <View
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor:
                        bannerNotice.kind === 'error'
                          ? palette.urgentBg
                          : palette.accentSoft,
                      borderBottomColor: palette.borderDefault,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      flex: 1,
                      color:
                        bannerNotice.kind === 'error'
                          ? palette.urgentInk
                          : palette.accentInk,
                    }}
                  >
                    {bannerNotice.text}
                  </Text>
                  <InteractiveButton
                    isDark={palette.isDark}
                    onPress={() => setBannerNotice(null)}
                    style={{
                      minWidth: 36,
                      minHeight: 36,
                      borderRadius: 8,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={15} color={palette.inkSecondary} />
                  </InteractiveButton>
                </View>
              ) : null}

              {/* Locked Contact Gate vs Unlocked Stream */}
              {isRoomLocked && activeSummary ? (
                <View style={styles.centeredScreen}>
                  <View
                    style={[
                      styles.lockCard,
                      {
                        backgroundColor: palette.bgSurface,
                        borderColor: palette.borderDefault,
                      },
                    ]}
                  >
                    <View style={styles.lockCardHeader}>
                      <View
                        style={[
                          styles.lockBadgeCircle,
                          { backgroundColor: palette.accentSoft },
                        ]}
                      >
                        <Lock size={20} color={palette.accentInk} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.lockTitle,
                            { color: palette.inkPrimary },
                          ]}
                        >
                          Ruang "{activeSummary.name}" Terkunci
                        </Text>
                        <Text
                          style={{ fontSize: 12, color: palette.inkSecondary }}
                        >
                          Screenshot dinonaktifkan untuk melindungi catatan ini
                        </Text>
                      </View>
                    </View>

                    {securityStatus.biometricAvailable ? (
                      <InteractiveButton
                        isDark={palette.isDark}
                        scaleTo={0.98}
                        onPress={() => {
                          void (async () => {
                            setRoomPinError('');
                            const res = await promptMobileBiometric(
                              `Buka ruang "${activeSummary.name}"`,
                            );
                            if (res.ok) {
                              setUnlockedContactIds((prev) =>
                                new Set(prev).add(activeSummary.id),
                              );
                              setRoomPinInput('');
                            } else {
                              setRoomPinError(
                                res.error ?? 'Gunakan Master PIN.',
                              );
                            }
                          })();
                        }}
                        style={[
                          styles.biometricBtn,
                          {
                            backgroundColor: palette.accentSoft,
                            borderColor: palette.todoCardBorder,
                          },
                        ]}
                      >
                        <Fingerprint size={18} color={palette.accentInk} />
                        <Text
                          style={{
                            fontSize: 14,
                            fontWeight: '700',
                            color: palette.accentInk,
                          }}
                        >
                          Buka dengan Sidik Jari / Wajah
                        </Text>
                      </InteractiveButton>
                    ) : null}

                    <View style={{ gap: 6 }}>
                      <Text
                        style={[
                          styles.inputLabel,
                          { color: palette.inkPrimary },
                        ]}
                      >
                        Master PIN
                      </Text>
                      <TextInput
                        value={roomPinInput}
                        onChangeText={setRoomPinInput}
                        secureTextEntry
                        keyboardType="number-pad"
                        placeholder="Masukkan Master PIN"
                        placeholderTextColor={palette.inkSecondary}
                        style={[
                          styles.pinInput,
                          {
                            backgroundColor: palette.bgCanvas,
                            borderColor: palette.borderDefault,
                            color: palette.inkPrimary,
                          },
                        ]}
                      />
                    </View>

                    {roomPinError ? (
                      <Text style={{ fontSize: 12, color: palette.urgentInk }}>
                        {roomPinError}
                      </Text>
                    ) : null}

                    <InteractiveButton
                      isDark={palette.isDark}
                      scaleTo={0.98}
                      onPress={() => {
                        void (async () => {
                          setRoomPinError('');
                          const check =
                            await verifyMobileMasterPin(roomPinInput);
                          if (!check.ok) {
                            setRoomPinError(check.error ?? 'Master PIN salah.');
                            return;
                          }
                          setUnlockedContactIds((prev) =>
                            new Set(prev).add(activeSummary.id),
                          );
                          setRoomPinInput('');
                        })();
                      }}
                      style={[
                        styles.unlockPrimaryBtn,
                        { backgroundColor: palette.accentPrimary },
                      ]}
                    >
                      <Text style={styles.unlockPrimaryBtnText}>
                        Buka Ruang Catatan
                      </Text>
                    </InteractiveButton>
                  </View>
                </View>
              ) : (
                <>
                  {/* Category Filter Strip + Optional Search Input */}
                  <View
                    style={[
                      styles.filterStripWrap,
                      {
                        backgroundColor: palette.bgSidebar,
                        borderBottomColor: palette.borderDefault,
                      },
                    ]}
                  >
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.filterTabsRow}
                    >
                      {FILTER_TABS.map((tab) => {
                        const selected = activeFilter === tab.id;
                        return (
                          <InteractiveButton
                            key={tab.id}
                            isDark={palette.isDark}
                            accessibilityRole="tab"
                            accessibilityState={{ selected }}
                            onPress={() => {
                              if (Platform.OS !== 'web') {
                                void Haptics.selectionAsync();
                              }
                              setActiveFilter(tab.id);
                            }}
                            style={[
                              styles.filterChip,
                              {
                                backgroundColor: selected
                                  ? palette.accentPrimary
                                  : palette.bgSurface,
                                borderColor: selected
                                  ? palette.accentPrimary
                                  : palette.borderDefault,
                              },
                            ]}
                            hoverStyle={{
                              borderColor: palette.accentPrimary,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '700',
                                color: selected
                                  ? '#ffffff'
                                  : palette.inkSecondary,
                              }}
                            >
                              {tab.label}
                            </Text>
                          </InteractiveButton>
                        );
                      })}
                    </ScrollView>

                    {showMessageSearch ? (
                      <View style={styles.inlineSearchRow}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '600',
                            color: palette.inkSecondary,
                          }}
                        >
                          Cari:
                        </Text>
                        <TextInput
                          value={messageQuery}
                          onChangeText={setMessageQuery}
                          placeholder="Kata kunci catatan..."
                          placeholderTextColor={palette.inkSecondary}
                          autoFocus
                          style={[
                            styles.inlineSearchInput,
                            {
                              backgroundColor: palette.bgSurface,
                              borderColor: palette.borderDefault,
                              color: palette.inkPrimary,
                            },
                          ]}
                        />
                        {messageQuery ? (
                          <InteractiveButton
                            isDark={palette.isDark}
                            onPress={() => setMessageQuery('')}
                            style={styles.clearSearchBtn}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '600',
                                color: palette.accentPrimary,
                              }}
                            >
                              Reset
                            </Text>
                          </InteractiveButton>
                        ) : null}
                      </View>
                    ) : null}
                  </View>

                  {/* Pinned Messages Strip (Max 3) */}
                  {pinnedMessages.length > 0 ? (
                    <View
                      style={[
                        styles.pinnedStrip,
                        {
                          backgroundColor: palette.bgSurface,
                          borderBottomColor: palette.borderDefault,
                        },
                      ]}
                    >
                      <View style={styles.pinnedStripHeader}>
                        <Pin size={12} color={palette.inkSecondary} />
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: palette.inkSecondary,
                          }}
                        >
                          Disematkan ({pinnedMessages.length}/3)
                        </Text>
                      </View>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8 }}
                      >
                        {pinnedMessages.map((pm) => (
                          <View
                            key={pm.id}
                            style={[
                              styles.pinnedPill,
                              {
                                backgroundColor: palette.bgCanvas,
                                borderColor: palette.borderDefault,
                              },
                            ]}
                          >
                            <InteractiveButton
                              isDark={palette.isDark}
                              scaleTo={0.98}
                              onPress={() => jumpToMessage(pm.id)}
                              style={{
                                flexShrink: 1,
                                paddingVertical: 6,
                                paddingHorizontal: 4,
                                borderRadius: 6,
                              }}
                            >
                              <Text
                                numberOfLines={1}
                                style={{
                                  fontSize: 12,
                                  fontWeight: '600',
                                  color: palette.inkPrimary,
                                  maxWidth: 190,
                                }}
                              >
                                {formatMessagePreview(pm, 40)}
                              </Text>
                            </InteractiveButton>
                            <InteractiveButton
                              isDark={palette.isDark}
                              onPress={() => void toggleMobileMessagePin(pm)}
                              hitSlop={8}
                              accessibilityLabel="Lepas sematan"
                              style={{ padding: 6, borderRadius: 6 }}
                            >
                              <PinOff size={13} color={palette.inkSecondary} />
                            </InteractiveButton>
                          </View>
                        ))}
                      </ScrollView>
                    </View>
                  ) : null}

                  {/* Virtualized Message Stream */}
                  {initialLoading ? (
                    <View style={styles.centeredScreen}>
                      <ActivityIndicator color={palette.accentPrimary} />
                      <Text
                        style={{ fontSize: 13, color: palette.inkSecondary }}
                      >
                        Memuat aliran catatan...
                      </Text>
                    </View>
                  ) : (
                    <FlatList
                      ref={flatListRef}
                      data={visibleMessages}
                      keyExtractor={(item) => item.id}
                      contentInsetAdjustmentBehavior="automatic"
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={styles.streamListContent}
                      onScrollToIndexFailed={() => { }}
                      ListEmptyComponent={
                        <View
                          style={[
                            styles.emptyStreamCard,
                            {
                              backgroundColor: palette.bgSurface,
                              borderColor: palette.borderDefault,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              fontSize: 15,
                              fontWeight: '700',
                              color: palette.inkPrimary,
                              textAlign: 'center',
                            }}
                          >
                            {roomMessages.length === 0
                              ? `Ruang "${activeSummary?.name ?? ''}" siap digunakan`
                              : 'Tidak ada catatan yang cocok'}
                          </Text>
                          <Text
                            style={{
                              fontSize: 13,
                              color: palette.inkSecondary,
                              textAlign: 'center',
                              lineHeight: 19,
                            }}
                          >
                            {roomMessages.length === 0
                              ? 'Ketik catatan cepat, geser kanan kartu untuk membalas progres, tahan kartu untuk menu aksi, atau buat Daftar To-Do.'
                              : 'Ubah filter kategori atau bersihkan kata kunci pencarian.'}
                          </Text>
                        </View>
                      }
                      renderItem={({ item }) => (
                        <MessageCard
                          message={item}
                          parentMessage={
                            item.reply_to_id
                              ? (messageById.get(item.reply_to_id) ?? null)
                              : null
                          }
                          replyCount={replyCounts.get(item.id) ?? 0}
                          isHighlighted={highlightedMsgId === item.id}
                          palette={palette}
                          onToggleTodoItem={(msg, itemId) =>
                            void toggleMobileTodoItem(msg, itemId)
                          }
                          onSetAllTodoItems={(msg, completed) =>
                            void setAllMobileTodoItems(msg, completed)
                          }
                          onSwipeReply={(msg) => {
                            setEditingMessage(null);
                            setReplyingTo(msg);
                            composerInputRef.current?.focus();
                          }}
                          onOpenContextMenu={(msg) => setContextMenuMsg(msg)}
                          onJumpToMessage={jumpToMessage}
                        />
                      )}
                    />
                  )}

                  {/* Bottom Composer Area */}
                  <View
                    style={[
                      styles.composerWrap,
                      {
                        backgroundColor: palette.bgSurface,
                        borderTopColor: palette.borderDefault,
                      },
                    ]}
                  >
                    {/* Reply or Edit Active Banner */}
                    {replyingTo || editingMessage ? (
                      <View
                        style={[
                          styles.composerContextBanner,
                          {
                            backgroundColor: palette.bgCanvas,
                            borderColor: palette.borderDefault,
                          },
                        ]}
                      >
                        {editingMessage ? (
                          <Pencil size={14} color={palette.accentPrimary} />
                        ) : (
                          <CornerUpLeft
                            size={14}
                            color={palette.accentPrimary}
                          />
                        )}
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 12,
                            color: palette.inkPrimary,
                            flex: 1,
                          }}
                        >
                          {editingMessage
                            ? 'Mengedit pesan (ubah prefix untuk mengganti tipe)'
                            : `Membalas: ${formatMessagePreview(replyingTo, 56)}`}
                        </Text>
                        <InteractiveButton
                          isDark={palette.isDark}
                          onPress={() => {
                            if (editingMessage) {
                              setEditingMessage(null);
                              setDraft('');
                            } else {
                              setReplyingTo(null);
                            }
                          }}
                          style={{
                            minWidth: 44,
                            minHeight: 36,
                            paddingHorizontal: 8,
                            borderRadius: 8,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: palette.urgentInk,
                            }}
                          >
                            Batal
                          </Text>
                        </InteractiveButton>
                      </View>
                    ) : null}

                    {/* Quick Command Toolbar */}
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="always"
                      contentContainerStyle={styles.quickToolbarRow}
                    >
                      <InteractiveButton
                        isDark={palette.isDark}
                        onPress={() => {
                          if (Platform.OS !== 'web') {
                            void Haptics.selectionAsync();
                          }
                          setTodoModalState({
                            open: true,
                            editing: null,
                            defaultPriority: false,
                          });
                        }}
                        style={[
                          styles.quickTodoPollBtn,
                          {
                            backgroundColor: palette.accentSoft,
                            borderColor: palette.todoCardBorder,
                          },
                        ]}
                        hoverStyle={{ borderColor: palette.accentPrimary }}
                      >
                        <ListChecks size={14} color={palette.accentInk} />
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: palette.accentInk,
                          }}
                        >
                          Daftar To-Do
                        </Text>
                      </InteractiveButton>

                      {QUICK_COMMANDS.map((item) => {
                        const active = activeDraftCommand === item.command;
                        return (
                          <InteractiveButton
                            key={item.command}
                            isDark={palette.isDark}
                            onPress={() => handleQuickCommandPress(item.command)}
                            style={[
                              styles.quickCmdChip,
                              {
                                backgroundColor: active
                                  ? palette.accentPrimary
                                  : palette.bgCanvas,
                                borderColor: active
                                  ? palette.accentPrimary
                                  : palette.borderDefault,
                              },
                            ]}
                            hoverStyle={{ borderColor: palette.accentPrimary }}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '700',
                                color: active ? '#ffffff' : palette.inkPrimary,
                              }}
                            >
                              {item.label}
                            </Text>
                          </InteractiveButton>
                        );
                      })}
                    </ScrollView>

                    {/* Input Bar */}
                    <View style={styles.inputBarRow}>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '600',
                            color: palette.inkSecondary,
                            marginBottom: 4,
                          }}
                        >
                          {editingMessage
                            ? 'Edit isi catatan'
                            : `Catatan ke ${activeSummary?.name ?? DEFAULT_CONTACT_NAME}`}
                        </Text>
                        <TextInput
                          ref={composerInputRef}
                          value={draft}
                          onChangeText={setDraft}
                          multiline
                          placeholder="Tulis catatan, URL, atau /ide, /code..."
                          placeholderTextColor={palette.inkSecondary}
                          style={[
                            styles.composerInput,
                            {
                              backgroundColor: palette.bgCanvas,
                              borderColor: palette.borderDefault,
                              color: palette.inkPrimary,
                            },
                          ]}
                        />
                      </View>

                      <InteractiveButton
                        disabled={!draft.trim()}
                        isDark={palette.isDark}
                        scaleTo={0.92}
                        onPress={() => void handleSendOrSave()}
                        accessibilityLabel={
                          editingMessage ? 'Simpan perubahan' : 'Kirim catatan'
                        }
                        style={[
                          styles.sendBtn,
                          {
                            backgroundColor: palette.accentPrimary,
                            opacity: draft.trim() ? 1 : 0.45,
                          },
                        ]}
                      >
                        <Send size={18} color="#ffffff" />
                      </InteractiveButton>
                    </View>
                  </View>
                </>
              )}
            </Animated.View>
          </Animated.View>
        </GestureDetector>
      </View>

      {/* Long-Press Context Menu Sheet */}
      <MessageContextMenuSheet
        message={contextMenuMsg}
        palette={palette}
        onClose={() => setContextMenuMsg(null)}
        onReply={(msg) => {
          setEditingMessage(null);
          setReplyingTo(msg);
          composerInputRef.current?.focus();
        }}
        onEdit={(msg) => {
          setReplyingTo(null);
          if (msg.type === 'todo') {
            setEditingMessage(null);
            setTimeout(() => {
              setTodoModalState({
                open: true,
                editing: msg,
                defaultPriority: msg.is_priority,
              });
            }, 130);
            return;
          }
          setEditingMessage(msg);
          setDraft(formatMessageForEdit(msg));
          composerInputRef.current?.focus();
        }}
        onTogglePin={(msg) => {
          void toggleMobileMessagePin(msg).catch((err) => {
            setBannerNotice({
              kind: 'error',
              text:
                err instanceof Error
                  ? err.message
                  : 'Gagal menyematkan pesan.',
            });
          });
        }}
        onForward={(msg) => {
          setTimeout(() => setForwardingMessage(msg), 130);
        }}
        onDelete={(msg) => void softDeleteMobileMessage(msg)}
      />

      {/* Long-Press Contact Context Menu Sheet (WhatsApp-style) */}
      <ContactContextMenuSheet
        contact={contextMenuContact}
        isUnlocked={Boolean(
          contextMenuContact && unlockedContactIds.has(contextMenuContact.id),
        )}
        hasPinConfigured={securityStatus.hasPin}
        biometricAvailable={securityStatus.biometricAvailable}
        palette={palette}
        onClose={() => setContextMenuContact(null)}
        onTogglePin={(target) => {
          void updateMobileContact(target, {
            is_pinned: !target.is_pinned,
          });
        }}
        onEdit={(target) => {
          setContactModalState({ open: true, editing: target });
        }}
        onToggleLock={(target, nextLocked) => {
          void updateMobileContact(target, { is_locked: nextLocked });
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

      {/* Poll-Style Multi-Item To-Do Modal */}
      <TodoListComposerModal
        visible={Boolean(todoModalState.open && activeSummary)}
        initialMessage={todoModalState.editing}
        defaultPriority={todoModalState.defaultPriority}
        palette={palette}
        onClose={() =>
          setTodoModalState({
            open: false,
            editing: null,
            defaultPriority: false,
          })
        }
        onSubmit={async (values) => {
          if (todoModalState.editing) {
            await editMobileTodoList(todoModalState.editing, values);
          } else if (activeSummary) {
            await sendMobileTodoList({
              contactId: activeSummary.id,
              title: values.title,
              items: values.items,
              isPriority: values.isPriority,
              replyToId: replyingTo?.id ?? null,
            });
            setReplyingTo(null);
            setTimeout(() => {
              flatListRef.current?.scrollToEnd({ animated: true });
            }, 80);
          }
        }}
      />

      {/* Contact Add/Edit Modal */}
      <ContactFormModal
        visible={contactModalState.open}
        initialContact={contactModalState.editing}
        hasPinConfigured={securityStatus.hasPin}
        palette={palette}
        onClose={() => setContactModalState({ open: false, editing: null })}
        onRequirePinSetup={() => {
          setContactModalState({ open: false, editing: null });
          setTimeout(() => setSecurityModalOpen(true), 140);
        }}
        onSave={async (values) => {
          if (contactModalState.editing) {
            await updateMobileContact(contactModalState.editing, values);
            if (values.is_locked) {
              setUnlockedContactIds((prev) =>
                new Set(prev).add(contactModalState.editing!.id),
              );
            }
          } else {
            const created = await createMobileContact(values);
            if (created.is_locked) {
              setUnlockedContactIds((prev) => new Set(prev).add(created.id));
            }
            setActiveContactId(created.id);
            navigateToScreen('chat');
          }
        }}
      />

      {/* Delete Contact 2-Step + Biometric/PIN Modal */}
      <DeleteContactModal
        contact={deletingContact}
        biometricAvailable={securityStatus.biometricAvailable}
        palette={palette}
        onClose={() => setDeletingContact(null)}
        onConfirmDelete={async (target) => {
          await deleteMobileContact(target.id);
          if (activeContactId === target.id) {
            setActiveContactId(null);
            navigateToScreen('contacts');
          }
        }}
      />

      {/* Forward Message Modal */}
      <ForwardMessageModal
        message={forwardingMessage}
        contacts={contacts}
        palette={palette}
        onClose={() => setForwardingMessage(null)}
        onForwardTo={async (targetId) => {
          if (!forwardingMessage) return;
          await forwardMobileMessage(forwardingMessage, targetId);
          const target = contacts.find((c) => c.id === targetId);
          setBannerNotice({
            kind: 'info',
            text: `Diteruskan ke "${target?.name ?? 'kontak tujuan'}".`,
          });
        }}
      />

      {/* Security Settings Modal */}
      <SecuritySettingsModal
        visible={securityModalOpen}
        status={securityStatus}
        otaReady={otaUpdateReady}
        onOtaReady={() => setOtaUpdateReady(true)}
        palette={palette}
        onClose={() => setSecurityModalOpen(false)}
        onRefreshStatus={async () => {
          await refreshSecurityStatus();
        }}
        onLockNow={() => {
          setUnlockedContactIds(new Set());
          setAppLocked(true);
        }}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <ChatPadMobileWorkspace />
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
  },
  splashScreenRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  splashCenterContent: {
    alignItems: 'center',
    gap: 12,
    width: '100%',
    maxWidth: 260,
  },
  splashLogoWrap: {
    width: 88,
    height: 88,
    borderRadius: 22,
    overflow: 'hidden',
    marginBottom: 4,
  },
  splashLogoImg: {
    width: 88,
    height: 88,
    borderRadius: 22,
  },
  splashBrandTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  splashSubtitle: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 8,
  },
  splashTrack: {
    width: 180,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  splashTrackBar: {
    width: 90,
    height: 4,
    borderRadius: 2,
  },
  splashStepText: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  stageContainer: {
    flex: 1,
    overflow: 'hidden',
  },
  otaReadyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  otaReloadBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  stageLayer: {
    ...StyleSheet.absoluteFill,
  },
  chatLayerShadow: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    boxShadow: '-6px 0 18px rgba(0, 0, 0, 0.14)',
  },
  centeredScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandLogoImg: {
    width: 26,
    height: 26,
    borderRadius: 7,
  },
  appBrandTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  syncChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconSquareBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  contactsSubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  searchFieldWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 44,
  },
  searchFieldInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 8,
  },
  newContactBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    overflow: 'hidden',
  },
  newContactBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  contactsListContent: {
    padding: 12,
    gap: 8,
  },
  contactRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 68,
  },
  contactAvatar: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  contactNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  contactNameText: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  contactBadgesRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  todoCountBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 6,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todoCountBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  roomHeaderLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backContactsBtn: {
    minHeight: 40,
    minWidth: 44,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    overflow: 'hidden',
  },
  roomTitleFlexContainer: {
    flex: 1,
    minWidth: 0,
  },
  roomTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 40,
    paddingHorizontal: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  roomTitleText: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  retrySmallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    minHeight: 36,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  filterStripWrap: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  filterTabsRow: {
    paddingHorizontal: 12,
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 12,
    minHeight: 38,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  inlineSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  inlineSearchInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    minHeight: 40,
  },
  clearSearchBtn: {
    minWidth: 44,
    minHeight: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pinnedStrip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 6,
  },
  pinnedStripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pinnedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 8,
    paddingRight: 4,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 38,
  },
  streamListContent: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
  },
  emptyBox: {
    padding: 24,
    alignItems: 'center',
  },
  emptyStreamCard: {
    marginVertical: 32,
    padding: 20,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  composerWrap: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  composerContextBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  quickToolbarRow: {
    gap: 6,
    alignItems: 'center',
  },
  quickTodoPollBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    minHeight: 38,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  quickCmdChip: {
    paddingHorizontal: 11,
    minHeight: 38,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  inputBarRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  composerInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    minHeight: 46,
    maxHeight: 120,
  },
  sendBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  lockCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  },
  lockCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  lockBadgeCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  biometricBtn: {
    minHeight: 46,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  pinInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    minHeight: 46,
  },
  unlockPrimaryBtn: {
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  unlockPrimaryBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
});
