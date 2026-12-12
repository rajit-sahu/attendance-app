// Builds the body of a punch. Location is read here and only here: once, in the foreground, at
// the moment the employee presses Check in / Check out, and never for exempt employees.

import * as Device from 'expo-device';
import * as Location from 'expo-location';
import { Platform } from 'react-native';

import type { PunchAction, PunchBody } from './api';
import { APP_VERSION, LOCATION_TIMEOUT_MS } from './config';

export interface LocationProblem {
  kind: 'permission' | 'approximate' | 'services_off' | 'no_fix';
  message: string;
  /** Show an "Open settings" button. */
  canOpenSettings: boolean;
}

export type BuildPunchResult =
  | { ok: true; punch: PunchBody; capturedAt: number }
  | { ok: false; problem: LocationProblem };

const WHY = 'Aria Time reads your location only at the moment you check in or out.';

const PERMISSION_HELP =
  Platform.OS === 'ios'
    ? `Location access is off for Aria Time, so you can't check in or out yet. ${WHY}\n\nTo turn it on: open Settings › Aria Time › Location, choose "While Using the App" and turn on "Precise Location".`
    : `Location permission is off for Aria Time, so you can't check in or out yet. ${WHY}\n\nTo turn it on: open Settings › Apps › Aria Time › Permissions › Location, choose "Allow only while using the app" and turn on "Use precise location".`;

const APPROXIMATE_HELP =
  Platform.OS === 'ios'
    ? `Aria Time only has your approximate location, which is not accurate enough to confirm you are at work.\n\nOpen Settings › Aria Time › Location and turn on "Precise Location".`
    : `Aria Time only has your approximate location, which is not accurate enough to confirm you are at work.\n\nOpen Settings › Apps › Aria Time › Permissions › Location and turn on "Use precise location".`;

const SERVICES_OFF_HELP =
  Platform.OS === 'ios'
    ? 'Location Services are turned off on this phone. Turn them on in Settings › Privacy & Security › Location Services, then try again.'
    : 'Location is turned off on this phone. Turn it on from the quick settings panel (swipe down from the top of the screen), then try again.';

const NO_FIX_HELP =
  "Couldn't get a GPS reading. Move near a door or window (or step outside) and try again.";

type LocationFields = Required<Pick<PunchBody, 'lat' | 'lng' | 'mockLocation'>> & Pick<PunchBody, 'accuracyM'>;

async function ensurePermission(): Promise<LocationProblem | null> {
  let permission = await Location.getForegroundPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) {
    permission = await Location.requestForegroundPermissionsAsync();
  }
  if (!permission.granted) {
    return { kind: 'permission', message: PERMISSION_HELP, canOpenSettings: true };
  }
  // Android 12+ lets the user grant only approximate location; asking again offers "precise".
  if (permission.android?.accuracy === 'coarse' && permission.canAskAgain) {
    permission = await Location.requestForegroundPermissionsAsync();
  }
  if (permission.android?.accuracy === 'coarse' || permission.ios?.accuracy === 'reduced') {
    return { kind: 'approximate', message: APPROXIMATE_HELP, canOpenSettings: true };
  }
  return null;
}

async function ensureServicesOn(): Promise<LocationProblem | null> {
  if (await Location.hasServicesEnabledAsync()) return null;
  if (Platform.OS === 'android') {
    try {
      await Location.enableNetworkProviderAsync(); // system "turn on location" dialog
      return null;
    } catch {
      // employee said no
    }
  }
  return { kind: 'services_off', message: SERVICES_OFF_HELP, canOpenSettings: Platform.OS === 'ios' };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Android: when Wi-Fi/network location ("Google Location Accuracy") is off, expo-location first
 * offers Google's prompt to turn it on, which helps indoors. If the employee taps "No thanks" it
 * rejects with this code without trying GPS, so we read GPS alone instead and stop offering the
 * prompt until the app is next opened.
 */
const ACCURACY_PROMPT_DECLINED = 'ERR_LOCATION_SETTINGS_UNSATISFIED';
let accuracyPromptDeclined = false;

async function getPosition(): Promise<Location.LocationObject> {
  const read = (mayShowUserSettingsDialog: boolean) =>
    withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest, mayShowUserSettingsDialog }),
      LOCATION_TIMEOUT_MS,
    );
  if (accuracyPromptDeclined) return read(false);
  try {
    return await read(true);
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== ACCURACY_PROMPT_DECLINED) throw error;
    accuracyPromptDeclined = true;
    return read(false);
  }
}

/** One high-accuracy fix, read now. Never starts any background or continuous tracking. */
async function readLocationOnce(): Promise<{ ok: true; fields: LocationFields } | { ok: false; problem: LocationProblem }> {
  const permissionProblem = await ensurePermission();
  if (permissionProblem) return { ok: false, problem: permissionProblem };

  const servicesProblem = await ensureServicesOn();
  if (servicesProblem) return { ok: false, problem: servicesProblem };

  let position: Location.LocationObject;
  try {
    position = await getPosition();
  } catch {
    return { ok: false, problem: { kind: 'no_fix', message: NO_FIX_HELP, canOpenSettings: false } };
  }

  const { latitude, longitude, accuracy } = position.coords;
  const fields: LocationFields = {
    lat: latitude,
    lng: longitude,
    // `mocked` is reported on Android (mock-location / fake-GPS apps) and iOS (simulated locations).
    mockLocation: position.mocked === true,
  };
  if (typeof accuracy === 'number' && Number.isFinite(accuracy)) fields.accuracyM = accuracy;
  return { ok: true, fields };
}

/** Experimental and best effort: any failure counts as "not detected"; the server makes the final call. */
async function isRooted(): Promise<boolean> {
  try {
    if (typeof Device.isRootedExperimentalAsync !== 'function') return false;
    return (await Device.isRootedExperimentalAsync()) === true;
  } catch {
    return false;
  }
}

/**
 * Everything needed to send a punch now or later. `capturedAt` is the moment of the button press
 * (used for the offline queue's capturedAgoMs).
 */
export async function buildPunch(action: PunchAction, deviceId: string, exemptToday: boolean): Promise<BuildPunchResult> {
  const capturedAt = Date.now();
  const base: PunchBody = {
    action,
    deviceId,
    deviceTime: new Date(capturedAt).toISOString(),
    appVersion: APP_VERSION,
  };

  // Exempt today: no location is read and no location fields are sent.
  if (exemptToday) return { ok: true, punch: base, capturedAt };

  const location = await readLocationOnce();
  if (!location.ok) return location;

  const rooted = await isRooted();
  return { ok: true, capturedAt, punch: { ...base, ...location.fields, rooted } };
}
