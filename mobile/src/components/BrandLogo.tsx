import { Image, StyleSheet } from 'react-native';

const LOGO = require('../../assets/aria-logo.png');

/** The Aria Holding logo (colour version, for light backgrounds). */
export function BrandLogo({ width = 120 }: { width?: number }) {
  return (
    <Image
      source={LOGO}
      accessibilityRole="image"
      accessibilityLabel="Aria Holding"
      resizeMode="contain"
      style={[styles.logo, { width, height: (width * 546) / 731 }]}
    />
  );
}

const styles = StyleSheet.create({
  logo: { alignSelf: 'flex-start' },
});
