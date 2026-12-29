jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => () => undefined) },
}));

import { normalizeNextLesson } from '../learningApi';

describe('normalizeNextLesson', () => {
  it('accepts lesson/nextLesson/data/bare shapes', () => {
    expect(normalizeNextLesson({ lesson: { id: 'a1-l2', title: 'The verb be' } })?.id).toBe('a1-l2');
    expect(normalizeNextLesson({ nextLesson: { id: 'x', title: 'T', cefrLevel: 'A2' } }))
      .toMatchObject({ id: 'x', level: 'A2' });
    expect(normalizeNextLesson({ data: { next: { id: 'y', title: 'T2' } } })?.id).toBe('y');
    expect(normalizeNextLesson({ id: 'z', title: 'T3', minutes: 9 })).toMatchObject({ minutes: 9 });
  });
  it('returns null for empty/malformed payloads', () => {
    expect(normalizeNextLesson(null)).toBeNull();
    expect(normalizeNextLesson({})).toBeNull();
    expect(normalizeNextLesson({ lesson: null })).toBeNull();
  });
});
