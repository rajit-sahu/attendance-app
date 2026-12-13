// Where the sign-in token and the device identity are kept on a phone: the OS keychain / keystore.
// The browser version (online demo) is secureStore.web.ts.
import * as SecureStore from 'expo-secure-store';

// Not migrated to a new phone from a backup: the device identity must stay with this phone.
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const secureStore = {
  getItem: (key: string) => SecureStore.getItemAsync(key, options),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value, options),
  deleteItem: (key: string) => SecureStore.deleteItemAsync(key, options),
};
