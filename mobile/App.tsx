import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

// Placeholder home screen. The real check-in flow (GPS read, mock-location
// check, POST /punches, offline queue) is built in later steps — see
// docs/requirements.md, "Check-in and check-out on the mobile app".
export default function App() {
  const [checkedIn, setCheckedIn] = useState(false);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Aria Time</Text>
      <Text style={styles.status}>
        {checkedIn ? 'You are checked in' : 'You are checked out'}
      </Text>
      <Pressable
        accessibilityRole="button"
        style={[styles.button, checkedIn ? styles.out : styles.in]}
        onPress={() => setCheckedIn((v) => !v)}
      >
        <Text style={styles.buttonText}>{checkedIn ? 'Check out' : 'Check in'}</Text>
      </Pressable>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', gap: 24 },
  title: { fontSize: 28, fontWeight: '700' },
  status: { fontSize: 18, color: '#444' },
  button: { width: 220, height: 220, borderRadius: 110, alignItems: 'center', justifyContent: 'center' },
  in: { backgroundColor: '#1f8a4c' },
  out: { backgroundColor: '#c0392b' },
  buttonText: { color: '#fff', fontSize: 26, fontWeight: '700' },
});
