import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeError, getAttendance, type AttendancePunch } from '../api';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { plural, reasonText } from '../format';
import { getPendingPunches } from '../offline/queueStore';
import { useSignedInSession } from '../session';
import { colors, font, space } from '../theme';

export default function HistoryRoute() {
  const signedIn = useSignedInSession();
  if (!signedIn) return null;
  return <HistoryScreen token={signedIn.session.token} employeeCode={signedIn.session.employeeCode} />;
}

interface Loaded {
  /** null when the request failed */
  punches: AttendancePunch[] | null;
  error: string | null;
  /** punches saved on the phone and not sent yet */
  waiting: number;
}

async function fetchHistory(token: string, employeeCode: string): Promise<Loaded> {
  const waiting = getPendingPunches(employeeCode)
    .then((p) => p.length)
    .catch(() => 0);
  try {
    const data = await getAttendance(token); // server default: last 30 days, newest first
    return { punches: Array.isArray(data?.punches) ? data.punches : [], error: null, waiting: await waiting };
  } catch (e) {
    return { punches: null, error: describeError(e), waiting: await waiting };
  }
}

function HistoryScreen({ token, employeeCode }: { token: string; employeeCode: string }) {
  const insets = useSafeAreaInsets();
  const [punches, setPunches] = useState<AttendancePunch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [waiting, setWaiting] = useState(0);

  const apply = useCallback((loaded: Loaded) => {
    if (loaded.punches) setPunches(loaded.punches); // keep the old list if a refresh fails
    setError(loaded.error);
    setWaiting(loaded.waiting);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchHistory(token, employeeCode).then((loaded) => {
      if (!cancelled) apply(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [token, employeeCode, apply]);

  async function onRefresh() {
    setRefreshing(true);
    apply(await fetchHistory(token, employeeCode));
    setRefreshing(false);
  }

  if (punches === null && !error) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <FlatList
      data={punches ?? []}
      keyExtractor={(item, index) => `${item.serverTime}-${item.action}-${index}`}
      renderItem={({ item }) => <PunchRow punch={item} />}
      ItemSeparatorComponent={Separator}
      contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.lg }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      ListHeaderComponent={
        <View style={styles.header}>
          {error ? (
            <Banner kind="error" message={error}>
              <Button title="Try again" variant="secondary" onPress={() => void onRefresh()} />
            </Banner>
          ) : null}
          {waiting > 0 ? (
            <Banner
              kind="warning"
              message={`${plural(waiting, 'punch is', 'punches are')} saved on this phone and not sent yet, so not shown here.`}
            />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        punches !== null ? <Text style={styles.empty}>No check-ins or check-outs in the last 30 days.</Text> : undefined
      }
    />
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

function PunchRow({ punch }: { punch: AttendancePunch }) {
  const refused = punch.result === 'refused';
  const where = punch.isExempt ? 'Exempt' : (punch.locationName ?? '—');
  const action = punch.action === 'in' ? 'Check in' : 'Check out';
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={[
        punch.localTime,
        action,
        where,
        refused ? `Refused: ${reasonText(punch.reason)}` : null,
        punch.isOffline ? 'sent offline' : null,
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <View style={styles.rowTop}>
        <Text style={styles.time}>{punch.localTime}</Text>
        {punch.isOffline ? (
          <View style={styles.tag}>
            <Text style={styles.tagText}>offline</Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.action, { color: punch.action === 'in' ? colors.checkIn : colors.checkOut }]}>{action}</Text>
      <Text style={styles.where}>{where}</Text>
      {refused ? <Text style={styles.refused}>Refused: {reasonText(punch.reason)}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: space.md },
  header: { gap: space.md, marginBottom: space.md },
  separator: { height: space.sm },
  empty: { fontFamily: font.family, fontSize: font.body, color: colors.textMuted, textAlign: 'center', marginTop: space.xl },
  row: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: 2,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  time: { fontFamily: font.family, fontSize: font.body, fontWeight: '600', color: colors.text },
  action: { fontFamily: font.family, fontSize: font.large, fontWeight: '700' },
  where: { fontFamily: font.family, fontSize: font.body, color: colors.textMuted },
  refused: { fontFamily: font.family, fontSize: font.body, color: colors.error, fontWeight: '600' },
  tag: {
    backgroundColor: colors.infoBg,
    borderColor: colors.info,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  tagText: { fontFamily: font.family, fontSize: font.small, color: colors.info, fontWeight: '600' },
});
