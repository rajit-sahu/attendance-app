import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, font, space } from '../theme';

export type BannerKind = 'success' | 'error' | 'warning' | 'info';

const palette: Record<BannerKind, { fg: string; bg: string }> = {
  success: { fg: colors.success, bg: colors.successBg },
  error: { fg: colors.error, bg: colors.errorBg },
  warning: { fg: colors.warning, bg: colors.warningBg },
  info: { fg: colors.info, bg: colors.infoBg },
};

interface Props {
  kind: BannerKind;
  title?: string;
  message: string;
  /** Larger text, for the result of the employee's own punch. */
  prominent?: boolean;
  children?: ReactNode;
}

export function Banner({ kind, title, message, prominent, children }: Props) {
  const { fg, bg } = palette[kind];
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.box, { backgroundColor: bg, borderColor: fg }]}
    >
      {title ? <Text style={[styles.title, { color: fg }]}>{title}</Text> : null}
      <Text style={[prominent ? styles.prominent : styles.message, { color: fg }]}>{message}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: space.md,
    gap: space.sm,
  },
  title: { fontFamily: font.family, fontSize: font.body, fontWeight: '700' },
  message: { fontFamily: font.family, fontSize: font.body, lineHeight: 24 },
  prominent: { fontFamily: font.family, fontSize: font.large, fontWeight: '600', lineHeight: 28 },
});
