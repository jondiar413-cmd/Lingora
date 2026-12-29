jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));
jest.mock('@lingora/shared', () => ({
  CEFR_LEVELS: ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
  scoreQuiz: (answers: any[]) => {
    const bySkill: Record<string, { total: number; correct: number }> = {};
    let correct = 0;
    for (const a of answers) {
      const ok = a.selectedOptionId !== null && a.selectedOptionId === a.correctOptionId;
      if (ok) correct++;
      if (a.skill) {
        bySkill[a.skill] ??= { total: 0, correct: 0 };
        bySkill[a.skill].total++;
        if (ok) bySkill[a.skill].correct++;
      }
    }
    return {
      total: answers.length, correct,
      scorePercent: answers.length ? Math.round((correct / answers.length) * 100) : 0,
      bySkill,
      weakSkills: Object.entries(bySkill).filter(([, v]) => v.correct / v.total < 0.6).map(([k]) => k),
    };
  },
  // Planned Phase 4 shared helpers (reference behaviour).
  estimateIeltsBand: (raw: number, total: number) => {
    const eq = (raw / total) * 40;
    const table: Array<[number, number]> = [[39,9],[37,8.5],[35,8],[33,7.5],[30,7],[26,6.5],[23,6],[18,5.5],[16,5],[13,4.5],[10,4],[8,3.5],[6,3],[4,2.5],[2,2],[1,1]];
    for (const [min, band] of table) if (eq >= min) return band;
    return 0;
  },
  estimateToeflSectionScore: (raw: number, total: number) => Math.round((raw / total) * 30),
}), { virtual: false });

import { ExamsService } from './exams.service';
import { STARTER_TEMPLATES } from './exam-templates';

const question = (id: string, skill = 'reading') => ({
  id, skill, prompt: `Q ${id}`, explanation: `Why ${id}`,
  options: [
    { id: `${id}-ok`, text: 'right', isCorrect: true },
    { id: `${id}-no`, text: 'wrong', isCorrect: false },
  ],
});

function makePrisma() {
  return {
    exam: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      create: jest.fn(async ({ data }: any) => ({ id: 'exam1', ...data })),
    },
    examSection: { create: jest.fn(async ({ data }: any) => ({ id: `sec-${data.sortOrder}`, ...data })) },
    examQuestion: {
      findMany: jest.fn().mockResolvedValue([]),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    question: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: `q-${data.sortOrder}`, ...data })),
    },
    examAttempt: {
      create: jest.fn(async ({ data }: any) => ({ id: 'att1', ...data })),
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(async ({ data }: any) => ({ id: 'att1', ...data })),
    },
    placementResult: { create: jest.fn() },
    profile: { updateMany: jest.fn() },
  };
}

describe('starter templates', () => {
  it('are labelled starter/non-official with authored questions', () => {
    const svc = new ExamsService(makePrisma() as never);
    const templates = svc.templates();
    expect(templates.map((t) => t.type)).toEqual(['ielts', 'toefl']);
    for (const t of templates) {
      expect(t.starter).toBe(true);
      expect(t.official).toBe(false);
      expect(t.questionCount).toBe(12);
    }
    for (const t of STARTER_TEMPLATES) {
      for (const s of t.sections) for (const q of s.questions) {
        expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
        expect(q.explanation.length).toBeGreaterThan(5);
      }
    }
  });

  it('materialises a template into Exam/Section/Question rows on start', async () => {
    const prisma = makePrisma();
    prisma.exam.findFirst
      .mockResolvedValueOnce(null) // materialise lookup
      .mockResolvedValueOnce({ // start lookup
        id: 'exam1', slug: 'ielts-starter-mock-1', title: 'IELTS-style', type: 'ielts',
        isTemplate: true, durationMinutes: 30, instructions: '', sections: [],
      });
    prisma.question.findMany.mockResolvedValue([question('q1')]);
    const svc = new ExamsService(prisma as never);
    const started = await svc.startTemplate('me', 'ielts-starter-mock-1');
    expect(prisma.exam.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ isTemplate: true, status: 'published' }),
    }));
    expect(prisma.examSection.create).toHaveBeenCalledTimes(3);
    expect(prisma.question.create).toHaveBeenCalledTimes(12);
    expect(started.exam.starter).toBe(true);
    // Correct answers never leak pre-submit.
    expect(JSON.stringify(started)).not.toContain('isCorrect');
  });
});

describe('exam builder', () => {
  it('builds a private exam from bank questions, relaxing topic filter', async () => {
    const prisma = makePrisma();
    prisma.question.findMany
      .mockResolvedValueOnce([{ id: 'q1' }]) // strict: skill+level+topic
      .mockResolvedValueOnce([{ id: 'q1' }, { id: 'q2' }]); // relaxed topic
    const svc = new ExamsService(prisma as never);
    const built = await svc.build('me', {
      skill: 'reading', level: 'B1', topic: 'travel', count: 2, timed: true,
    });
    expect(built.relaxedFilters).toEqual(['topic']);
    expect(prisma.exam.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ownerId: 'me', skill: 'reading' }),
    }));
    expect(prisma.examQuestion.createMany).toHaveBeenCalledWith({
      data: [
        { examId: 'exam1', questionId: 'q1', sortOrder: 0 },
        { examId: 'exam1', questionId: 'q2', sortOrder: 1 },
      ],
    });
  });

  it('honestly 422s when the bank cannot fill the request', async () => {
    const prisma = makePrisma();
    prisma.question.findMany.mockResolvedValue([{ id: 'q1' }]);
    const svc = new ExamsService(prisma as never);
    await expect(svc.build('me', { skill: 'speaking', count: 5, timed: false }))
      .rejects.toMatchObject({ code: 'INSUFFICIENT_QUESTIONS' });
  });
});

describe('attempt lifecycle', () => {
  it('autosaves merged answers and submits autosaved answers with a report', async () => {
    const prisma = makePrisma();
    const svc = new ExamsService(prisma as never);
    prisma.examAttempt.findFirst.mockResolvedValue({
      id: 'att1', examId: 'exam1', submittedAt: null, status: 'in_progress',
      expiresAt: new Date(Date.now() + 60_000),
      answers: [{ questionId: 'q1', selectedOptionId: 'q1-ok' }],
      exam: { type: 'ielts', isTemplate: true },
    });
    prisma.examAttempt.update.mockImplementation(async ({ data }: any) => ({ id: 'att1', lastSavedAt: new Date(), ...data }));
    const saved = await svc.autosave('me', 'att1', {
      answers: [{ questionId: 'q2', selectedOptionId: 'q2-no' }],
    });
    expect(saved.savedCount).toBe(2);

    prisma.question.findMany.mockResolvedValue([question('q1'), question('q2', 'grammar')]);
    const result = await svc.submit('me', 'att1', { answers: [] });
    // q1 answered correctly in autosave fixture; q2 unanswered in submit set.
    expect(result.scorePercent).toBe(50);
    expect(result.bandScore).toBe(5.5); // 50% -> raw 20/40 in shared table
    expect(result.report.explanations).toHaveLength(2);
    expect(result.report.weakSkills).toContain('grammar');
    expect(result.report.recommendedPractice[0].route).toContain('/practice?skill=');
    expect(result.report.estimateDisclaimer).toContain('estimate');
  });

  it('expired attempts are marked expired and rejected with 410', async () => {
    const prisma = makePrisma();
    prisma.examAttempt.findFirst.mockResolvedValue({
      id: 'att1', examId: 'exam1', submittedAt: null, status: 'in_progress',
      expiresAt: new Date(Date.now() - 1000), answers: [], exam: { type: 'general' },
    });
    const svc = new ExamsService(prisma as never);
    await expect(svc.autosave('me', 'att1', {
      answers: [{ questionId: 'q1', selectedOptionId: null }],
    })).rejects.toMatchObject({ code: 'ATTEMPT_EXPIRED' });
    expect(prisma.examAttempt.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'expired' },
    }));
  });

  it('TOEFL-style attempts get a scaled score estimate', async () => {
    const prisma = makePrisma();
    prisma.examAttempt.findFirst.mockResolvedValue({
      id: 'att1', examId: 'exam1', submittedAt: null, status: 'in_progress',
      expiresAt: null, answers: [], exam: { type: 'toefl', isTemplate: true },
    });
    prisma.question.findMany.mockResolvedValue([question('q1')]);
    const svc = new ExamsService(prisma as never);
    const result = await svc.submit('me', 'att1', {
      answers: [{ questionId: 'q1', selectedOptionId: 'q1-ok' }],
    });
    expect(result.scaledScore).toBe(120);
    expect(result.bandScore).toBeNull();
  });
});
