import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { colors, font, space } from '../theme';

interface Props {
  title: string;
  onPress(): void;
  variant?: 'primary' | 'secondary';
  /** 'large': the main Check in / Check out button. */
  size?: 'normal' | 'large';
  /** Background colour override for the primary variant. */
  color?: string;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'normal',
  color,
  disabled,
  busy,
  style,
  accessibilityHint,
}: Props) {
  const inactive = disabled || busy;
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      accessibilityHint={accessibilityHint}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        primary ? { backgroundColor: inactive ? colors.disabled : (color ?? colors.primary) } : styles.secondary,
        size === 'large' && styles.large,
        pressed && styles.pressed,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator size={size === 'large' ? 'large' : 'small'} color={primary ? '#fff' : colors.text} />
      ) : (
        <Text
          style={[styles.text, size === 'large' && styles.largeText, primary ? styles.primaryText : styles.secondaryText]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 56,
    borderRadius: 12,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.text,
  },
  large: { minHeight: 120, borderRadius: 20 },
  pressed: { opacity: 0.8 },
  text: { fontFamily: font.family, fontSize: font.large, fontWeight: '600', textAlign: 'center' },
  largeText: { fontFamily: font.family, fontSize: font.huge, fontWeight: '700' },
  primaryText: { color: '#fff' },
  secondaryText: { color: colors.text },
});
