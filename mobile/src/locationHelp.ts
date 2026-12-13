// What to tell the employee when location can't be read, on a phone.
// The browser version (online demo) is locationHelp.web.ts.
import { Platform } from 'react-native';

const WHY = 'Aria Time reads your location only at the moment you check in or out.';

const permission =
  Platform.OS === 'ios'
    ? `Location access is off for Aria Time, so you can't check in or out yet. ${WHY}\n\nTo turn it on: open Settings › Aria Time › Location, choose "While Using the App" and turn on "Precise Location".`
    : `Location permission is off for Aria Time, so you can't check in or out yet. ${WHY}\n\nTo turn it on: open Settings › Apps › Aria Time › Permissions › Location, choose "Allow only while using the app" and turn on "Use precise location".`;

const approximate =
  Platform.OS === 'ios'
    ? `Aria Time only has your approximate location, which is not accurate enough to confirm you are at work.\n\nOpen Settings › Aria Time › Location and turn on "Precise Location".`
    : `Aria Time only has your approximate location, which is not accurate enough to confirm you are at work.\n\nOpen Settings › Apps › Aria Time › Permissions › Location and turn on "Use precise location".`;

const servicesOff =
  Platform.OS === 'ios'
    ? 'Location Services are turned off on this phone. Turn them on in Settings › Privacy & Security › Location Services, then try again.'
    : 'Location is turned off on this phone. Turn it on from the quick settings panel (swipe down from the top of the screen), then try again.';

export const locationHelp = { permission, approximate, servicesOff };

/** Phones can open the app's own settings page from a button. */
export const SETTINGS_LINK_AVAILABLE = true;
