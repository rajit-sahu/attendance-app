import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { SessionProvider, useSession } from '../session';
import { colors, font, space } from '../theme';

export default function RootLayout() {
  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <RootNavigator />
    </SessionProvider>
  );
}

function RootNavigator() {
  const { state } = useSession();

  if (state.status === 'loading') {
    return (
      <View style={styles.centre}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <View style={styles.centre}>
        <Text style={styles.error}>{state.message}</Text>
      </View>
    );
  }

  const privacyAccepted = state.privacyAccepted;
  const signedIn = state.session !== null;

  // 1. privacy notice (once)  2. sign in  3. home + history
  return (
    <Stack
      screenOptions={{
        headerTransparent: false,
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.primary,
        headerTitleStyle: { color: colors.text, fontFamily: font.family, fontSize: font.large, fontWeight: '600' },
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Protected guard={!privacyAccepted}>
        <Stack.Screen name="privacy" options={{ title: 'Privacy notice' }} />
      </Stack.Protected>
      <Stack.Protected guard={privacyAccepted && !signedIn}>
        <Stack.Screen name="sign-in" options={{ title: 'Sign in' }} />
      </Stack.Protected>
      <Stack.Protected guard={privacyAccepted && signedIn}>
        <Stack.Screen name="index" options={{ title: 'Aria Time' }} />
        <Stack.Screen name="history" options={{ title: 'Last 30 days' }} />
      </Stack.Protected>
    </Stack>
  );
}

const styles = StyleSheet.create({
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.lg,
    backgroundColor: colors.background,
  },
  error: { fontFamily: font.family, fontSize: font.body, color: colors.error, textAlign: 'center' },
});
