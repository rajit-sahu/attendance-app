// What to tell the employee when location can't be read, in the browser version (online demo).
const WHY = 'Aria Time reads your location only at the moment you check in or out.';

const permission = `Location is blocked for this website, so you can't check in or out yet. ${WHY}\n\nTo allow it: in your browser, tap the icon next to the web address (a lock or settings icon), set Location to "Allow", then reload the page.`;

const approximate =
  'Your browser only gave an approximate location, which is not accurate enough to confirm you are at work.\n\nAllow precise location for this website in your browser settings, then try again.';

const servicesOff = "Your device's location is turned off. Turn it on in your device settings, then try again.";

export const locationHelp = { permission, approximate, servicesOff };

/** A website can't open the browser's settings pages, so no "Open settings" button. */
export const SETTINGS_LINK_AVAILABLE = false;
