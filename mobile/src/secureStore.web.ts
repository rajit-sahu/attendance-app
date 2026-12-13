// Browser version (online demo): browsers have no keychain, so the sign-in token and the device
// identity are kept in the browser's storage for this website. That is less protected than the
// phone app's keychain, which is fine for a demo but one reason the real rollout uses the phone app.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const secureStore = {
  getItem: (key: string) => AsyncStorage.getItem(key),
  setItem: (key: string, value: string) => AsyncStorage.setItem(key, value),
  deleteItem: (key: string) => AsyncStorage.removeItem(key),
};
