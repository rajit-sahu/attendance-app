import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Banner } from '../components/Banner';
import { BrandLogo } from '../components/BrandLogo';
import { Button } from '../components/Button';
import { useSession } from '../session';
import { colors, font, space } from '../theme';

const POINTS: { heading: string; text: string }[] = [
  {
    heading: 'Only when you press the button',
    text: 'Aria Time reads your location once, at the moment you press Check in or Check out, to confirm you are at your assigned workplace.',
  },
  {
    heading: 'Never tracked',
    text: 'Aria Time never tracks your location during the day and never reads it in the background or when the app is closed.',
  },
  {
    heading: 'Not for exempt staff',
    text: 'If HR has made you exempt from location checks (for example remote work or business travel), your location is never read.',
  },
  {
    heading: 'What is recorded',
    text: 'For each check-in or check-out: the time, your location and GPS accuracy at that moment, whether it was accepted, and this phone’s ID. HR can see these records.',
  },
  {
    heading: 'One phone per employee',
    text: 'The first phone you sign in on becomes your registered phone. If you change phones, ask HR to reset it.',
  },
];

export default function PrivacyScreen() {
  const { acceptPrivacy } = useSession();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onAccept() {
    setBusy(true);
    setError(null);
    try {
      await acceptPrivacy(); // the navigator then moves on to sign-in
    } catch {
      setError('Could not save your answer on this phone. Please try again.');
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.lg }]}>
      <BrandLogo width={96} />
      <Text style={styles.title}>Your location and privacy</Text>
      <Text style={styles.lead}>Please read this before you start using Aria Time.</Text>

      {POINTS.map((p) => (
        <View key={p.heading} style={styles.point}>
          <Text style={styles.heading}>{p.heading}</Text>
          <Text style={styles.text}>{p.text}</Text>
        </View>
      ))}

      {error ? <Banner kind="error" message={error} /> : null}

      <Button title="I understand and accept" onPress={onAccept} busy={busy} style={styles.button} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md },
  title: { fontFamily: font.family, fontSize: font.title, fontWeight: '700', color: colors.text },
  lead: { fontFamily: font.family, fontSize: font.body, color: colors.textMuted, lineHeight: 24 },
  point: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: space.xs,
  },
  heading: { fontFamily: font.family, fontSize: font.body, fontWeight: '700', color: colors.text },
  text: { fontFamily: font.family, fontSize: font.body, color: colors.text, lineHeight: 24 },
  button: { marginTop: space.sm },
});
