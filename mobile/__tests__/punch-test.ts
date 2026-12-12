// Reading the location for a punch, against a fake expo-location (it is a native module).
//
// On Android, when the phone's Wi-Fi/network location ("Google Location Accuracy") is off,
// expo-location first shows Google's "turn on Location Accuracy" prompt. If the employee taps
// "No thanks", expo-location rejects with ERR_LOCATION_SETTINGS_UNSATISFIED without trying GPS.

import type * as LocationTypes from 'expo-location';

const mockGetCurrentPosition = jest.fn<Promise<LocationTypes.LocationObject>, [LocationTypes.LocationOptions]>();

jest.mock('expo-location', () => ({
  Accuracy: { Highest: 6 },
  getForegroundPermissionsAsync: async () => ({ granted: true, canAskAgain: true, status: 'granted' }),
  requestForegroundPermissionsAsync: async () => ({ granted: true, canAskAgain: true, status: 'granted' }),
  hasServicesEnabledAsync: async () => true,
  enableNetworkProviderAsync: async () => undefined,
  getCurrentPositionAsync: (options: LocationTypes.LocationOptions) => mockGetCurrentPosition(options),
}));
jest.mock('expo-device', () => ({ isRootedExperimentalAsync: async () => false }));

const HERE: LocationTypes.LocationObject = {
  timestamp: 0,
  mocked: false,
  coords: { latitude: 25.24741, longitude: 51.490475, accuracy: 12, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
};

/** Behaves like the phone after the employee declines Google's accuracy prompt. */
function promptDeclined(options: LocationTypes.LocationOptions): Promise<LocationTypes.LocationObject> {
  if (options.mayShowUserSettingsDialog === false) return Promise.resolve(HERE);
  const error = Object.assign(new Error('Location request failed due to unsatisfied device settings'), {
    code: 'ERR_LOCATION_SETTINGS_UNSATISFIED',
  });
  return Promise.reject(error);
}

// A fresh copy of the module for each test, since it remembers a declined prompt.
function loadBuildPunch(): typeof import('../src/punch').buildPunch {
  let buildPunch!: typeof import('../src/punch').buildPunch;
  jest.isolateModules(() => {
    buildPunch = require('../src/punch').buildPunch;
  });
  return buildPunch;
}

beforeEach(() => mockGetCurrentPosition.mockReset());

test('reads the position normally when no prompt is needed', async () => {
  mockGetCurrentPosition.mockResolvedValue(HERE);
  const result = await loadBuildPunch()('in', 'dev-1', false);
  expect(result.ok && result.punch).toMatchObject({ lat: 25.24741, lng: 51.490475, accuracyM: 12, mockLocation: false });
});

test('still checks in with GPS alone when the employee declines the accuracy prompt', async () => {
  mockGetCurrentPosition.mockImplementation(promptDeclined);
  const result = await loadBuildPunch()('in', 'dev-1', false);
  expect(result.ok).toBe(true);
  expect(result.ok && result.punch).toMatchObject({ lat: 25.24741, lng: 51.490475 });
});

test('does not show the accuracy prompt again after the employee declined it', async () => {
  mockGetCurrentPosition.mockImplementation(promptDeclined);
  const buildPunch = loadBuildPunch();
  await buildPunch('in', 'dev-1', false);
  mockGetCurrentPosition.mockClear();

  await buildPunch('out', 'dev-1', false);
  expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
  expect(mockGetCurrentPosition.mock.calls[0][0].mayShowUserSettingsDialog).toBe(false);
});

test('reports no GPS fix when the position cannot be read at all', async () => {
  mockGetCurrentPosition.mockRejectedValue(new Error('timeout'));
  const result = await loadBuildPunch()('in', 'dev-1', false);
  expect(result.ok).toBe(false);
  expect(!result.ok && result.problem.kind).toBe('no_fix');
});
