// The browser version of the app (the Expo web build used for the online demo). A web build uses
// the *.web.ts files instead of their phone versions; these tests load both directly.

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { Alert } from 'react-native';

import { confirmAction as confirmOnPhone } from '../src/confirm';
import { confirmAction as confirmInBrowser } from '../src/confirm.web';
import { locationHelp as browserHelp, SETTINGS_LINK_AVAILABLE as browserCanOpenSettings } from '../src/locationHelp.web';
import { secureStore as browserStore } from '../src/secureStore.web';

const SIGN_OUT = { title: 'Sign out?', message: 'You will need your PIN.', confirmLabel: 'Sign out' };

describe('browser: sign-in storage', () => {
  it('keeps values in browser storage, since browsers have no keychain', async () => {
    await browserStore.setItem('aria_time.token', 'abc');
    expect(await browserStore.getItem('aria_time.token')).toBe('abc');
    await browserStore.deleteItem('aria_time.token');
    expect(await browserStore.getItem('aria_time.token')).toBeNull();
  });
});

describe('confirm dialog', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete (globalThis as { confirm?: unknown }).confirm;
  });

  it("browser: uses the browser's own confirm box and returns the answer", async () => {
    const confirm = jest.fn(() => false);
    (globalThis as { confirm?: unknown }).confirm = confirm;
    await expect(confirmInBrowser(SIGN_OUT)).resolves.toBe(false);
    expect(confirm).toHaveBeenCalledWith('Sign out?\n\nYou will need your PIN.');
  });

  it('phone: shows a native alert and resolves true when the confirm button is pressed', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.text === 'Sign out')?.onPress?.();
    });
    await expect(confirmOnPhone(SIGN_OUT)).resolves.toBe(true);
  });

  it('phone: resolves false when cancelled', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.text === 'Cancel')?.onPress?.();
    });
    await expect(confirmOnPhone(SIGN_OUT)).resolves.toBe(false);
  });
});

describe('browser: location help', () => {
  it('explains how to allow location for the website, with no "Open settings" button', () => {
    expect(browserHelp.permission).toMatch(/browser/i);
    expect(browserHelp.permission).toMatch(/Allow/);
    expect(browserCanOpenSettings).toBe(false);
  });
});
