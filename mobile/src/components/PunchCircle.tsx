import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { colors, font, space } from '../theme';

interface Props {
  label: string;
  onPress(): void;
  /** Fill colour: ARIA Red to check in, black to check out. */
  color: string;
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
}

/**
 * The main Check in / Check out button, drawn as the brand's signature Red Circle: flat, no shadow,
 * with a large label (the brand book rules out small text on the circle).
 */
export function PunchCircle({ label, onPress, color, disabled, busy, accessibilityHint }: Props) {
  const { width } = useWindowDimensions();
  const size = Math.min(width - space.lg * 2, 240);
  const inactive = disabled || busy;
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!inactive, busy: !!busy }}
        accessibilityHint={accessibilityHint}
        disabled={inactive}
        onPress={onPress}
        style={({ pressed }) => [
          styles.circle,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: disabled ? colors.disabled : color },
          pressed && styles.pressed,
        ]}
      >
        {busy ? <ActivityIndicator size="large" color="#fff" /> : <Text style={styles.label}>{label}</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: space.sm },
  circle: { alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  label: { fontFamily: font.family, fontSize: 32, fontWeight: '700', color: '#fff', textAlign: 'center' },
});
