jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => () => undefined) },
}));

import { localExamSession, normalizeExamSession, normalizeReport, scoreLocally } from '../examApi';

describe('examApi normalize/score', () => {
  it('normalizes a server exam payload', () => {
    const session = normalizeExamSession({
      data: {
        exam: { id: 'e1', title: 'A2 grammar', durationMinutes: 15 },
        attempt: { id: 'att1' },
        questions: [
          { id: 'q1', prompt: 'She ___ a teacher.', skill: 'grammar',
            options: [{ id: 'a', text: 'am' }, { id: 'b', text: 'is' }] },
          { id: 'bad', prompt: 'No options', options: [] },
        ],
      },
    }, 'Exam');
    expect(session).toMatchObject({ examId: 'e1', attemptId: 'att1', durationMinutes: 15, source: 'server' });
    expect(session?.questions).toHaveLength(1);
  });

  it('returns null when no usable questions', () => {
    expect(normalizeExamSession({ questions: [] }, 'Exam')).toBeNull();
    expect(normalizeExamSession(null, 'Exam')).toBeNull();
  });

  it('local fallback is labeled local and scores with weakness', () => {
    const session = localExamSession({
      skill: 'mixed', level: 'A1', topic: '', count: 5, timed: true, durationMinutes: 10,
    });
    expect(session.source).toBe('local');
    const answers = Object.fromEntries(
      session.questions.map((q) => [q.id, q.correctOptionId ?? 'x']));
    const report = scoreLocally(session.questions, answers);
    expect(report.percent).toBe(100);
    expect(report.weakSkills).toEqual([]);
    const blank = scoreLocally(session.questions, {});
    expect(blank.correct).toBe(0);
    expect(blank.weakSkills.length).toBeGreaterThan(0);
  });

  it('normalizeReport prefers server numbers and band', () => {
    const session = localExamSession({
      skill: 'grammar', level: 'A1', topic: '', count: 2, timed: false, durationMinutes: 10,
    });
    const report = normalizeReport(
      { report: { correct: 1, total: 2, bandEstimate: '6.5', weakSkills: ['grammar'] } },
      session.questions, {},
    );
    expect(report).toMatchObject({ correct: 1, total: 2, percent: 50, bandEstimate: '6.5', source: 'server' });
    expect(report.weakSkills).toEqual(['grammar']);
  });
});
