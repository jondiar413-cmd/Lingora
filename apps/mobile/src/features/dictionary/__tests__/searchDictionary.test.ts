import { searchDictionary } from '../searchDictionary';
import type { DictionaryEntry } from '../../../data/seed';

const entries: DictionaryEntry[] = [
  { id: '1', headword: 'meet', phonetic: '/miːt/', partOfSpeech: 'verb', level: 'A1', definitionEn: 'see someone', definitionFa: 'ملاقات کردن', example: 'Nice to meet you.', collocations: ['meet a friend'] },
  { id: '2', headword: 'meeting', phonetic: '/ˈmiːtɪŋ/', partOfSpeech: 'noun', level: 'A2', definitionEn: 'a gathering', definitionFa: 'جلسه', example: 'The meeting is at 9.', collocations: [] },
  { id: '3', headword: 'hello', phonetic: '/həˈləʊ/', partOfSpeech: 'exclamation', level: 'A1', definitionEn: 'a greeting', definitionFa: 'سلام', example: 'Hello!', collocations: [] },
];

describe('searchDictionary', () => {
  it('ranks exact headword above prefix matches', () => {
    expect(searchDictionary(entries, 'meet').map((e) => e.headword)).toEqual(['meet', 'meeting']);
  });
  it('matches Persian definitions', () => {
    expect(searchDictionary(entries, 'سلام').map((e) => e.headword)).toEqual(['hello']);
  });
  it('filters by CEFR level and returns all alphabetically for empty query', () => {
    expect(searchDictionary(entries, '', 'A1').map((e) => e.headword)).toEqual(['hello', 'meet']);
  });
  it('returns empty for no match', () => {
    expect(searchDictionary(entries, 'zzzz')).toEqual([]);
  });
});
