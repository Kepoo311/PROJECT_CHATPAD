import * as Haptics from 'expo-haptics';
import { RefreshCw } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  type Insets,
  type PressableStateCallbackType,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { ChatPadPalette } from '../theme/tokens';

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/**
 * Honors prefers-reduced-motion on Web while preventing Android Battery Saver
 * (which sets ANIMATOR_DURATION_SCALE = 0) from freezing tactile UI feedback.
 */
export function useAppReducedMotion(): boolean {
  const systemReduced = useReducedMotion();
  return Platform.OS === 'web' ? systemReduced : false;
}

export function isPressableHovered(state: PressableStateCallbackType): boolean {
  return 'hovered' in state && Boolean((state as { hovered?: boolean }).hovered);
}

interface InteractiveButtonProps {
  onPress?: () => void;
  disabled?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  hoverStyle?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  hitSlop?: number | Insets;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'tab' | 'link' | 'checkbox';
  accessibilityState?: { selected?: boolean; checked?: boolean; disabled?: boolean };
  isDark?: boolean;
  children: ReactNode;
}

/**
 * Tactile button with guaranteed quick-tap press bounce + hover/press highlight.
 */
export function InteractiveButton({
  onPress,
  disabled = false,
  containerStyle,
  style,
  hoverStyle,
  pressedStyle,
  scaleTo = 0.92,
  hitSlop = 6,
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
  isDark = false,
  children,
}: InteractiveButtonProps) {
  const reducedMotion = useAppReducedMotion();
  const scale = useSharedValue(1);
  const flashOpacity = useSharedValue(0);
  const pressStartRef = useRef(0);
  const [pointerHovered, setPointerHovered] = useState(false);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const flashOverlayStyle = useAnimatedStyle(() => ({
    opacity: flashOpacity.get(),
  }));

  const defaultHoverBg = isDark
    ? 'rgba(255, 255, 255, 0.08)'
    : 'rgba(20, 99, 74, 0.09)';
  const defaultPressBg = isDark
    ? 'rgba(255, 255, 255, 0.16)'
    : 'rgba(20, 99, 74, 0.17)';

  const handlePressIn = () => {
    if (disabled) return;
    pressStartRef.current = Date.now();
    flashOpacity.set(
      withTiming(1, {
        duration: 75,
        easing: EASE_OUT,
        reduceMotion: ReduceMotion.Never,
      }),
    );
    if (!reducedMotion) {
      scale.set(
        withTiming(scaleTo, {
          duration: 85,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
    }
  };

  const handlePressOut = () => {
    const elapsed = Date.now() - pressStartRef.current;
    const remaining = Math.max(0, 85 - elapsed);

    if (remaining > 10) {
      flashOpacity.set(
        withSequence(
          withTiming(1, {
            duration: remaining,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
          withTiming(0, {
            duration: 160,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        ),
      );
      if (!reducedMotion) {
        scale.set(
          withSequence(
            withTiming(scaleTo, {
              duration: remaining,
              easing: EASE_OUT,
              reduceMotion: ReduceMotion.Never,
            }),
            withTiming(1, {
              duration: 155,
              easing: EASE_OUT,
              reduceMotion: ReduceMotion.Never,
            }),
          ),
        );
      }
    } else {
      flashOpacity.set(
        withTiming(0, {
          duration: 155,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      if (!reducedMotion) {
        scale.set(
          withTiming(1, {
            duration: 155,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
    }
  };

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={containerStyle}
      hitSlop={hitSlop}
      unstable_pressDelay={0}
      pressRetentionOffset={14}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      onHoverIn={() => setPointerHovered(true)}
      onHoverOut={() => setPointerHovered(false)}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
    >
      {(state) => {
        const { pressed } = state;
        const hovered = pointerHovered || isPressableHovered(state);
        return (
          <Animated.View
            style={[
              style,
              hovered && !disabled && [{ opacity: 0.95 }, hoverStyle],
              pressed && !disabled && pressedStyle,
              animatedStyle,
            ]}
          >
            {children}
            {hovered && !pressed && !disabled ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    borderRadius: 10,
                    backgroundColor: defaultHoverBg,
                  },
                ]}
              />
            ) : null}
            {!disabled ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    borderRadius: 10,
                    backgroundColor: defaultPressBg,
                  },
                  flashOverlayStyle,
                ]}
              />
            ) : null}
          </Animated.View>
        );
      }}
    </Pressable>
  );
}

interface InteractiveContactRowProps {
  onPress: () => void;
  onLongPress?: () => void;
  isSelected?: boolean;
  palette: ChatPadPalette;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * Contact list row with guaranteed quick-tap compression + hover & press surface tint.
 */
export function InteractiveContactRow({
  onPress,
  onLongPress,
  isSelected = false,
  palette,
  style,
  children,
}: InteractiveContactRowProps) {
  const reducedMotion = useAppReducedMotion();
  const scale = useSharedValue(1);
  const pressTintOpacity = useSharedValue(0);
  const pressStartRef = useRef(0);
  const [pointerHovered, setPointerHovered] = useState(false);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const pressTintStyle = useAnimatedStyle(() => ({
    opacity: pressTintOpacity.get(),
  }));

  const handlePressIn = () => {
    pressStartRef.current = Date.now();
    pressTintOpacity.set(
      withTiming(1, {
        duration: 80,
        easing: EASE_OUT,
        reduceMotion: ReduceMotion.Never,
      }),
    );
    if (!reducedMotion) {
      scale.set(
        withTiming(0.972, {
          duration: 90,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
    }
  };

  const handlePressOut = () => {
    const elapsed = Date.now() - pressStartRef.current;
    const remaining = Math.max(0, 90 - elapsed);

    if (remaining > 10) {
      pressTintOpacity.set(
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
        scale.set(
          withSequence(
            withTiming(0.972, {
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
      pressTintOpacity.set(
        withTiming(0, {
          duration: 165,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
      if (!reducedMotion) {
        scale.set(
          withTiming(1, {
            duration: 165,
            easing: EASE_OUT,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
    }
  };

  const pressHighlightColor = palette.isDark
    ? 'rgba(37, 157, 120, 0.22)'
    : 'rgba(20, 99, 74, 0.13)';

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={280}
      unstable_pressDelay={25}
      pressRetentionOffset={12}
      accessibilityRole="button"
      onHoverIn={() => setPointerHovered(true)}
      onHoverOut={() => setPointerHovered(false)}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
    >
      {(state) => {
        const { pressed } = state;
        const hovered = pointerHovered || isPressableHovered(state);
        const bgColor = hovered ? palette.bgSubtle : palette.bgSurface;
        let borderColor = palette.borderDefault;
        if (isSelected || pressed) {
          borderColor = palette.accentPrimary;
        } else if (hovered) {
          borderColor = palette.borderStrong;
        }

        return (
          <Animated.View
            style={[
              style,
              {
                backgroundColor: bgColor,
                borderColor,
                overflow: 'hidden',
              },
              animatedStyle,
            ]}
          >
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: pressHighlightColor },
                pressTintStyle,
              ]}
            />
            {children}
          </Animated.View>
        );
      }}
    </Pressable>
  );
}

interface SpinningSyncButtonProps {
  syncing: boolean;
  onPress: () => void;
  palette: ChatPadPalette;
  size?: number;
}

/**
 * Sync button whose arrow continuously spins 360 degrees on the UI thread while syncing
 * (even when Android Battery Saver is on) and smoothly completes its turn on finish.
 */
export function SpinningSyncButton({
  syncing,
  onPress,
  palette,
  size = 17,
}: SpinningSyncButtonProps) {
  const rotation = useSharedValue(0);

  useEffect(() => {
    if (syncing) {
      cancelAnimation(rotation);
      rotation.set(
        withSequence(
          withTiming(0, { duration: 0, reduceMotion: ReduceMotion.Never }),
          withRepeat(
            withTiming(360, {
              duration: 620,
              easing: Easing.linear,
              reduceMotion: ReduceMotion.Never,
            }),
            -1,
            false,
          ),
        ),
      );
    } else {
      const current = rotation.get() % 360;
      if (current > 2) {
        rotation.set(
          withTiming(
            360,
            {
              duration: 240,
              easing: EASE_OUT,
              reduceMotion: ReduceMotion.Never,
            },
            (finished) => {
              'worklet';
              if (finished) {
                rotation.set(0);
              }
            },
          ),
        );
      } else {
        cancelAnimation(rotation);
        rotation.set(0);
      }
    }
  }, [rotation, syncing]);

  const iconSpinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.get()}deg` }],
  }));

  return (
    <InteractiveButton
      disabled={syncing}
      isDark={palette.isDark}
      accessibilityLabel={syncing ? 'Sedang menyinkronkan' : 'Sinkronkan ulang'}
      onPress={() => {
        if (Platform.OS !== 'web') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
        onPress();
      }}
      style={[
        styles.syncSquareBtn,
        {
          backgroundColor: syncing ? palette.accentSoft : palette.bgSurface,
          borderColor: syncing ? palette.accentPrimary : palette.borderDefault,
        },
      ]}
      hoverStyle={{ borderColor: palette.accentPrimary }}
    >
      <Animated.View style={iconSpinStyle}>
        <RefreshCw
          size={size}
          color={syncing ? palette.accentPrimary : palette.inkPrimary}
        />
      </Animated.View>
    </InteractiveButton>
  );
}

const styles = StyleSheet.create({
  syncSquareBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
