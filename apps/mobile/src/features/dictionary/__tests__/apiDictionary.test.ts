jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => () => undefined) },
}));

import { normalizeDictionaryEntry, saveDictionaryEntry } from '../apiDictionary';

describe('normalizeDictionaryEntry', () => {
  it('maps canonical API fields', () => {
    expect(normalizeDictionaryEntry({
      id: 'w1', headword: 'meet', phonetic: '/miːt/', partOfSpeech: 'verb',
      level: 'A1', definitionEn: 'see someone', definitionFa: 'ملاقات کردن',
      example: 'Nice to meet you.', collocations: ['meet a friend'],
    })).toMatchObject({ id: 'w1', headword: 'meet', level: 'A1', definitionFa: 'ملاقات کردن' });
  });
  it('maps alias fields and drops rows without a headword', () => {
    expect(normalizeDictionaryEntry({
      id: 'w2', word: 'journey', ipa: '/ˈdʒɜːni/', cefrLevel: 'A2',
      definition: 'travel', translationFa: 'سفر',
    })).toMatchObject({ headword: 'journey', phonetic: '/ˈdʒɜːni/', level: 'A2', definitionFa: 'سفر' });
    expect(normalizeDictionaryEntry({ id: 'x' })).toBeNull();
    expect(normalizeDictionaryEntry(null)).toBeNull();
  });
});

describe('saveDictionaryEntry', () => {
  it('reports needsAuth on 401 instead of claiming the word was saved', async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: false, status: 401,
      text: async () => JSON.stringify({ message: 'Unauthorized' }),
    })) as unknown as typeof fetch;
    await expect(saveDictionaryEntry('w1')).resolves.toMatchObject({ ok: false, needsAuth: true });
  });
});
