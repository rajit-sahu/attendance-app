import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeError, isApiError, login, registerDevice } from '../api';
import { Banner } from '../components/Banner';
import { BrandLogo } from '../components/BrandLogo';
import { Button } from '../components/Button';
import { API_URL } from '../config';
import { useSession } from '../session';
import { colors, font, space } from '../theme';

const DEVICE_TAKEN_FALLBACK =
  'Your account is registered to a different phone. Ask HR to reset your registered device, then sign in again.';

export default function SignInScreen() {
  const { state, signIn } = useSession();
  const insets = useSafeAreaInsets();
  const pinRef = useRef<TextInputInstance>(null);

  const [employeeCode, setEmployeeCode] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title?: string; message: string } | null>(null);

  const deviceId = state.status === 'ready' ? state.deviceId : null;

  async function onSubmit() {
    const code = employeeCode.trim();
    if (!code) {
      setError({ message: 'Enter your employee ID.' });
      return;
    }
    if (!/^\d{4,8}$/.test(pin)) {
      setError({ message: 'Enter your PIN (4 to 8 digits).' });
      return;
    }
    if (!deviceId) return;

    setBusy(true);
    setError(null);
    try {
      const { token } = await login(code, pin);

      // Bind this phone to the employee. If another phone is registered, stop here: the token
      // is not saved, so the employee stays signed out.
      try {
        await registerDevice(token, deviceId);
      } catch (e) {
        if (isApiError(e) && e.status === 409) {
          setError({ title: 'This is not your registered phone', message: e.serverMessage ?? DEVICE_TAKEN_FALLBACK });
          return;
        }
        throw e;
      }

      setPin('');
      await signIn({ token, employeeCode: code }); // the navigator then shows the home screen
    } catch (e) {
      if (isApiError(e) && e.status === 401) {
        setError({
          message:
            'Employee ID or PIN is not correct. If you have forgotten your PIN, or your account has been closed, contact HR.',
        });
      } else {
        setError({ message: describeError(e) });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.lg }]}
      >
        <BrandLogo width={132} />
        <Text style={styles.title}>Aria Time</Text>
        <Text style={styles.lead}>Sign in with your employee ID and the PIN you got from HR.</Text>

        {!API_URL ? (
          <Banner
            kind="error"
            title="App not set up"
            message="This copy of the app has no server address (EXPO_PUBLIC_API_URL). Ask IT for a correctly built version."
          />
        ) : null}

        <View style={styles.field}>
          <Text style={styles.label} nativeID="employeeCodeLabel">
            Employee ID
          </Text>
          <TextInput
            accessibilityLabelledBy="employeeCodeLabel"
            style={styles.input}
            value={employeeCode}
            onChangeText={setEmployeeCode}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            onSubmitEditing={() => pinRef.current?.focus()}
            editable={!busy}
            placeholder="e.g. E001"
            placeholderTextColor={colors.disabled}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label} nativeID="pinLabel">
            PIN
          </Text>
          <TextInput
            ref={pinRef}
            accessibilityLabelledBy="pinLabel"
            style={styles.input}
            value={pin}
            onChangeText={(t) => setPin(t.replace(/\D/g, ''))}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={8}
            autoComplete="off"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={onSubmit}
            editable={!busy}
          />
        </View>

        {error ? <Banner kind="error" title={error.title} message={error.message} /> : null}

        <Button title="Sign in" onPress={onSubmit} busy={busy} disabled={!API_URL || !deviceId} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.md },
  title: { fontFamily: font.family, fontSize: font.huge, fontWeight: '300', color: colors.text, marginTop: space.md },
  lead: { fontFamily: font.family, fontSize: font.body, color: colors.textMuted, lineHeight: 24 },
  field: { gap: space.xs },
  label: { fontFamily: font.family, fontSize: font.body, fontWeight: '600', color: colors.text },
  input: {
    minHeight: 56,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: space.md,
    fontFamily: font.family, fontSize: font.large,
    color: colors.text,
    backgroundColor: colors.surface,
  },
});
