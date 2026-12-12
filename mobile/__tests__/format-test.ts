import { formatDuration, plural, reasonText } from '../src/format';

describe('formatDuration', () => {
  it.each([
    [0, '0 min'],
    [59_999, '0 min'],
    [45 * 60_000, '45 min'],
    [60 * 60_000, '1 h 00 min'],
    [(3 * 60 + 5) * 60_000, '3 h 05 min'],
    [-5 * 60_000, '0 min'],
  ])('%p ms -> %p', (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });
});

describe('plural', () => {
  it('picks the right word', () => {
    expect(plural(1, 'punch', 'punches')).toBe('1 punch');
    expect(plural(3, 'punch', 'punches')).toBe('3 punches');
  });
});

describe('reasonText', () => {
  it('maps known reasons and tidies unknown ones', () => {
    expect(reasonText('outside_geofence')).toBe('Outside the workplace area');
    expect(reasonText('some_new_reason')).toBe('Some new reason');
    expect(reasonText(null)).toBe('Refused');
  });
});
