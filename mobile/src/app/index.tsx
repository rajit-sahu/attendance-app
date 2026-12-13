import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeError, getMe, isNetworkError, postPunch, type Me, type PunchAction, type PunchResult } from '../api';
import { Banner, type BannerKind } from '../components/Banner';
import { Button } from '../components/Button';
import { PunchCircle } from '../components/PunchCircle';
import { confirmAction } from '../confirm';
import { formatClock, formatDateTime, formatDuration, plural } from '../format';
import { effectiveStatus, sameEmployee, type QueuedPunch } from '../offline/queueLogic';
import { flushQueue, getPendingPunches, savePunchOffline, type FlushResult } from '../offline/queueStore';
import { buildPunch, type LocationProblem } from '../punch';
import { useSignedInSession, type SignedIn } from '../session';
import { loadMeCache, saveMeCache } from '../storage';
import { colors, font, space } from '../theme';

export default function HomeRoute() {
  const signedIn = useSignedInSession();
  if (!signedIn) return null;
  return <HomeScreen {...signedIn} />;
}

interface Notice {
  kind: BannerKind;
  title?: string;
  message: string;
}

const OFFLINE_SAVED = "Saved offline, will send when you're back online";

/** Re-renders every `intervalMs` while `active`, for the "so far" timer. */
function useNow(intervalMs: number, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const update = () => setNow(Date.now());
    const first = setTimeout(update, 0); // catch up straight away after becoming active
    const id = setInterval(update, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [intervalMs, active]);
  return now;
}

/** Banner describing what happened to punches sent from the offline queue (null: nothing to say). */
function describeFlush(flush: FlushResult): Notice | null {
  if (flush.failure?.kind === 'rejected') {
    return {
      kind: 'error',
      title: `${plural(flush.failure.discarded, 'saved punch', 'saved punches')} could not be sent`,
      message: `The server did not accept them, so they were removed from this phone. Please tell HR.\n${flush.failure.message}`,
    };
  }
  const withResult = flush.delivered.filter((d): d is { queued: QueuedPunch; result: PunchResult } => d.result !== null);
  if (flush.delivered.length > 0) {
    const refused = withResult.filter((d) => d.result.result === 'refused');
    const lines = withResult
      .filter((d) => d.result.result !== 'ignored')
      .map((d) => `${formatDateTime(d.queued.capturedAt)}: ${d.result.message}`);
    return {
      kind: refused.length > 0 ? 'warning' : 'success',
      title: `Sent ${plural(flush.delivered.length, 'saved punch', 'saved punches')}`,
      message: lines.length > 0 ? lines.join('\n') : 'The server has received them.',
    };
  }
  if (flush.failure?.kind === 'retry_later') {
    return {
      kind: 'info',
      message: `Saved punches could not be sent yet (${flush.failure.message}). They will be sent automatically.`,
    };
  }
  return null;
}

function HomeScreen({ session, deviceId, signOut }: SignedIn) {
  const { token, employeeCode } = session;
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [me, setMe] = useState<Me | null>(null);
  /** When showing a saved copy of GET /me because we're offline: when it was saved. */
  const [staleSince, setStaleSince] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState<QueuedPunch[]>([]);
  const [busy, setBusy] = useState(false);
  const [punchNotice, setPunchNotice] = useState<Notice | null>(null);
  const [locationProblem, setLocationProblem] = useState<LocationProblem | null>(null);
  const [syncNotice, setSyncNotice] = useState<Notice | null>(null);

  const status = effectiveStatus(me, pending);
  const now = useNow(30_000, status.checkedIn);

  const reloadPending = useCallback(async () => {
    setPending(await getPendingPunches(employeeCode));
  }, [employeeCode]);

  const runFlush = useCallback(async (): Promise<FlushResult | null> => {
    try {
      const result = await flushQueue(token, employeeCode);
      const notice = describeFlush(result);
      if (notice) setSyncNotice(notice);
      return result;
    } catch (e) {
      // Storage failure; the punches are still on the phone.
      setSyncNotice({ kind: 'error', message: `Could not read saved punches: ${describeError(e)}` });
      return null;
    } finally {
      await reloadPending().catch(() => undefined);
    }
  }, [token, employeeCode, reloadPending]);

  const showSavedStatus = useCallback(
    async (e: unknown) => {
      const cached = await loadMeCache().catch(() => null);
      if (cached && sameEmployee(cached.me.employeeCode, employeeCode)) {
        setMe(cached.me);
        setStaleSince(cached.savedAt);
        setLoadError(null);
      } else {
        setLoadError(describeError(e));
      }
    },
    [employeeCode],
  );

  /** Sends waiting punches, then reloads GET /me (or falls back to the saved copy when offline). */
  const refresh = useCallback(async () => {
    const flush = await runFlush();
    if (flush?.failure?.kind === 'unauthorized') return; // back to sign-in
    if (flush?.failure?.kind === 'offline') {
      await showSavedStatus(new Error('offline'));
      setLoading(false);
      return;
    }
    try {
      const fresh = await getMe(token);
      setMe(fresh);
      setStaleSince(null);
      setLoadError(null);
      saveMeCache(fresh).catch(() => undefined);
    } catch (e) {
      if (isNetworkError(e)) await showSavedStatus(e);
      else setLoadError(describeError(e));
    } finally {
      setLoading(false);
    }
  }, [runFlush, showSavedStatus, token]);

  // On load, and whenever the app comes back to the foreground: send waiting punches and refresh.
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useEffect(() => {
    void refreshRef.current();
    let previous = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      // Only a real return from the background (not iOS's brief "inactive" for system dialogs).
      if (previous === 'background' && next === 'active') void refreshRef.current();
      previous = next;
    });
    return () => sub.remove();
  }, []);

  async function onPullToRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  const deviceMismatch = me !== null && staleSince === null && me.registeredDeviceId !== deviceId;

  // A ref as well as state, so two very quick taps can't both start a punch before re-render.
  const punchInFlight = useRef(false);

  async function onPunch() {
    if (punchInFlight.current || !me || deviceMismatch) return;
    punchInFlight.current = true;
    setBusy(true);
    setPunchNotice(null);
    setLocationProblem(null);
    setSyncNotice(null);
    try {
      const action: PunchAction = status.checkedIn ? 'out' : 'in';
      const built = await buildPunch(action, deviceId, me.exemptToday);
      if (!built.ok) {
        setLocationProblem(built.problem);
        return;
      }

      // Older offline punches go first, so the server sees everything in the order it happened.
      const flush = await runFlush();
      if (flush?.failure?.kind === 'unauthorized') return;

      const mustQueue = flush === null || flush.remaining > 0 || flush.failure?.kind === 'offline';
      let result: PunchResult | null = null;
      if (!mustQueue) {
        try {
          result = await postPunch(token, built.punch);
        } catch (e) {
          if (!isNetworkError(e)) {
            setPunchNotice({ kind: 'error', message: describeError(e) });
            return;
          }
        }
      }

      if (!result) {
        await savePunchOffline(employeeCode, built.punch, built.capturedAt);
        await reloadPending();
        const offline = flush === null || flush.failure?.kind !== 'retry_later';
        setPunchNotice({
          kind: 'warning',
          message: offline
            ? OFFLINE_SAVED
            : 'Saved on this phone. It will be sent as soon as the server is reachable again.',
        });
        return;
      }

      if (result.result === 'accepted') {
        setPunchNotice({ kind: 'success', message: result.message });
      } else if (result.result === 'refused') {
        setPunchNotice({ kind: 'error', message: result.message });
      }
      // 'ignored' (double tap): nothing to show, just refresh.
      await refresh();
    } catch (e) {
      setPunchNotice({ kind: 'error', message: describeError(e) });
    } finally {
      punchInFlight.current = false;
      setBusy(false);
    }
  }

  function confirmSignOut() {
    const waiting =
      pending.length > 0
        ? `${plural(pending.length, 'punch is', 'punches are')} still waiting to be sent. They stay on this phone and will be sent after you sign in again.`
        : 'You will need your employee ID and PIN to sign in again.';
    void confirmAction({ title: 'Sign out?', message: waiting, confirmLabel: 'Sign out' }).then((yes) => {
      if (yes) void signOut();
    });
  }

  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Pressable accessibilityRole="button" onPress={confirmSignOut} hitSlop={12} style={styles.headerButton}>
            <Text style={styles.headerButtonText}>Sign out</Text>
          </Pressable>
        ),
      }}
    />
  );

  if (loading && !me) {
    return (
      <View style={styles.centre}>
        {header}
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!me) {
    return (
      <View style={[styles.centre, { gap: space.md }]}>
        {header}
        <Banner kind="error" message={loadError ?? 'Could not load your details.'} />
        <Button title="Try again" onPress={() => void refresh()} />
      </View>
    );
  }

  const buttonLabel = status.checkedIn ? 'Check out' : 'Check in';
  const statusSentence = !status.checkedIn
    ? 'You are checked out.'
    : status.since === null
      ? 'You are checked in.'
      : `You are checked in since ${formatClock(status.since)}, ${formatDuration(now - status.since)} so far.`;

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.lg }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPullToRefresh} />}
    >
      {header}

      <View>
        <Text style={styles.name}>{me.name}</Text>
        <Text style={styles.code}>Employee ID {me.employeeCode}</Text>
      </View>

      {staleSince !== null ? (
        <Banner
          kind="info"
          message={`You're offline. Showing your status as of ${formatDateTime(staleSince)}. You can still check in or out; it will be sent when you're back online.`}
        />
      ) : null}

      {loadError && staleSince === null ? <Banner kind="error" message={loadError} /> : null}

      {deviceMismatch ? (
        <Banner
          kind="error"
          title="This is not your registered phone"
          message={
            me.registeredDeviceId === null
              ? 'HR has reset your registered phone. Sign out and sign in again to register this phone.'
              : 'Your account is registered to a different phone, so you cannot check in or out here. If you have a new phone, ask HR to reset your registered device.'
          }
        />
      ) : null}

      <View style={styles.statusCard} accessible accessibilityLabel={statusSentence}>
        <Text style={styles.statusLabel}>Today</Text>
        <View style={styles.statusRow}>
          {/* The red dot marks "you are in", like the dot in the Aria logo. */}
          {status.checkedIn ? <View style={styles.redDot} /> : null}
          <Text style={styles.statusText}>{status.checkedIn ? 'You are checked in' : 'You are checked out'}</Text>
        </View>
        {status.checkedIn && status.since !== null ? (
          <Text style={styles.statusDetail}>
            Since {formatClock(status.since)} · {formatDuration(now - status.since)} so far
          </Text>
        ) : null}
        {me.exemptToday ? (
          <Text style={styles.statusDetail}>You are exempt from location checks today. Your location is not read.</Text>
        ) : null}
      </View>

      {pending.length > 0 ? (
        <View style={styles.pendingPill} accessibilityRole="text">
          <Text style={styles.pendingText}>
            {plural(pending.length, 'punch', 'punches')} waiting to send
          </Text>
        </View>
      ) : null}

      <PunchCircle
        label={buttonLabel}
        onPress={onPunch}
        busy={busy}
        disabled={deviceMismatch}
        color={status.checkedIn ? colors.checkOut : colors.checkIn}
        accessibilityHint={
          me.exemptToday ? undefined : 'Reads your location once to confirm you are at your workplace'
        }
      />

      {punchNotice ? (
        <Banner kind={punchNotice.kind} title={punchNotice.title} message={punchNotice.message} prominent />
      ) : null}

      {locationProblem ? (
        <Banner kind="error" message={locationProblem.message}>
          {locationProblem.canOpenSettings ? (
            <Button title="Open settings" variant="secondary" onPress={() => void Linking.openSettings()} />
          ) : null}
        </Banner>
      ) : null}

      {syncNotice ? <Banner kind={syncNotice.kind} title={syncNotice.title} message={syncNotice.message} /> : null}

      <Button title="My last 30 days" variant="secondary" onPress={() => router.push('/history')} />
    </ScrollView>
  );

}

const styles = StyleSheet.create({
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.lg,
  },
  content: { padding: space.lg, gap: space.md },
  headerButton: { paddingHorizontal: space.sm, paddingVertical: space.xs },
  headerButtonText: { fontFamily: font.family, fontSize: font.body, color: colors.text, fontWeight: '600' },
  name: { fontFamily: font.family, fontSize: font.title, fontWeight: '700', color: colors.text },
  code: { fontFamily: font.family, fontSize: font.body, color: colors.textMuted, marginTop: space.xs },
  statusCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.xs,
  },
  statusLabel: { fontFamily: font.family, fontSize: font.small, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  redDot: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.ariaRed },
  statusText: { fontFamily: font.family, fontSize: font.huge, fontWeight: '700', color: colors.text, flexShrink: 1 },
  statusDetail: { fontFamily: font.family, fontSize: font.body, color: colors.text, lineHeight: 24 },
  pendingPill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  pendingText: { fontFamily: font.family, fontSize: font.small, color: colors.warning, fontWeight: '600' },
});
