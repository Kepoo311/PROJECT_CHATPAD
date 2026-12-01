import {
  DEFAULT_TODO_TITLE,
  FALLBACK_CONTACT_ICON,
  formatMessagePreview,
  parseTodoList,
  type LocalContact,
  type LocalMessage,
} from '@chatpad/shared';
import * as Clipboard from 'expo-clipboard';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  CornerUpLeft,
  Fingerprint,
  Forward,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Pin,
  PinOff,
  SendHorizontal,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useKeyboardContext } from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  applyMobileOtaReload,
  checkAndFetchMobileOta,
  getMobileOtaInfo,
} from '../lib/ota-updater';
import {
  promptMobileBiometric,
  setMobileAppLock,
  setupMobileMasterPin,
  verifyMobileMasterPin,
  type MobileSecurityStatus,
} from '../lib/security-vault';
import type { ChatPadPalette } from '../theme/tokens';
import {
  InteractiveButton,
  InteractiveContactRow,
  useAppReducedMotion,
} from './interactive-pressable';

const PRESET_EMOJIS = [
  '📌',
  '📝',
  '💡',
  '💻',
  '🚀',
  '📚',
  '🛒',
  '🎯',
  '🔒',
  '🧾',
  '🛠️',
  '🧠',
];

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

function hapticLight() {
  if (Platform.OS !== 'web') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

/**
 * UI-thread bottom spacer inside modal ScrollViews so content stays scrollable
 * above the IME without painting an opaque container block above the keyboard.
 */
function ModalKeyboardScrollSpacer({ extra = 16 }: { extra?: number }) {
  const insets = useSafeAreaInsets();
  const { reanimated } = useKeyboardContext();
  const spacerStyle = useAnimatedStyle(() => {
    const kbHeight = Math.max(0, -reanimated.height.value);
    return {
      height: Math.max(insets.bottom, kbHeight) + extra,
    };
  });
  return <Animated.View style={spacerStyle} />;
}

/**
 * Smooth UI-thread slide-up full-screen modal for Android & iOS (with complete enter & exit animation).
 */
function SmoothPageModal({
  visible,
  onClose,
  backgroundColor,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  backgroundColor: string;
  children: ReactNode;
}) {
  const { height } = useWindowDimensions();
  const { reanimated } = useKeyboardContext();
  const reducedMotion = useAppReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const slideOffset = Math.max(220, height * 0.28);
  const translateY = useSharedValue(reducedMotion ? 0 : slideOffset);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      opacity.set(0);
      opacity.set(
        withTiming(1, {
          duration: 195,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      if (reducedMotion) {
        translateY.set(0);
      } else {
        translateY.set(slideOffset);
        translateY.set(
          withSpring(0, {
            duration: 300,
            dampingRatio: 0.92,
            overshootClamping: true,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
      return undefined;
    }

    if (mounted) {
      Keyboard.dismiss();
      opacity.set(
        withTiming(0, {
          duration: 195,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      if (!reducedMotion) {
        translateY.set(
          withTiming(slideOffset, {
            duration: 200,
            easing: EASE_SHEET,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
      const timer = setTimeout(() => {
        setMounted(false);
        requestAnimationFrame(() => {
          reanimated.height.set(0);
          reanimated.progress.set(0);
        });
      }, 215);
      return () => clearTimeout(timer);
    }

    return undefined;
  }, [
    mounted,
    opacity,
    reanimated.height,
    reanimated.progress,
    reducedMotion,
    slideOffset,
    translateY,
    visible,
  ]);

  const backdropFadeStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: translateY.get() }],
  }));

  if (!mounted) return null;

  return (
    <Modal
      visible={mounted}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={() => {
        Keyboard.dismiss();
        onClose();
      }}
    >
      <Animated.View style={[styles.fullBackdrop, backdropFadeStyle]}>
        <Animated.View
          style={[styles.fullModalRoot, { backgroundColor }, sheetStyle]}
        >
          {children}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

/**
 * Smooth UI-thread bottom sheet container with full off-screen enter & exit slide + backdrop fade.
 */
function SmoothBottomSheetModal({
  visible,
  onClose,
  palette,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  palette: ChatPadPalette;
  children: ReactNode;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { reanimated } = useKeyboardContext();
  const reducedMotion = useAppReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const offscreenY = Math.max(480, height * 0.62);
  const backdrop = useSharedValue(0);
  const translateY = useSharedValue(reducedMotion ? 0 : offscreenY);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      backdrop.set(0);
      backdrop.set(
        withTiming(1, {
          duration: 190,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      if (reducedMotion) {
        translateY.set(0);
      } else {
        translateY.set(offscreenY);
        translateY.set(
          withSpring(0, {
            duration: 290,
            dampingRatio: 0.9,
            overshootClamping: true,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
      return undefined;
    }

    if (mounted) {
      Keyboard.dismiss();
      backdrop.set(
        withTiming(0, {
          duration: 205,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      if (!reducedMotion) {
        translateY.set(
          withTiming(offscreenY, {
            duration: 210,
            easing: EASE_SHEET,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
      const timer = setTimeout(() => {
        setMounted(false);
        requestAnimationFrame(() => {
          reanimated.height.set(0);
          reanimated.progress.set(0);
        });
      }, 225);
      return () => clearTimeout(timer);
    }

    return undefined;
  }, [
    backdrop,
    mounted,
    offscreenY,
    reanimated.height,
    reanimated.progress,
    reducedMotion,
    translateY,
    visible,
  ]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdrop.get(),
  }));

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }));

  const sheetKeyboardStyle = useAnimatedStyle(() => {
    const kbHeight = Math.max(0, -reanimated.height.value);
    return {
      paddingBottom: kbHeight > 0 ? kbHeight + 14 : Math.max(24, insets.bottom + 12),
    };
  });

  if (!mounted) return null;

  return (
    <Modal
      visible={mounted}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={() => {
        Keyboard.dismiss();
        onClose();
      }}
    >
      <View style={styles.sheetOuterWrap}>
        <Animated.View
          pointerEvents="none"
          style={[styles.sheetDimLayer, backdropStyle]}
        />
        <Pressable
          style={styles.sheetDismissArea}
          onPress={() => {
            if (visible) {
              Keyboard.dismiss();
              onClose();
            }
          }}
        />
        <Animated.View
          pointerEvents={visible ? 'auto' : 'none'}
          style={[
            styles.bottomSheetCard,
            {
              backgroundColor: palette.bgSurface,
              borderColor: palette.borderDefault,
            },
            sheetKeyboardStyle,
            cardStyle,
          ]}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * Smooth UI-thread centered confirmation dialog with enter & exit scale + backdrop fade.
 */
function SmoothCenterDialogModal({
  visible,
  onClose,
  palette,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  palette: ChatPadPalette;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { reanimated } = useKeyboardContext();
  const reducedMotion = useAppReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.set(0);
      progress.set(
        withTiming(1, {
          duration: 185,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      return undefined;
    }

    if (mounted) {
      Keyboard.dismiss();
      progress.set(
        withTiming(0, {
          duration: 165,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      const timer = setTimeout(() => {
        setMounted(false);
        requestAnimationFrame(() => {
          reanimated.height.set(0);
          reanimated.progress.set(0);
        });
      }, 180);
      return () => clearTimeout(timer);
    }

    return undefined;
  }, [mounted, progress, reanimated.height, reanimated.progress, visible]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
  }));

  const keyboardOuterStyle = useAnimatedStyle(() => {
    const kbHeight = Math.max(0, -reanimated.height.value);
    return {
      paddingBottom: Math.max(insets.bottom, kbHeight) + 20,
    };
  });

  const cardStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [
      {
        scale: reducedMotion ? 1 : 0.94 + progress.get() * 0.06,
      },
    ],
  }));

  if (!mounted) return null;

  return (
    <Modal
      visible={mounted}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={() => {
        Keyboard.dismiss();
        onClose();
      }}
    >
      <Animated.View style={[styles.centerDialogOuter, keyboardOuterStyle]}>
        <Animated.View
          pointerEvents="none"
          style={[styles.sheetDimLayer, backdropStyle]}
        />
        <Animated.View
          pointerEvents={visible ? 'auto' : 'none'}
          style={[
            styles.centerDialogCard,
            {
              backgroundColor: palette.bgSurface,
              borderColor: palette.borderDefault,
            },
            cardStyle,
          ]}
        >
          {children}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

// ============================================================================
// 1. Long-Press Message Context Menu Action Sheet
// ============================================================================

interface MessageContextMenuSheetProps {
  message: LocalMessage | null;
  palette: ChatPadPalette;
  onClose: () => void;
  onReply: (msg: LocalMessage) => void;
  onEdit: (msg: LocalMessage) => void;
  onTogglePin: (msg: LocalMessage) => void;
  onForward: (msg: LocalMessage) => void;
  onDelete: (msg: LocalMessage) => void;
}

export function MessageContextMenuSheet({
  message,
  palette,
  onClose,
  onReply,
  onEdit,
  onTogglePin,
  onForward,
  onDelete,
}: MessageContextMenuSheetProps) {
  const lastMessageRef = useRef<LocalMessage | null>(null);
  if (message) {
    lastMessageRef.current = message;
  }
  const activeMessage = message ?? lastMessageRef.current;
  const isVisible = Boolean(message);

  if (!activeMessage) return null;

  const actions = [
    {
      key: 'reply',
      label: 'Balas / Tambah Log Progres',
      icon: CornerUpLeft,
      destructive: false,
      onPress: () => {
        onClose();
        onReply(activeMessage);
      },
    },
    {
      key: 'copy',
      label: 'Salin Isi Catatan',
      icon: Copy,
      destructive: false,
      onPress: async () => {
        await Clipboard.setStringAsync(activeMessage.content);
        if (Platform.OS !== 'web') {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          );
        }
        onClose();
      },
    },
    {
      key: 'edit',
      label:
        activeMessage.type === 'todo' ? 'Edit Daftar To-Do' : 'Edit Pesan',
      icon: Pencil,
      destructive: false,
      onPress: () => {
        onClose();
        onEdit(activeMessage);
      },
    },
    {
      key: 'pin',
      label: activeMessage.is_pinned
        ? 'Lepas Sematan Pesan'
        : 'Sematkan Pesan (Maks 3)',
      icon: activeMessage.is_pinned ? PinOff : Pin,
      destructive: false,
      onPress: () => {
        onClose();
        onTogglePin(activeMessage);
      },
    },
    {
      key: 'forward',
      label: 'Teruskan ke Kontak Lain',
      icon: Forward,
      destructive: false,
      onPress: () => {
        onClose();
        onForward(activeMessage);
      },
    },
    {
      key: 'delete',
      label: 'Hapus Pesan',
      icon: Trash2,
      destructive: true,
      onPress: () => {
        if (Platform.OS !== 'web') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        }
        onClose();
        onDelete(activeMessage);
      },
    },
  ];

  return (
    <SmoothBottomSheetModal
      visible={isVisible}
      onClose={onClose}
      palette={palette}
    >
      <View
        style={[
          styles.sheetGrabber,
          { backgroundColor: palette.borderStrong },
        ]}
      />
      <Text
        numberOfLines={2}
        style={[styles.sheetPreview, { color: palette.inkSecondary }]}
      >
        {formatMessagePreview(activeMessage, 84)}
      </Text>

      <View style={{ gap: 4 }}>
        {actions.map((act) => {
          const IconComp = act.icon;
          const tint = act.destructive ? palette.urgentInk : palette.inkPrimary;
          return (
            <InteractiveButton
              key={act.key}
              isDark={palette.isDark}
              scaleTo={0.985}
              onPress={() => void act.onPress()}
              style={[
                styles.sheetActionRow,
                act.destructive && { backgroundColor: palette.urgentBg },
              ]}
            >
              <IconComp size={18} color={tint} />
              <Text style={[styles.sheetActionLabel, { color: tint }]}>
                {act.label}
              </Text>
            </InteractiveButton>
          );
        })}
      </View>
    </SmoothBottomSheetModal>
  );
}

// ============================================================================
// 1B. Long-Press Contact Context Menu Action Sheet (WhatsApp-style)
// ============================================================================

interface ContactContextMenuSheetProps {
  contact: LocalContact | null;
  isUnlocked: boolean;
  hasPinConfigured: boolean;
  biometricAvailable: boolean;
  palette: ChatPadPalette;
  onClose: () => void;
  onTogglePin: (contact: LocalContact) => void;
  onEdit: (contact: LocalContact) => void;
  onToggleLock: (contact: LocalContact, nextLocked: boolean) => void;
  onRelockSession: (contact: LocalContact) => void;
  onRequirePinSetup: () => void;
  onDelete: (contact: LocalContact) => void;
  onMarkUnlocked: (contactId: string) => void;
}

export function ContactContextMenuSheet({
  contact,
  isUnlocked,
  hasPinConfigured,
  biometricAvailable,
  palette,
  onClose,
  onTogglePin,
  onEdit,
  onToggleLock,
  onRelockSession,
  onRequirePinSetup,
  onDelete,
  onMarkUnlocked,
}: ContactContextMenuSheetProps) {
  const lastContactRef = useRef<LocalContact | null>(null);
  if (contact) {
    lastContactRef.current = contact;
  }
  const activeContact = contact ?? lastContactRef.current;
  const isVisible = Boolean(contact);

  const [pendingProtected, setPendingProtected] = useState<
    'edit' | 'disable_lock' | null
  >(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  useEffect(() => {
    if (!contact) return;
    setPendingProtected(null);
    setPinInput('');
    setPinError('');
  }, [contact]);

  if (!activeContact) return null;

  const runAfterAuth = (target: 'edit' | 'disable_lock') => {
    onMarkUnlocked(activeContact.id);
    Keyboard.dismiss();
    onClose();
    if (target === 'edit') {
      setTimeout(() => onEdit(activeContact), 140);
    } else {
      onToggleLock(activeContact, false);
    }
  };

  const requestProtectedAction = async (target: 'edit' | 'disable_lock') => {
    if (!activeContact.is_locked || isUnlocked) {
      runAfterAuth(target);
      return;
    }
    if (biometricAvailable) {
      const res = await promptMobileBiometric(
        `Verifikasi akses kontak "${activeContact.name}"`,
      );
      if (res.ok) {
        runAfterAuth(target);
        return;
      }
    }
    setPendingProtected(target);
    setPinInput('');
    setPinError('');
  };

  const handleVerifyPin = async () => {
    if (!pendingProtected) return;
    setPinError('');
    const check = await verifyMobileMasterPin(pinInput);
    if (!check.ok) {
      setPinError(check.error ?? 'Master PIN salah.');
      return;
    }
    runAfterAuth(pendingProtected);
  };

  return (
    <SmoothBottomSheetModal
      visible={isVisible}
      onClose={onClose}
      palette={palette}
    >
      <View
        style={[
          styles.sheetGrabber,
          { backgroundColor: palette.borderStrong },
        ]}
      />

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 6,
          paddingBottom: 4,
        }}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 10,
            backgroundColor: palette.bgSubtle,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: 20 }}>{activeContact.icon}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={1}
            style={{
              fontSize: 16,
              fontWeight: '700',
              color: palette.inkPrimary,
            }}
          >
            {activeContact.name}
          </Text>
          <Text style={{ fontSize: 12, color: palette.inkSecondary }}>
            {activeContact.is_locked
              ? isUnlocked
                ? 'Terbuka sementara · Aksi cepat kontak'
                : 'Kontak terkunci · Aksi cepat kontak'
              : activeContact.is_pinned
                ? 'Disematkan di atas · Aksi cepat kontak'
                : 'Aksi cepat kontak'}
          </Text>
        </View>
      </View>

      {pendingProtected ? (
        <View style={{ gap: 10, paddingHorizontal: 4 }}>
          <Text style={[styles.fieldLabel, { color: palette.inkPrimary }]}>
            Masukkan Master PIN untuk{' '}
            {pendingProtected === 'edit'
              ? 'mengedit kontak terkunci'
              : 'mematikan kunci kontak'}
          </Text>
          <TextInput
            value={pinInput}
            onChangeText={setPinInput}
            secureTextEntry
            keyboardType="number-pad"
            placeholder="4-8 angka Master PIN"
            placeholderTextColor={palette.inkSecondary}
            style={[
              styles.boxedInput,
              {
                backgroundColor: palette.bgCanvas,
                borderColor: palette.borderDefault,
                color: palette.inkPrimary,
              },
            ]}
          />
          {pinError ? (
            <Text style={[styles.errorText, { color: palette.urgentInk }]}>
              {pinError}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <InteractiveButton
              isDark={palette.isDark}
              scaleTo={0.98}
              onPress={() => {
                Keyboard.dismiss();
                setPendingProtected(null);
              }}
              containerStyle={{ flex: 1 }}
              style={[
                styles.secondaryFullBtn,
                {
                  backgroundColor: palette.bgCanvas,
                  borderColor: palette.borderDefault,
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: '700',
                  color: palette.inkPrimary,
                }}
              >
                Batal
              </Text>
            </InteractiveButton>
            <InteractiveButton
              isDark={palette.isDark}
              scaleTo={0.98}
              onPress={() => void handleVerifyPin()}
              containerStyle={{ flex: 1 }}
              style={[
                styles.primaryFullBtn,
                { backgroundColor: palette.accentPrimary },
              ]}
            >
              <Text style={styles.primaryFullBtnText}>Verifikasi</Text>
            </InteractiveButton>
          </View>
        </View>
      ) : (
        <View style={{ gap: 4 }}>
          <InteractiveButton
            isDark={palette.isDark}
            scaleTo={0.985}
            onPress={() => {
              hapticLight();
              onClose();
              onTogglePin(activeContact);
            }}
            style={styles.sheetActionRow}
          >
            {activeContact.is_pinned ? (
              <PinOff size={18} color={palette.inkPrimary} />
            ) : (
              <Pin size={18} color={palette.inkPrimary} />
            )}
            <Text
              style={[styles.sheetActionLabel, { color: palette.inkPrimary }]}
            >
              {activeContact.is_pinned
                ? 'Lepas Sematan Kontak'
                : 'Sematkan di Daftar Atas'}
            </Text>
          </InteractiveButton>

          <InteractiveButton
            isDark={palette.isDark}
            scaleTo={0.985}
            onPress={() => void requestProtectedAction('edit')}
            style={styles.sheetActionRow}
          >
            <Pencil size={18} color={palette.inkPrimary} />
            <Text
              style={[styles.sheetActionLabel, { color: palette.inkPrimary }]}
            >
              Edit Nama & Ikon Kontak
            </Text>
          </InteractiveButton>

          <InteractiveButton
            isDark={palette.isDark}
            scaleTo={0.985}
            onPress={() => {
              if (!activeContact.is_locked) {
                if (!hasPinConfigured) {
                  onClose();
                  setTimeout(() => onRequirePinSetup(), 140);
                  return;
                }
                hapticLight();
                onClose();
                onToggleLock(activeContact, true);
                return;
              }
              void requestProtectedAction('disable_lock');
            }}
            style={styles.sheetActionRow}
          >
            {activeContact.is_locked ? (
              <LockOpen size={18} color={palette.inkPrimary} />
            ) : (
              <Lock size={18} color={palette.inkPrimary} />
            )}
            <Text
              style={[styles.sheetActionLabel, { color: palette.inkPrimary }]}
            >
              {activeContact.is_locked
                ? 'Matikan Kunci Kontak'
                : 'Kunci dengan Biometrik / PIN'}
            </Text>
          </InteractiveButton>

          {activeContact.is_locked && isUnlocked ? (
            <InteractiveButton
              isDark={palette.isDark}
              scaleTo={0.985}
              onPress={() => {
                hapticLight();
                onClose();
                onRelockSession(activeContact);
              }}
              style={styles.sheetActionRow}
            >
              <Lock size={18} color={palette.inkPrimary} />
              <Text
                style={[styles.sheetActionLabel, { color: palette.inkPrimary }]}
              >
                Kunci Kembali Sesi Ini
              </Text>
            </InteractiveButton>
          ) : null}

          <InteractiveButton
            isDark={palette.isDark}
            scaleTo={0.985}
            onPress={() => {
              onClose();
              setTimeout(() => onDelete(activeContact), 140);
            }}
            style={[
              styles.sheetActionRow,
              { backgroundColor: palette.urgentBg },
            ]}
          >
            <Trash2 size={18} color={palette.urgentInk} />
            <Text
              style={[styles.sheetActionLabel, { color: palette.urgentInk }]}
            >
              Hapus Kontak
            </Text>
          </InteractiveButton>
        </View>
      )}
    </SmoothBottomSheetModal>
  );
}

// ============================================================================
// 2. WhatsApp Poll-Style Multi-Item To-Do Composer Modal
// ============================================================================

interface DraftTodoRow {
  key: string;
  text: string;
  completed: boolean;
}

interface TodoListComposerModalProps {
  visible: boolean;
  initialMessage: LocalMessage | null;
  defaultPriority?: boolean;
  palette: ChatPadPalette;
  onClose: () => void;
  onSubmit: (values: {
    title: string;
    items: { text: string; completed: boolean }[];
    isPriority: boolean;
  }) => Promise<void>;
}

export function TodoListComposerModal({
  visible,
  initialMessage,
  defaultPriority = false,
  palette,
  onClose,
  onSubmit,
}: TodoListComposerModalProps) {
  const insets = useSafeAreaInsets();
  const { reanimated } = useKeyboardContext();
  const [isEditingHeader, setIsEditingHeader] = useState(
    Boolean(initialMessage),
  );
  const [title, setTitle] = useState('');
  const [rows, setRows] = useState<DraftTodoRow[]>(() => [
    { key: Crypto.randomUUID(), text: '', completed: false },
    { key: Crypto.randomUUID(), text: '', completed: false },
  ]);
  const [isPriority, setIsPriority] = useState(defaultPriority);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const rowRefs = useRef<Map<string, ComponentRef<typeof TextInput>>>(
    new Map(),
  );

  useEffect(() => {
    if (!visible) return;
    setIsEditingHeader(Boolean(initialMessage));
    const parsed = initialMessage
      ? parseTodoList(initialMessage.content, initialMessage.is_completed)
      : null;

    setTitle(
      parsed && parsed.title !== DEFAULT_TODO_TITLE ? parsed.title : '',
    );
    if (parsed && parsed.items.length > 0) {
      setRows([
        ...parsed.items.map((item) => ({
          key: Crypto.randomUUID(),
          text: item.text,
          completed: item.completed,
        })),
        { key: Crypto.randomUUID(), text: '', completed: false },
      ]);
    } else {
      setRows([
        { key: Crypto.randomUUID(), text: '', completed: false },
        { key: Crypto.randomUUID(), text: '', completed: false },
      ]);
    }
    setIsPriority(initialMessage?.is_priority ?? defaultPriority);
    setError('');
    setSaving(false);
  }, [defaultPriority, initialMessage, visible]);

  const handleRowChange = (key: string, nextText: string) => {
    setRows((prev) => {
      const updated = prev.map((r) =>
        r.key === key ? { ...r, text: nextText } : r,
      );
      const last = updated[updated.length - 1];
      if (last && last.text.trim().length > 0 && updated.length < 25) {
        updated.push({ key: Crypto.randomUUID(), text: '', completed: false });
      }
      return updated;
    });
  };

  const handleMoveRow = (index: number, direction: -1 | 1) => {
    hapticLight();
    setRows((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleRemoveRow = (key: string) => {
    hapticLight();
    setRows((prev) => {
      const next = prev.filter((r) => r.key !== key);
      if (next.length < 2) {
        next.push({ key: Crypto.randomUUID(), text: '', completed: false });
      }
      return next;
    });
  };

  const handleSend = async () => {
    setError('');
    const filled = rows
      .map((r) => ({ text: r.text.trim(), completed: r.completed }))
      .filter((r) => r.text.length > 0);

    if (filled.length === 0) {
      setError('Isi minimal satu item tugas pada Daftar Tugas.');
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        title: title.trim() || DEFAULT_TODO_TITLE,
        items: filled,
        isPriority,
      });
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
      }
      Keyboard.dismiss();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal menyimpan daftar To-Do.',
      );
    } finally {
      setSaving(false);
    }
  };

  const todoKeyboardShiftStyle = useAnimatedStyle(() => {
    const kbHeight = Math.max(0, -reanimated.height.value);
    return {
      paddingBottom: Math.max(insets.bottom, kbHeight),
    };
  });

  return (
    <SmoothPageModal
      visible={visible}
      onClose={onClose}
      backgroundColor={palette.bgSurface}
    >
      <Animated.View style={[styles.fullModalRoot, todoKeyboardShiftStyle]}>
        <View
          style={[
            styles.modalTopHeader,
            {
              backgroundColor: palette.bgSidebar,
              borderBottomColor: palette.borderDefault,
              paddingTop: Math.max(insets.top, 12) + 4,
            },
          ]}
        >
          <InteractiveButton
            isDark={palette.isDark}
            onPress={() => {
              Keyboard.dismiss();
              onClose();
            }}
            accessibilityLabel="Tutup pembuat daftar To-Do"
            style={styles.headerIconBtn}
          >
            <X size={22} color={palette.inkPrimary} />
          </InteractiveButton>
          <Text style={[styles.modalTopTitle, { color: palette.inkPrimary }]}>
            {isEditingHeader ? 'Edit Daftar To-Do' : 'Buat Daftar To-Do'}
          </Text>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.pollScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: 6 }}>
            <Text
              style={[styles.pollSectionLabel, { color: palette.inkPrimary }]}
            >
              Judul
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Tulis judul daftar tugas..."
              placeholderTextColor={palette.inkSecondary}
              style={[
                styles.pollUnderlinedInput,
                {
                  color: palette.inkPrimary,
                  borderBottomColor: palette.accentPrimary,
                },
              ]}
            />
          </View>

          <View style={{ gap: 10 }}>
            <Text
              style={[styles.pollSectionLabel, { color: palette.inkPrimary }]}
            >
              Daftar Tugas
            </Text>

            {rows.map((row, index) => {
              const hasText = row.text.trim().length > 0;
              return (
                <View
                  key={row.key}
                  style={[
                    styles.pollOptionRow,
                    { borderBottomColor: palette.borderDefault },
                  ]}
                >
                  <Text
                    style={[
                      styles.pollRowNumber,
                      { color: palette.inkSecondary },
                    ]}
                  >
                    {index + 1}.
                  </Text>
                  <TextInput
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.key, el);
                      else rowRefs.current.delete(row.key);
                    }}
                    value={row.text}
                    onChangeText={(val) => handleRowChange(row.key, val)}
                    placeholder="+ Tambah tugas"
                    placeholderTextColor={palette.inkSecondary}
                    returnKeyType="next"
                    onSubmitEditing={() => {
                      const nextRow = rows[index + 1];
                      if (nextRow) rowRefs.current.get(nextRow.key)?.focus();
                    }}
                    style={[
                      styles.pollOptionInput,
                      { color: palette.inkPrimary },
                    ]}
                  />

                  {hasText ? (
                    <View style={styles.pollRowActions}>
                      {index > 0 ? (
                        <InteractiveButton
                          isDark={palette.isDark}
                          onPress={() => handleMoveRow(index, -1)}
                          accessibilityLabel={`Geser tugas ${index + 1} ke atas`}
                          style={styles.smallIconTarget}
                        >
                          <ArrowUp size={16} color={palette.inkSecondary} />
                        </InteractiveButton>
                      ) : null}
                      {index < rows.length - 2 ? (
                        <InteractiveButton
                          isDark={palette.isDark}
                          onPress={() => handleMoveRow(index, 1)}
                          accessibilityLabel={`Geser tugas ${index + 1} ke bawah`}
                          style={styles.smallIconTarget}
                        >
                          <ArrowDown size={16} color={palette.inkSecondary} />
                        </InteractiveButton>
                      ) : null}
                      {rows.length > 2 ? (
                        <InteractiveButton
                          isDark={palette.isDark}
                          onPress={() => handleRemoveRow(row.key)}
                          accessibilityLabel={`Hapus tugas ${index + 1}`}
                          style={styles.smallIconTarget}
                        >
                          <X size={16} color={palette.urgentInk} />
                        </InteractiveButton>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.switchLabel, { color: palette.inkPrimary }]}>
                Tandai sebagai Prioritas Tinggi
              </Text>
              <Text
                style={[styles.switchSubLabel, { color: palette.inkSecondary }]}
              >
                Menampilkan aksen urgent pada kartu tugas
              </Text>
            </View>
            <Switch
              value={isPriority}
              onValueChange={setIsPriority}
              trackColor={{
                false: palette.borderStrong,
                true: palette.todoFillBg,
              }}
            />
          </View>

          {error ? (
            <Text style={[styles.errorText, { color: palette.urgentInk }]}>
              {error}
            </Text>
          ) : null}
        </ScrollView>

        <View
          style={[
            styles.pollBottomBar,
            {
              backgroundColor: palette.bgSidebar,
              borderTopColor: palette.borderDefault,
            },
          ]}
        >
          <Text style={[styles.pollCountHint, { color: palette.inkSecondary }]}>
            {rows.filter((r) => r.text.trim().length > 0).length} item siap
            disimpan
          </Text>
          <InteractiveButton
            disabled={saving}
            isDark={palette.isDark}
            scaleTo={0.92}
            onPress={() => void handleSend()}
            accessibilityLabel={
              initialMessage ? 'Simpan perubahan To-Do' : 'Kirim daftar To-Do'
            }
            style={[
              styles.pollSendFab,
              {
                backgroundColor: palette.todoFillBg,
                opacity: saving ? 0.6 : 1,
              },
            ]}
          >
            <SendHorizontal size={22} color="#ffffff" />
          </InteractiveButton>
        </View>
      </Animated.View>
    </SmoothPageModal>
  );
}

// ============================================================================
// 3. Contact Create / Edit Modal
// ============================================================================

interface ContactFormModalProps {
  visible: boolean;
  initialContact: LocalContact | null;
  hasPinConfigured: boolean;
  palette: ChatPadPalette;
  onClose: () => void;
  onRequirePinSetup: () => void;
  onSave: (values: {
    name: string;
    icon: string;
    is_pinned: boolean;
    is_locked: boolean;
  }) => Promise<void>;
}

export function ContactFormModal({
  visible,
  initialContact,
  hasPinConfigured,
  palette,
  onClose,
  onRequirePinSetup,
  onSave,
}: ContactFormModalProps) {
  const insets = useSafeAreaInsets();
  const [isEditingHeader, setIsEditingHeader] = useState(
    Boolean(initialContact),
  );
  const [name, setName] = useState(initialContact?.name ?? '');
  const [icon, setIcon] = useState(
    initialContact?.icon ?? FALLBACK_CONTACT_ICON,
  );
  const [isPinned, setIsPinned] = useState(initialContact?.is_pinned ?? false);
  const [isLocked, setIsLocked] = useState(initialContact?.is_locked ?? false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setIsEditingHeader(Boolean(initialContact));
    setName(initialContact?.name ?? '');
    setIcon(initialContact?.icon ?? FALLBACK_CONTACT_ICON);
    setIsPinned(initialContact?.is_pinned ?? false);
    setIsLocked(initialContact?.is_locked ?? false);
    setError('');
    setSaving(false);
  }, [initialContact, visible]);

  const handleSave = async () => {
    setError('');
    if (!name.trim()) {
      setError('Nama kontak wajib diisi.');
      return;
    }
    if (isLocked && !hasPinConfigured) {
      setError('Atur Master PIN terlebih dahulu sebelum mengunci kontak.');
      return;
    }

    setSaving(true);
    try {
      Keyboard.dismiss();
      await onSave({
        name: name.trim(),
        icon: icon.trim() || FALLBACK_CONTACT_ICON,
        is_pinned: isPinned,
        is_locked: isLocked,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kontak.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SmoothPageModal
      visible={visible}
      onClose={onClose}
      backgroundColor={palette.bgSurface}
    >
      <View style={styles.fullModalRoot}>
        <View
          style={[
            styles.modalTopHeader,
            {
              backgroundColor: palette.bgSidebar,
              borderBottomColor: palette.borderDefault,
              paddingTop: Math.max(insets.top, 12) + 4,
            },
          ]}
        >
          <InteractiveButton
            isDark={palette.isDark}
            onPress={() => {
              Keyboard.dismiss();
              onClose();
            }}
            accessibilityLabel="Tutup dialog kontak"
            style={styles.headerIconBtn}
          >
            <X size={22} color={palette.inkPrimary} />
          </InteractiveButton>
          <Text style={[styles.modalTopTitle, { color: palette.inkPrimary }]}>
            {isEditingHeader ? 'Edit Kontak Catatan' : 'Tambah Kontak Catatan'}
          </Text>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.pollScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: 6 }}>
            <Text style={[styles.fieldLabel, { color: palette.inkPrimary }]}>
              Nama kontak / topik
            </Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Contoh: Proyek Klien, Ide Bisnis"
              placeholderTextColor={palette.inkSecondary}
              style={[
                styles.boxedInput,
                {
                  backgroundColor: palette.bgCanvas,
                  borderColor: palette.borderDefault,
                  color: palette.inkPrimary,
                },
              ]}
            />
          </View>

          <View style={{ gap: 8 }}>
            <Text style={[styles.fieldLabel, { color: palette.inkPrimary }]}>
              Ikon emoji
            </Text>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <TextInput
                value={icon}
                onChangeText={setIcon}
                maxLength={4}
                style={[
                  styles.emojiInput,
                  {
                    backgroundColor: palette.bgCanvas,
                    borderColor: palette.borderDefault,
                    color: palette.inkPrimary,
                  },
                ]}
              />
              <Text
                style={{ fontSize: 12, color: palette.inkSecondary, flex: 1 }}
              >
                Pilih cepat di bawah atau ketik emoji sendiri
              </Text>
            </View>
            <View style={styles.emojiGrid}>
              {PRESET_EMOJIS.map((em) => (
                <InteractiveButton
                  key={em}
                  isDark={palette.isDark}
                  scaleTo={0.92}
                  onPress={() => {
                    hapticLight();
                    setIcon(em);
                  }}
                  style={[
                    styles.emojiCell,
                    {
                      backgroundColor:
                        icon === em ? palette.accentSoft : palette.bgCanvas,
                      borderColor:
                        icon === em
                          ? palette.accentPrimary
                          : palette.borderDefault,
                    },
                  ]}
                  hoverStyle={{ borderColor: palette.accentPrimary }}
                >
                  <Text style={{ fontSize: 18 }}>{em}</Text>
                </InteractiveButton>
              ))}
            </View>
          </View>

          <View
            style={[
              styles.switchBox,
              {
                backgroundColor: palette.bgCanvas,
                borderColor: palette.borderDefault,
              },
            ]}
          >
            <Text style={[styles.switchLabel, { color: palette.inkPrimary }]}>
              Sematkan di daftar atas
            </Text>
            <Switch
              value={isPinned}
              onValueChange={setIsPinned}
              trackColor={{
                false: palette.borderStrong,
                true: palette.accentPrimary,
              }}
            />
          </View>

          <View
            style={[
              styles.switchBox,
              {
                backgroundColor: palette.bgCanvas,
                borderColor: palette.borderDefault,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.switchLabel, { color: palette.inkPrimary }]}>
                Kunci dengan Biometrik / PIN
              </Text>
              <Text
                style={[styles.switchSubLabel, { color: palette.inkSecondary }]}
              >
                Menyembunyikan pratinjau & memblokir screenshot
              </Text>
            </View>
            <Switch
              value={isLocked}
              onValueChange={setIsLocked}
              trackColor={{
                false: palette.borderStrong,
                true: palette.accentPrimary,
              }}
            />
          </View>

          {isLocked && !hasPinConfigured ? (
            <View
              style={[
                styles.warningBox,
                {
                  backgroundColor: palette.ideaBg,
                  borderColor: palette.ideaBorder,
                },
              ]}
            >
              <Text style={{ fontSize: 12, color: palette.ideaInk, flex: 1 }}>
                Master PIN belum diatur sebagai cadangan biometrik.
              </Text>
              <InteractiveButton
                isDark={palette.isDark}
                onPress={onRequirePinSetup}
                style={[
                  styles.smallBoxBtn,
                  {
                    backgroundColor: palette.bgSurface,
                    borderColor: palette.ideaBorder,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: palette.ideaInk,
                  }}
                >
                  Atur PIN
                </Text>
              </InteractiveButton>
            </View>
          ) : null}

          {error ? (
            <Text style={[styles.errorText, { color: palette.urgentInk }]}>
              {error}
            </Text>
          ) : null}

          <InteractiveButton
            disabled={saving}
            isDark={palette.isDark}
            scaleTo={0.98}
            onPress={() => void handleSave()}
            style={[
              styles.primaryFullBtn,
              { backgroundColor: palette.accentPrimary },
            ]}
          >
            <Text style={styles.primaryFullBtnText}>
              {saving
                ? 'Menyimpan...'
                : initialContact
                  ? 'Simpan Perubahan'
                  : 'Buat Kontak'}
            </Text>
          </InteractiveButton>

          <ModalKeyboardScrollSpacer extra={20} />
        </ScrollView>
      </View>
    </SmoothPageModal>
  );
}

// ============================================================================
// 4. Delete Contact Modal (2-Step Confirmation + Biometric/PIN if is_locked)
// ============================================================================

interface DeleteContactModalProps {
  contact: LocalContact | null;
  biometricAvailable: boolean;
  palette: ChatPadPalette;
  onClose: () => void;
  onConfirmDelete: (contact: LocalContact) => Promise<void>;
}

export function DeleteContactModal({
  contact,
  biometricAvailable,
  palette,
  onClose,
  onConfirmDelete,
}: DeleteContactModalProps) {
  const lastContactRef = useRef<LocalContact | null>(null);
  if (contact) {
    lastContactRef.current = contact;
  }
  const activeContact = contact ?? lastContactRef.current;
  const isVisible = Boolean(contact);

  const [step, setStep] = useState<1 | 2>(1);
  const [typedName, setTypedName] = useState('');
  const [pin, setPin] = useState('');
  const [verifiedBio, setVerifiedBio] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!contact) return;
    setStep(1);
    setTypedName('');
    setPin('');
    setVerifiedBio(false);
    setError('');
    setBusy(false);
  }, [contact]);

  if (!activeContact) return null;

  const handleBiometric = async () => {
    setError('');
    const res = await promptMobileBiometric(
      `Verifikasi hapus kontak "${activeContact.name}"`,
    );
    if (res.ok) {
      setVerifiedBio(true);
    } else {
      setError(res.error ?? 'Gunakan Master PIN di bawah.');
    }
  };

  const handleFinalDelete = async () => {
    setError('');
    if (typedName.trim() !== activeContact.name) {
      setError(`Ketik persis "${activeContact.name}" untuk konfirmasi akhir.`);
      return;
    }

    setBusy(true);
    try {
      if (activeContact.is_locked && !verifiedBio) {
        const check = await verifyMobileMasterPin(pin);
        if (!check.ok) {
          setError(check.error ?? 'Master PIN salah.');
          setBusy(false);
          return;
        }
      }
      await onConfirmDelete(activeContact);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus kontak.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SmoothCenterDialogModal
      visible={isVisible}
      onClose={onClose}
      palette={palette}
    >
      <View style={styles.dialogHeaderRow}>
        <Text style={[styles.dialogTitle, { color: palette.urgentInk }]}>
          Hapus Kontak ({step}/2)
        </Text>
        <InteractiveButton
          isDark={palette.isDark}
          onPress={onClose}
          accessibilityLabel="Tutup konfirmasi hapus"
          style={styles.smallIconTarget}
        >
          <X size={18} color={palette.inkSecondary} />
        </InteractiveButton>
      </View>

      {step === 1 ? (
        <View style={{ gap: 14 }}>
          <Text
            style={{
              fontSize: 14,
              color: palette.inkPrimary,
              lineHeight: 20,
            }}
          >
            Ruang {activeContact.icon} {activeContact.name} beserta seluruh
            catatan dan daftar tugas di dalamnya akan dihapus permanen.
          </Text>
          {activeContact.is_locked ? (
            <Text style={{ fontSize: 12, color: palette.urgentInk }}>
              Kontak ini terkunci. Langkah berikutnya wajib verifikasi
              Biometrik atau Master PIN.
            </Text>
          ) : null}
          <InteractiveButton
            isDark={palette.isDark}
            scaleTo={0.98}
            onPress={() => setStep(2)}
            style={[
              styles.primaryFullBtn,
              { backgroundColor: palette.urgentInk },
            ]}
          >
            <Text style={styles.primaryFullBtnText}>
              Lanjut ke Konfirmasi Akhir
            </Text>
          </InteractiveButton>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <View style={{ gap: 4 }}>
            <Text style={[styles.fieldLabel, { color: palette.inkPrimary }]}>
              Ketik ulang nama kontak: {activeContact.name}
            </Text>
            <TextInput
              value={typedName}
              onChangeText={setTypedName}
              placeholder={activeContact.name}
              placeholderTextColor={palette.inkSecondary}
              style={[
                styles.boxedInput,
                {
                  backgroundColor: palette.bgCanvas,
                  borderColor: palette.borderDefault,
                  color: palette.inkPrimary,
                },
              ]}
            />
          </View>

          {activeContact.is_locked && !verifiedBio ? (
            <View style={{ gap: 8 }}>
              {biometricAvailable ? (
                <InteractiveButton
                  isDark={palette.isDark}
                  scaleTo={0.98}
                  onPress={() => void handleBiometric()}
                  style={[
                    styles.secondaryFullBtn,
                    {
                      backgroundColor: palette.accentSoft,
                      borderColor: palette.todoCardBorder,
                    },
                  ]}
                >
                  <Fingerprint size={18} color={palette.accentInk} />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: palette.accentInk,
                    }}
                  >
                    Verifikasi Biometrik
                  </Text>
                </InteractiveButton>
              ) : null}
              <View style={{ gap: 4 }}>
                <Text
                  style={[styles.fieldLabel, { color: palette.inkPrimary }]}
                >
                  Master PIN
                </Text>
                <TextInput
                  value={pin}
                  onChangeText={setPin}
                  secureTextEntry
                  keyboardType="number-pad"
                  placeholder="4-8 angka PIN"
                  placeholderTextColor={palette.inkSecondary}
                  style={[
                    styles.boxedInput,
                    {
                      backgroundColor: palette.bgCanvas,
                      borderColor: palette.borderDefault,
                      color: palette.inkPrimary,
                    },
                  ]}
                />
              </View>
            </View>
          ) : null}

          {error ? (
            <Text style={[styles.errorText, { color: palette.urgentInk }]}>
              {error}
            </Text>
          ) : null}

          <InteractiveButton
            disabled={busy}
            isDark={palette.isDark}
            scaleTo={0.98}
            onPress={() => void handleFinalDelete()}
            style={[
              styles.primaryFullBtn,
              { backgroundColor: palette.urgentInk },
            ]}
          >
            <Text style={styles.primaryFullBtnText}>
              {busy ? 'Menghapus...' : 'Hapus Kontak Permanen'}
            </Text>
          </InteractiveButton>
        </View>
      )}
    </SmoothCenterDialogModal>
  );
}

// ============================================================================
// 5. Forward Message Modal
// ============================================================================

interface ForwardMessageModalProps {
  message: LocalMessage | null;
  contacts: LocalContact[];
  palette: ChatPadPalette;
  onClose: () => void;
  onForwardTo: (targetContactId: string) => Promise<void>;
}

export function ForwardMessageModal({
  message,
  contacts,
  palette,
  onClose,
  onForwardTo,
}: ForwardMessageModalProps) {
  const lastMessageRef = useRef<LocalMessage | null>(null);
  if (message) {
    lastMessageRef.current = message;
  }
  const activeMessage = message ?? lastMessageRef.current;
  const isVisible = Boolean(message);

  if (!activeMessage) return null;

  return (
    <SmoothBottomSheetModal
      visible={isVisible}
      onClose={onClose}
      palette={palette}
    >
      <View style={styles.dialogHeaderRow}>
        <Text style={[styles.dialogTitle, { color: palette.inkPrimary }]}>
          Teruskan ke Kontak Lain
        </Text>
        <InteractiveButton
          isDark={palette.isDark}
          onPress={onClose}
          accessibilityLabel="Tutup dialog teruskan"
          style={styles.smallIconTarget}
        >
          <X size={18} color={palette.inkSecondary} />
        </InteractiveButton>
      </View>

      <ScrollView style={{ maxHeight: 300 }}>
        <View style={{ gap: 8 }}>
          {contacts.map((c) => (
            <InteractiveContactRow
              key={c.id}
              palette={palette}
              onPress={() => {
                hapticLight();
                void onForwardTo(c.id).then(onClose);
              }}
              style={styles.forwardContactRow}
            >
              <Text style={{ fontSize: 18 }}>{c.icon}</Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.forwardContactName,
                  { color: palette.inkPrimary },
                ]}
              >
                {c.name}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: palette.accentPrimary,
                }}
              >
                Kirim
              </Text>
            </InteractiveContactRow>
          ))}
        </View>
      </ScrollView>
    </SmoothBottomSheetModal>
  );
}

// ============================================================================
// 6. Security Settings Modal (Master PIN via SecureStore + App Lock)
// ============================================================================

interface SecuritySettingsModalProps {
  visible: boolean;
  status: MobileSecurityStatus;
  otaReady?: boolean;
  onOtaReady?: () => void;
  palette: ChatPadPalette;
  onClose: () => void;
  onRefreshStatus: () => Promise<void>;
  onLockNow: () => void;
}

export function SecuritySettingsModal({
  visible,
  status,
  otaReady = false,
  onOtaReady,
  palette,
  onClose,
  onRefreshStatus,
  onLockNow,
}: SecuritySettingsModalProps) {
  const insets = useSafeAreaInsets();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [enableAppLock, setEnableAppLock] = useState(status.appLockEnabled);
  const [verifyPinForLock, setVerifyPinForLock] = useState('');
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaMessage, setOtaMessage] = useState<string | null>(null);
  const otaInfo = getMobileOtaInfo();

  useEffect(() => {
    if (!visible) return;
    setCurrentPin('');
    setNewPin('');
    setEnableAppLock(status.appLockEnabled);
    setVerifyPinForLock('');
    setFeedback(null);
    setSaving(false);
    setOtaChecking(false);
    setOtaMessage(null);
  }, [status.appLockEnabled, visible]);

  const handleManualOtaCheck = async () => {
    setOtaChecking(true);
    setOtaMessage(null);
    try {
      const res = await checkAndFetchMobileOta();
      setOtaMessage(res.message);
      if (res.status === 'ready') {
        onOtaReady?.();
      }
    } finally {
      setOtaChecking(false);
    }
  };

  const handleSavePin = async () => {
    setFeedback(null);
    setSaving(true);
    try {
      const res = await setupMobileMasterPin({
        pin: newPin,
        currentPin: status.hasPin ? currentPin : undefined,
        enableAppLock,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error ?? 'Gagal menyimpan PIN.' });
        return;
      }
      setCurrentPin('');
      setNewPin('');
      await onRefreshStatus();
      setFeedback({
        ok: true,
        text: 'Master PIN disimpan di penyimpanan terenkripsi perangkat.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAppLock = async (next: boolean) => {
    setFeedback(null);
    if (!verifyPinForLock.trim()) {
      setFeedback({
        ok: false,
        text: 'Masukkan Master PIN pada kolom konfirmasi di bawah sakelar.',
      });
      return;
    }
    const res = await setMobileAppLock({
      enabled: next,
      pin: verifyPinForLock,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error ?? 'Master PIN salah.' });
      return;
    }
    setVerifyPinForLock('');
    await onRefreshStatus();
    setFeedback({
      ok: true,
      text: next ? 'App Lock diaktifkan.' : 'App Lock dinonaktifkan.',
    });
  };

  return (
    <SmoothPageModal
      visible={visible}
      onClose={onClose}
      backgroundColor={palette.bgSurface}
    >
      <View style={styles.fullModalRoot}>
        <View
          style={[
            styles.modalTopHeader,
            {
              backgroundColor: palette.bgSidebar,
              borderBottomColor: palette.borderDefault,
              paddingTop: Math.max(insets.top, 12) + 4,
            },
          ]}
        >
          <InteractiveButton
            isDark={palette.isDark}
            onPress={() => {
              Keyboard.dismiss();
              onClose();
            }}
            accessibilityLabel="Tutup pengaturan keamanan"
            style={styles.headerIconBtn}
          >
            <X size={22} color={palette.inkPrimary} />
          </InteractiveButton>
          <ShieldCheck size={18} color={palette.accentPrimary} />
          <Text style={[styles.modalTopTitle, { color: palette.inkPrimary }]}>
            Keamanan Biometrik & PIN
          </Text>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.pollScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={[
              styles.infoCard,
              {
                backgroundColor: palette.bgCanvas,
                borderColor: palette.borderDefault,
              },
            ]}
          >
            <Text style={{ fontSize: 12, color: palette.inkSecondary }}>
              Penyimpanan PIN:{' '}
              <Text style={{ fontWeight: '700', color: palette.inkPrimary }}>
                {status.secureHardwareBacked
                  ? 'Expo SecureStore (Keystore/Keychain)'
                  : 'Penyimpanan Lokal'}
              </Text>
            </Text>
            <Text style={{ fontSize: 12, color: palette.inkSecondary }}>
              Sensor Biometrik:{' '}
              <Text style={{ fontWeight: '700', color: palette.inkPrimary }}>
                {status.biometricAvailable ? 'Tersedia & Aktif' : 'Gunakan PIN'}
              </Text>
            </Text>
          </View>

          <View
            style={[
              styles.infoCard,
              {
                backgroundColor: palette.bgCanvas,
                borderColor: palette.borderDefault,
                gap: 8,
              },
            ]}
          >
            <Text style={[styles.fieldLabel, { color: palette.inkPrimary }]}>
              Pembaruan Aplikasi (EAS OTA Update)
            </Text>
            <Text style={{ fontSize: 12, color: palette.inkSecondary }}>
              Runtime: {otaInfo.runtimeVersion} · Channel: {otaInfo.channel} · Paket:{' '}
              {otaInfo.updateId}
            </Text>
            {otaMessage ? (
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '600',
                  color: otaReady ? palette.accentInk : palette.inkPrimary,
                }}
              >
                {otaMessage}
              </Text>
            ) : null}
            {otaReady ? (
              <InteractiveButton
                isDark={palette.isDark}
                scaleTo={0.98}
                onPress={() => void applyMobileOtaReload()}
                style={[
                  styles.primaryFullBtn,
                  { backgroundColor: palette.accentPrimary },
                ]}
              >
                <Text style={styles.primaryFullBtnText}>
                  Muat Ulang & Terapkan OTA Sekarang
                </Text>
              </InteractiveButton>
            ) : (
              <InteractiveButton
                disabled={otaChecking}
                isDark={palette.isDark}
                scaleTo={0.98}
                onPress={() => void handleManualOtaCheck()}
                style={[
                  styles.secondaryFullBtn,
                  {
                    backgroundColor: palette.bgSurface,
                    borderColor: palette.borderDefault,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '700',
                    color: palette.inkPrimary,
                  }}
                >
                  {otaChecking
                    ? 'Memeriksa pembaruan...'
                    : 'Periksa Pembaruan OTA'}
                </Text>
              </InteractiveButton>
            )}
          </View>

          {status.hasPin ? (
            <View
              style={[
                styles.infoCard,
                {
                  backgroundColor: palette.bgCanvas,
                  borderColor: palette.borderDefault,
                  gap: 10,
                },
              ]}
            >
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.switchLabel, { color: palette.inkPrimary }]}
                  >
                    App Lock (Kunci Saat Buka)
                  </Text>
                  <Text
                    style={[
                      styles.switchSubLabel,
                      { color: palette.inkSecondary },
                    ]}
                  >
                    Wajib sidik jari / wajah atau PIN saat membuka ChatPad
                  </Text>
                </View>
                <Switch
                  value={status.appLockEnabled}
                  onValueChange={(next) => void handleToggleAppLock(next)}
                  trackColor={{
                    false: palette.borderStrong,
                    true: palette.accentPrimary,
                  }}
                />
              </View>

              <View style={{ gap: 4 }}>
                <Text
                  style={[styles.fieldLabel, { color: palette.inkPrimary }]}
                >
                  PIN konfirmasi perubahan App Lock
                </Text>
                <TextInput
                  value={verifyPinForLock}
                  onChangeText={setVerifyPinForLock}
                  secureTextEntry
                  keyboardType="number-pad"
                  placeholder="Masukkan Master PIN saat ini"
                  placeholderTextColor={palette.inkSecondary}
                  style={[
                    styles.boxedInput,
                    {
                      backgroundColor: palette.bgSurface,
                      borderColor: palette.borderDefault,
                      color: palette.inkPrimary,
                    },
                  ]}
                />
              </View>

              <InteractiveButton
                isDark={palette.isDark}
                scaleTo={0.98}
                onPress={() => {
                  Keyboard.dismiss();
                  onLockNow();
                  onClose();
                }}
                style={[
                  styles.secondaryFullBtn,
                  {
                    backgroundColor: palette.bgSubtle,
                    borderColor: palette.borderDefault,
                  },
                ]}
              >
                <Lock size={15} color={palette.inkPrimary} />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '700',
                    color: palette.inkPrimary,
                  }}
                >
                  Kunci Aplikasi Sekarang
                </Text>
              </InteractiveButton>
            </View>
          ) : null}

          <View style={{ gap: 12 }}>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <KeyRound size={15} color={palette.inkSecondary} />
              <Text style={[styles.fieldLabel, { color: palette.inkPrimary }]}>
                {status.hasPin ? 'Ubah Master PIN' : 'Buat Master PIN Baru'}
              </Text>
            </View>

            {status.hasPin ? (
              <View style={{ gap: 4 }}>
                <Text
                  style={[styles.fieldLabel, { color: palette.inkSecondary }]}
                >
                  Master PIN lama
                </Text>
                <TextInput
                  value={currentPin}
                  onChangeText={setCurrentPin}
                  secureTextEntry
                  keyboardType="number-pad"
                  placeholder="4-8 angka"
                  placeholderTextColor={palette.inkSecondary}
                  style={[
                    styles.boxedInput,
                    {
                      backgroundColor: palette.bgCanvas,
                      borderColor: palette.borderDefault,
                      color: palette.inkPrimary,
                    },
                  ]}
                />
              </View>
            ) : null}

            <View style={{ gap: 4 }}>
              <Text
                style={[styles.fieldLabel, { color: palette.inkSecondary }]}
              >
                Master PIN baru (4-8 angka)
              </Text>
              <TextInput
                value={newPin}
                onChangeText={setNewPin}
                secureTextEntry
                keyboardType="number-pad"
                placeholder="Contoh: 123456"
                placeholderTextColor={palette.inkSecondary}
                style={[
                  styles.boxedInput,
                  {
                    backgroundColor: palette.bgCanvas,
                    borderColor: palette.borderDefault,
                    color: palette.inkPrimary,
                  },
                ]}
              />
            </View>

            {!status.hasPin ? (
              <View style={styles.switchRow}>
                <Text
                  style={{ fontSize: 13, color: palette.inkPrimary, flex: 1 }}
                >
                  Langsung aktifkan App Lock saat aplikasi dibuka
                </Text>
                <Switch
                  value={enableAppLock}
                  onValueChange={setEnableAppLock}
                  trackColor={{
                    false: palette.borderStrong,
                    true: palette.accentPrimary,
                  }}
                />
              </View>
            ) : null}

            {feedback ? (
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '600',
                  color: feedback.ok
                    ? palette.accentPrimary
                    : palette.urgentInk,
                }}
              >
                {feedback.text}
              </Text>
            ) : null}

            <InteractiveButton
              disabled={saving}
              isDark={palette.isDark}
              scaleTo={0.98}
              onPress={() => void handleSavePin()}
              style={[
                styles.primaryFullBtn,
                { backgroundColor: palette.accentPrimary },
              ]}
            >
              <Text style={styles.primaryFullBtnText}>
                {saving ? 'Menyimpan...' : 'Simpan Master PIN'}
              </Text>
            </InteractiveButton>
          </View>

          <ModalKeyboardScrollSpacer extra={20} />
        </ScrollView>
      </View>
    </SmoothPageModal>
  );
}

const styles = StyleSheet.create({
  fullBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  sheetOuterWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetDimLayer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.52)',
  },
  sheetDismissArea: {
    flex: 1,
  },
  bottomSheetCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 12,
  },
  sheetGrabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  sheetPreview: {
    fontSize: 12,
    textAlign: 'center',
  },
  sheetActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    minHeight: 48,
    overflow: 'hidden',
  },
  sheetActionLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  fullModalRoot: {
    flex: 1,
  },
  modalTopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    paddingTop: Platform.OS === 'android' ? 36 : 12,
    borderBottomWidth: 1,
  },
  headerIconBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  modalTopTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  pollScrollContent: {
    padding: 20,
    gap: 22,
  },
  pollSectionLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  pollUnderlinedInput: {
    borderBottomWidth: 2,
    paddingVertical: 10,
    fontSize: 15,
  },
  pollOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    minHeight: 48,
    gap: 8,
  },
  pollRowNumber: {
    fontSize: 12,
    width: 22,
    fontVariant: ['tabular-nums'],
  },
  pollOptionInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 10,
  },
  pollRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  smallIconTarget: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 48,
  },
  switchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  switchLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  switchSubLabel: {
    fontSize: 12,
  },
  pollBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  pollCountHint: {
    fontSize: 12,
  },
  pollSendFab: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  boxedInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    minHeight: 46,
  },
  emojiInput: {
    width: 64,
    textAlign: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    fontSize: 22,
    minHeight: 46,
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  emojiCell: {
    width: 48,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  smallBoxBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
  },
  primaryFullBtn: {
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    overflow: 'hidden',
  },
  primaryFullBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryFullBtn: {
    minHeight: 46,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  centerDialogOuter: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  centerDialogCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  dialogHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dialogTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  forwardContactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 50,
  },
  forwardContactName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  infoCard: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4,
  },
});
