// "Are you sure?" dialog on a phone. The browser version (online demo) is confirm.web.ts,
// because React Native's Alert does nothing in a browser.
import { Alert } from 'react-native';

export interface ConfirmOptions {
  title: string;
  message: string;
  /** Label of the button that goes ahead, e.g. "Sign out". */
  confirmLabel: string;
}

/** Resolves true if the user confirms, false if they cancel or dismiss the dialog. */
export function confirmAction({ title, message, confirmLabel }: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
