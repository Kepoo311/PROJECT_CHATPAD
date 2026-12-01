import {
  extractUrls,
  formatMessagePreview,
  parseTodoList,
  type LocalMessage,
  type Message,
} from '@chatpad/shared';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CornerUpLeft,
  ExternalLink,
  Lightbulb,
  MoreHorizontal,
  Pin,
} from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  ReduceMotion,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { ChatPadPalette } from '../theme/tokens';
import {
  isPressableHovered,
  useAppReducedMotion,
} from './interactive-pressable';

interface MessageCardProps {
  message: LocalMessage;
  parentMessage: Message | null;
  replyCount: number;
  isHighlighted: boolean;
  palette: ChatPadPalette;
  onToggleTodoItem: (message: LocalMessage, itemId: string) => void;
  onSetAllTodoItems: (message: LocalMessage, completed: boolean) => void;
  onSwipeReply: (message: LocalMessage) => void;
  onOpenContextMenu: (message: LocalMessage) => void;
  onJumpToMessage: (messageId: string) => void;
}

const SWIPE_REPLY_THRESHOLD = 52;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const MONO_FONT = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

function project(velocity: number, decelerationRate = 0.998): number {
  'worklet';
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

function rubberband(
  overshoot: number,
  dimension: number,
  constant = 0.55,
): number {
  'worklet';
  return (
    (overshoot * dimension * constant) /
    (dimension + constant * Math.abs(overshoot))
  );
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

export function MessageCard({
  message,
  parentMessage,
  replyCount,
  isHighlighted,
  palette,
  onToggleTodoItem,
  onSetAllTodoItems,
  onSwipeReply,
  onOpenContextMenu,
  onJumpToMessage,
}: MessageCardProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const reducedMotion = useAppReducedMotion();

  const todoList = useMemo(
    () =>
      message.type === 'todo'
        ? parseTodoList(message.content, message.is_completed)
        : null,
    [message.content, message.is_completed, message.type],
  );

  const urls = useMemo(
    () => extractUrls(message.content),
    [message.content],
  );

  const triggerDetentHaptic = useCallback(() => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, []);

  const commitSwipeReply = useCallback(() => {
    onSwipeReply(message);
  }, [message, onSwipeReply]);

  // UI-thread WhatsApp-style bubble press compression & highlight (works on quick taps + inner controls)
  const pressScale = useSharedValue(1);
  const pressOverlayOpacity = useSharedValue(0);
  const touchTrackRef = useRef({
    startX: 0,
    startY: 0,
    startTime: 0,
    cancelled: false,
  });

  const handleTouchStart = useCallback(
    (e: GestureResponderEvent) => {
      const { pageX, pageY } = e.nativeEvent;
      touchTrackRef.current = {
        startX: pageX,
        startY: pageY,
        startTime: Date.now(),
        cancelled: false,
      };
      pressOverlayOpacity.set(
        withTiming(1, {
          duration: 80,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      if (!reducedMotion) {
        pressScale.set(
          withTiming(0.962, {
            duration: 85,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
    },
    [pressOverlayOpacity, pressScale, reducedMotion],
  );

  const handleTouchMove = useCallback(
    (e: GestureResponderEvent) => {
      if (touchTrackRef.current.cancelled) return;
      const { pageX, pageY } = e.nativeEvent;
      const dx = Math.abs(pageX - touchTrackRef.current.startX);
      const dy = Math.abs(pageY - touchTrackRef.current.startY);
      if (dx > 8 || dy > 8) {
        touchTrackRef.current.cancelled = true;
        pressOverlayOpacity.set(
          withTiming(0, {
            duration: 120,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        );
        pressScale.set(
          withTiming(1, {
            duration: 120,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
    },
    [pressOverlayOpacity, pressScale],
  );

  const handleTouchFinish = useCallback(() => {
    if (touchTrackRef.current.cancelled) return;
    touchTrackRef.current.cancelled = true;
    const elapsed = Date.now() - touchTrackRef.current.startTime;
    const remaining = Math.max(0, 85 - elapsed);

    if (remaining > 10) {
      pressOverlayOpacity.set(
        withSequence(
          withTiming(1, {
            duration: remaining,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
          withTiming(0, {
            duration: 170,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        ),
      );
      if (!reducedMotion) {
        pressScale.set(
          withSequence(
            withTiming(0.962, {
              duration: remaining,
              easing: EASE_OUT,
              reduceMotion: ReduceMotion.Never,
            }),
            withTiming(1, {
              duration: 165,
              easing: EASE_OUT,
              reduceMotion: ReduceMotion.Never,
            }),
          ),
        );
      }
    } else {
      pressOverlayOpacity.set(
        withTiming(0, {
          duration: 165,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      if (!reducedMotion) {
        pressScale.set(
          withTiming(1, {
            duration: 165,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
    }
  }, [pressOverlayOpacity, pressScale, reducedMotion]);

  const handleLongPress = useCallback(() => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    onOpenContextMenu(message);
  }, [message, onOpenContextMenu]);

  const handleCopyCode = async () => {
    await Clipboard.setStringAsync(message.content);
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  // UI-thread Swipe-to-Reply Gesture (rightward drag reveals reply icon)
  const translateX = useSharedValue(0);
  const startX = useSharedValue(0);
  const crossed = useSharedValue(false);

  useAnimatedReaction(
    () => translateX.get() >= SWIPE_REPLY_THRESHOLD,
    (isOver, wasOver) => {
      if (isOver && !wasOver && !crossed.get()) {
        crossed.set(true);
        scheduleOnRN(triggerDetentHaptic);
      } else if (!isOver && wasOver) {
        crossed.set(false);
      }
    },
  );

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!reducedMotion)
        .activeOffsetX([14, 999])
        .failOffsetY([-12, 12])
        .onStart(() => {
          startX.set(translateX.get());
          pressScale.set(1);
          pressOverlayOpacity.set(0);
        })
        .onUpdate((e) => {
          const raw = Math.max(0, startX.get() + e.translationX);
          const next = raw <= 60 ? raw : 60 + rubberband(raw - 60, 110);
          translateX.set(next);
        })
        .onEnd((e) => {
          const projected =
            translateX.get() + Math.max(0, project(e.velocityX)) * 0.18;
          if (projected >= SWIPE_REPLY_THRESHOLD) {
            scheduleOnRN(commitSwipeReply);
          }
          translateX.set(
            withSpring(0, {
              duration: 300,
              dampingRatio: 0.85,
              velocity: e.velocityX,
              reduceMotion: ReduceMotion.Never,
            }),
          );
        }),
    [
      commitSwipeReply,
      pressOverlayOpacity,
      pressScale,
      reducedMotion,
      startX,
      translateX,
    ],
  );

  // Translate first, then scale (per expo-animation transform order rule)
  const cardAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { scale: pressScale.get() },
    ],
  }));

  const pressOverlayAnimatedStyle = useAnimatedStyle(() => ({
    opacity: pressOverlayOpacity.get(),
  }));

  const replyBadgeAnimatedStyle = useAnimatedStyle(() => {
    const x = translateX.get();
    return {
      opacity: interpolate(
        x,
        [8, SWIPE_REPLY_THRESHOLD],
        [0, 1],
        Extrapolation.CLAMP,
      ),
      transform: [
        {
          scale: interpolate(
            x,
            [8, SWIPE_REPLY_THRESHOLD],
            [0.9, 1],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

  const isReply = Boolean(message.reply_to_id);
  const isUrgentTodo = message.type === 'todo' && message.is_priority;
  const isIdea = message.type === 'idea';
  const isWideCard = message.type === 'todo' || message.type === 'code';

  let cardBg = isReply && message.type === 'note'
    ? palette.accentSoft
    : palette.bgSurface;
  let cardBorder = isReply && message.type === 'note'
    ? palette.todoCardBorder
    : palette.borderDefault;
  if (message.type === 'todo') {
    cardBg = palette.todoCardBg;
    cardBorder = palette.todoCardBorder;
  } else if (isIdea) {
    cardBg = palette.ideaBg;
    cardBorder = palette.ideaBorder;
  }

  const bubblePressTint = palette.isDark
    ? 'rgba(255, 255, 255, 0.09)'
    : 'rgba(20, 99, 74, 0.10)';
  const rowHoverBg = palette.isDark
    ? 'rgba(255, 255, 255, 0.06)'
    : 'rgba(20, 99, 74, 0.07)';
  const rowPressBg = palette.isDark
    ? 'rgba(255, 255, 255, 0.13)'
    : 'rgba(20, 99, 74, 0.14)';

  return (
    <View style={styles.rowWrapper}>
      {/* Swipe-to-Reply Indicator Behind Bubble */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.swipeReplyBadge,
          { backgroundColor: palette.accentSoft },
          replyBadgeAnimatedStyle,
        ]}
      >
        <CornerUpLeft size={18} color={palette.accentInk} />
      </Animated.View>

      <GestureDetector gesture={panGesture}>
        <Animated.View
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchFinish}
          onTouchCancel={handleTouchFinish}
          style={[
            styles.cardContainer,
            isReply ? styles.cardContainerReply : styles.cardContainerNote,
            isWideCard && styles.cardContainerWide,
            cardAnimatedStyle,
          ]}
        >
          <Pressable
            onLongPress={handleLongPress}
            delayLongPress={260}
            unstable_pressDelay={0}
            style={(state) => {
              const hovered = isPressableHovered(state);
              return [
                styles.card,
                isReply ? styles.cardReplyCorner : styles.cardNoteCorner,
                {
                  backgroundColor: cardBg,
                  borderColor: isHighlighted
                    ? palette.accentPrimary
                    : hovered
                      ? palette.borderStrong
                      : cardBorder,
                  borderWidth: isHighlighted ? 2 : 1,
                },
                isUrgentTodo &&
                  !todoList?.allCompleted && {
                    borderLeftWidth: 4,
                    borderLeftColor: palette.urgentInk,
                  },
              ];
            }}
          >
            {/* WhatsApp-style tactile pressed tint overlay */}
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: bubblePressTint },
                pressOverlayAnimatedStyle,
              ]}
            />

            <View style={styles.cardInner}>
              {/* Parent Reply Quote (Progress Thread) */}
              {message.reply_to_id ? (
                <Pressable
                  disabled={!parentMessage}
                  onPress={() => {
                    if (parentMessage) onJumpToMessage(parentMessage.id);
                  }}
                  style={(state) => {
                    const hovered = isPressableHovered(state);
                    return [
                      styles.replyQuoteBox,
                      {
                        backgroundColor: state.pressed
                          ? rowPressBg
                          : hovered
                            ? rowHoverBg
                            : palette.bgSubtle,
                        borderColor: hovered
                          ? palette.borderStrong
                          : palette.borderDefault,
                      },
                    ];
                  }}
                >
                  <CornerUpLeft size={14} color={palette.inkSecondary} />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.replyQuoteText,
                      { color: palette.inkSecondary },
                    ]}
                  >
                    {parentMessage
                      ? `Membalas: ${formatMessagePreview(parentMessage, 64)}`
                      : 'Pesan asal telah dihapus'}
                  </Text>
                </Pressable>
              ) : null}

              {/* Status Badges (Prioritas, Ide, Disematkan) */}
              {isUrgentTodo || isIdea || message.is_pinned ? (
                <View style={styles.badgeRow}>
                  {isUrgentTodo ? (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: palette.bgSurface,
                          borderColor: palette.urgentBorder,
                        },
                      ]}
                    >
                      <AlertTriangle size={12} color={palette.urgentInk} />
                      <Text
                        style={[styles.badgeText, { color: palette.urgentInk }]}
                      >
                        Prioritas
                      </Text>
                    </View>
                  ) : null}

                  {isIdea ? (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: palette.bgSurface,
                          borderColor: palette.ideaBorder,
                        },
                      ]}
                    >
                      <Lightbulb size={12} color={palette.ideaInk} />
                      <Text
                        style={[styles.badgeText, { color: palette.ideaInk }]}
                      >
                        Ide
                      </Text>
                    </View>
                  ) : null}

                  {message.is_pinned ? (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: palette.accentSoft,
                          borderColor: palette.todoCardBorder,
                        },
                      ]}
                    >
                      <Pin size={11} color={palette.accentInk} />
                      <Text
                        style={[styles.badgeText, { color: palette.accentInk }]}
                      >
                        Disematkan
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Body by Message Type */}
              {message.type === 'todo' && todoList ? (
                <View style={styles.todoSection}>
                  <View style={{ gap: 4 }}>
                    <Text
                      selectable
                      style={[styles.todoTitle, { color: palette.inkPrimary }]}
                    >
                      {todoList.title}
                    </Text>
                    <View style={styles.todoSubtitleRow}>
                      <CheckCircle2 size={14} color={palette.todoFillBg} />
                      <Text
                        style={[
                          styles.todoSubtitleText,
                          { color: palette.inkSecondary },
                        ]}
                      >
                        {todoList.allCompleted
                          ? `Semua tugas selesai (${todoList.completedCount}/${todoList.totalCount})`
                          : `Centang tugas yang selesai (${todoList.completedCount}/${todoList.totalCount})`}
                      </Text>
                    </View>
                  </View>

                  <View style={{ gap: 4 }}>
                    {todoList.items.map((item) => (
                      <Pressable
                        key={item.id}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: item.completed }}
                        accessibilityLabel={
                          item.completed
                            ? `Tandai belum selesai: ${item.text}`
                            : `Tandai selesai: ${item.text}`
                        }
                        onPress={() => {
                          if (Platform.OS !== 'web') {
                            void Haptics.selectionAsync();
                          }
                          onToggleTodoItem(message, item.id);
                        }}
                        onLongPress={handleLongPress}
                        style={(state) => {
                          const hovered = isPressableHovered(state);
                          return [
                            styles.todoOptionRow,
                            (state.pressed || hovered) && {
                              backgroundColor: state.pressed
                                ? rowPressBg
                                : rowHoverBg,
                              borderRadius: 10,
                            },
                          ];
                        }}
                      >
                        <View
                          style={[
                            styles.todoCircle,
                            item.completed
                              ? {
                                  backgroundColor: palette.todoFillBg,
                                  borderColor: palette.todoFillBg,
                                }
                              : {
                                  backgroundColor: 'transparent',
                                  borderColor: palette.inkSecondary,
                                },
                          ]}
                        >
                          {item.completed ? (
                            <Check size={12} color="#ffffff" strokeWidth={3} />
                          ) : null}
                        </View>

                        <View style={styles.todoOptionRight}>
                          <View style={styles.todoOptionTopLine}>
                            <Text
                              style={[
                                styles.todoOptionText,
                                {
                                  color: item.completed
                                    ? palette.inkSecondary
                                    : palette.inkPrimary,
                                  textDecorationLine: item.completed
                                    ? 'line-through'
                                    : 'none',
                                },
                              ]}
                            >
                              {item.text}
                            </Text>
                            <Text
                              style={[
                                styles.todoOptionCount,
                                { color: palette.inkSecondary },
                              ]}
                            >
                              {item.completed ? '1' : '0'}
                            </Text>
                          </View>

                          <View
                            style={[
                              styles.todoBarTrack,
                              { backgroundColor: palette.todoTrackBg },
                            ]}
                          >
                            <View
                              style={[
                                styles.todoBarFill,
                                {
                                  backgroundColor: palette.todoFillBg,
                                  width: item.completed ? '100%' : '0%',
                                },
                              ]}
                            />
                          </View>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : message.type === 'code' ? (
                <View
                  style={[
                    styles.codeBlock,
                    {
                      backgroundColor: palette.codeBg,
                      borderColor: palette.codeBorder,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.codeHeader,
                      {
                        backgroundColor: palette.codeHeaderBg,
                        borderBottomColor: palette.codeBorder,
                      },
                    ]}
                  >
                    <Text style={[styles.codeLabel, { fontFamily: MONO_FONT }]}>
                      Kode
                    </Text>
                    <Pressable
                      onPress={() => void handleCopyCode()}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Salin kode"
                      style={(state) => {
                        const hovered = isPressableHovered(state);
                        return [
                          styles.copyCodeButton,
                          hovered && { backgroundColor: '#31403c' },
                          state.pressed && {
                            backgroundColor: '#3b4d48',
                            transform: [{ scale: 0.96 }],
                          },
                        ];
                      }}
                    >
                      {copiedCode ? (
                        <>
                          <Check size={14} color="#5fe0b7" />
                          <Text style={styles.copyCodeText}>Tersalin</Text>
                        </>
                      ) : (
                        <>
                          <Copy size={14} color="#ecf0ee" />
                          <Text style={styles.copyCodeText}>Salin kode</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                  <Text
                    selectable
                    style={[
                      styles.codeContent,
                      { color: palette.codeInk, fontFamily: MONO_FONT },
                    ]}
                  >
                    {message.content}
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 8 }}>
                  <Text
                    selectable
                    style={[styles.noteText, { color: palette.inkPrimary }]}
                  >
                    {message.content}
                  </Text>

                  {urls.length > 0 ? (
                    <View style={styles.urlChipList}>
                      {urls.map((url) => {
                        let host = url;
                        try {
                          host = new URL(url).hostname;
                        } catch {
                          host = url;
                        }
                        return (
                          <Pressable
                            key={url}
                            accessibilityRole="link"
                            accessibilityLabel={`Buka tautan ${host}`}
                            onPress={() => void Linking.openURL(url)}
                            style={(state) => {
                              const hovered = isPressableHovered(state);
                              return [
                                styles.urlChip,
                                {
                                  backgroundColor: state.pressed
                                    ? rowPressBg
                                    : hovered
                                      ? rowHoverBg
                                      : palette.bgSubtle,
                                  borderColor: hovered
                                    ? palette.accentPrimary
                                    : palette.borderDefault,
                                },
                              ];
                            }}
                          >
                            <ExternalLink
                              size={14}
                              color={palette.accentPrimary}
                            />
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.urlChipText,
                                { color: palette.inkPrimary },
                              ]}
                            >
                              Buka {host}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              )}

              {/* Footer Metadata + Quick Options Trigger */}
              <View
                style={[
                  styles.footerRow,
                  { borderTopColor: palette.borderDefault },
                ]}
              >
                <View style={styles.metaRow}>
                  <Text
                    style={[styles.metaText, { color: palette.inkSecondary }]}
                  >
                    {formatTime(message.created_at)}
                  </Text>
                  {message.is_edited ? (
                    <Text
                      style={[
                        styles.metaTextItalic,
                        { color: palette.inkSecondary },
                      ]}
                    >
                      diedit
                    </Text>
                  ) : null}
                  {replyCount > 0 ? (
                    <View
                      style={[
                        styles.progressCountChip,
                        { backgroundColor: palette.bgSubtle },
                      ]}
                    >
                      <Text
                        style={[
                          styles.progressCountText,
                          { color: palette.inkPrimary },
                        ]}
                      >
                        {replyCount} log progres
                      </Text>
                    </View>
                  ) : null}
                  {message.sync_status === 'pending_upsert' ? (
                    <Text
                      style={[styles.metaText, { color: palette.inkSecondary }]}
                    >
                      Tertunda
                    </Text>
                  ) : null}
                </View>

                <Pressable
                  onPress={handleLongPress}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Buka menu opsi pesan"
                  style={(state) => {
                    const hovered = isPressableHovered(state);
                    return [
                      styles.moreBtn,
                      (state.pressed || hovered) && {
                        backgroundColor: state.pressed
                          ? rowPressBg
                          : rowHoverBg,
                        borderRadius: 8,
                      },
                    ];
                  }}
                >
                  <MoreHorizontal size={18} color={palette.inkSecondary} />
                </Pressable>
              </View>
            </View>

            {/* Poll-Style Bottom Action Bar for Multi-Todo Cards */}
            {message.type === 'todo' && todoList ? (
              <View
                style={[
                  styles.todoBottomBar,
                  { borderTopColor: palette.todoCardBorder },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    if (Platform.OS !== 'web') {
                      void Haptics.impactAsync(
                        Haptics.ImpactFeedbackStyle.Light,
                      );
                    }
                    onSetAllTodoItems(message, !todoList.allCompleted);
                  }}
                  style={(state) => {
                    const hovered = isPressableHovered(state);
                    return [
                      styles.todoBottomBtn,
                      (state.pressed || hovered) && {
                        backgroundColor: state.pressed
                          ? rowPressBg
                          : rowHoverBg,
                        borderRadius: 8,
                      },
                    ];
                  }}
                >
                  <Text
                    style={[
                      styles.todoBottomBtnText,
                      {
                        color: palette.isDark
                          ? palette.accentInk
                          : palette.accentPrimary,
                      },
                    ]}
                  >
                    {todoList.allCompleted
                      ? 'Buka kembali semua tugas'
                      : 'Tandai semua selesai'}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  rowWrapper: {
    position: 'relative',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  swipeReplyBadge: {
    position: 'absolute',
    left: 6,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardContainer: {
    maxWidth: '85%',
  },
  cardContainerNote: {
    alignSelf: 'flex-start',
    minWidth: 168,
  },
  cardContainerReply: {
    alignSelf: 'flex-end',
    minWidth: 220,
  },
  cardContainerWide: {
    width: '85%',
  },
  card: {
    borderRadius: 14,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  cardNoteCorner: {
    borderTopLeftRadius: 4,
  },
  cardReplyCorner: {
    borderTopRightRadius: 4,
  },
  cardInner: {
    padding: 13,
    gap: 8,
  },
  replyQuoteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 40,
  },
  replyQuoteText: {
    fontSize: 12,
    flexShrink: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  todoSection: {
    gap: 10,
  },
  todoTitle: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
  },
  todoSubtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  todoSubtitleText: {
    fontSize: 12,
  },
  todoOptionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
    minHeight: 46,
  },
  todoCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  todoOptionRight: {
    flex: 1,
    gap: 6,
  },
  todoOptionTopLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  todoOptionText: {
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
    lineHeight: 20,
  },
  todoOptionCount: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  todoBarTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
    width: '100%',
  },
  todoBarFill: {
    height: '100%',
    borderRadius: 999,
  },
  codeBlock: {
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  codeLabel: {
    fontSize: 12,
    color: '#a6b3ad',
  },
  copyCodeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#26312e',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 6,
    minHeight: 36,
  },
  copyCodeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ecf0ee',
  },
  codeContent: {
    padding: 12,
    fontSize: 13,
    lineHeight: 19,
  },
  noteText: {
    fontSize: 15,
    lineHeight: 21,
  },
  urlChipList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  urlChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 40,
  },
  urlChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  footerRow: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  metaTextItalic: {
    fontSize: 11,
    fontStyle: 'italic',
  },
  progressCountChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  progressCountText: {
    fontSize: 11,
    fontWeight: '600',
  },
  moreBtn: {
    minWidth: 44,
    minHeight: 36,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todoBottomBar: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 2,
  },
  todoBottomBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todoBottomBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
