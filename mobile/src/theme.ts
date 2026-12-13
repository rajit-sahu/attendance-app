import { Platform } from 'react-native';

// Aria Holding brand (Brand Book, Visual Identity): ARIA Red #C00000 leads, black and white are the
// stage. The Red Circle is the signature device: the Check in button is one. Green and amber are kept
// only for status meaning (accepted, waiting).
export const colors = {
  ariaRed: '#C00000',
  black: '#000000',
  background: '#F5F5F5',
  surface: '#FFFFFF',
  text: '#111111',
  textMuted: '#5E5E5E',
  border: '#E0E0E0',
  primary: '#C00000',
  checkIn: '#C00000',
  checkOut: '#000000',
  disabled: '#9E9E9E',
  success: '#17663A',
  successBg: '#E6F3EA',
  error: '#9A0000',
  errorBg: '#FBEAEA',
  warning: '#8A5300',
  warningBg: '#FFF4E0',
  info: '#222222',
  infoBg: '#F0F0F0',
};

export const font = {
  /**
   * Helvetica, the brand typeface. iPhones have it built in. Android phones do not, so they use
   * their standard font unless the company adds its licensed Helvetica files (see "Brand and fonts" in the main README).
   */
  family: Platform.select<string | undefined>({ ios: 'Helvetica', default: undefined }),
  small: 15,
  body: 17,
  large: 20,
  title: 26,
  huge: 30,
};

export const space = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};
