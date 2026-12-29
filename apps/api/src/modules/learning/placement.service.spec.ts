/**
 * PrismaService is mocked so the suite runs without a generated Prisma
 * client or a database (prisma generate cannot download engines here).
 * @lingora/shared is used for real (built dist), so estimation behaviour
 * here is the shared estimatePlacement() behaviour.
 */
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

import { PLACEMENT_QUESTIONS } from './placement-questions';
import { PlacementService, shuffledOptions } from './placement.service';

function make() {
  const prisma = {
    placementResult: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'placement-1', createdAt: new Date(), ...data,
      })),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    profile: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  return { prisma, service: new PlacementService(prisma as never) };
}

/** Answer every question; correct up to `throughLevel`, wrong above it. */
function answersThrough(throughLevel: string) {
  const order = ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const limit = order.indexOf(throughLevel);
  return PLACEMENT_QUESTIONS.map((q) => {
    const options = shuffledOptions(q);
    const correct = options.find((o) => o.originalIndex === q.correctIndex);
    const wrong = options.find((o) => o.originalIndex !== q.correctIndex);
    return {
      questionId: q.id,
      selectedOptionId: (order.indexOf(q.level) <= limit ? correct : wrong)?.id ?? null,
    };
  });
}

describe('PlacementService.questions', () => {
  it('serves 28 A0–C2 questions without correct answers or explanations', () => {
    const { service } = make();
    const bank = service.questions();
    expect(bank.totalQuestions).toBe(28);
    expect(bank.levels).toEqual(['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
    for (const q of bank.questions) {
      expect(q.options).toHaveLength(4);
      expect(q).not.toHaveProperty('correctIndex');
      expect(q).not.toHaveProperty('explanation');
      for (const o of q.options) expect(Object.keys(o).sort()).toEqual(['id', 'text']);
    }
  });

  it('shuffles options deterministically so the correct answer is not always first', () => {
    const positions = PLACEMENT_QUESTIONS.map((q) => {
      const options = shuffledOptions(q);
      // Deterministic: same order on a second call.
      expect(shuffledOptions(q).map((o) => o.id)).toEqual(options.map((o) => o.id));
      return options.findIndex((o) => o.originalIndex === q.correctIndex);
    });
    expect(new Set(positions).size).toBeGreaterThan(1);
    expect(positions.filter((p) => p === 0).length).toBeLessThan(PLACEMENT_QUESTIONS.length);
  });
});

describe('PlacementService.submit', () => {
  it('estimates B1, persists the result and updates the profile level', async () => {
    const { prisma, service } = make();
    const result = await service.submit('user-1', {
      answers: answersThrough('B1'), updateProfile: true,
    });
    expect(result.level).toBe('B1');
    expect(result.recommendedStartLevel).toBe('B1');
    expect(result.nextLevel).toBe('B2');
    expect(result.correctCount).toBe(16); // A0–B1 = 4 levels x 4 items
    expect(result.profileUpdated).toBe(true);
    expect(result.review).toHaveLength(28);
    expect(prisma.placementResult.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'user-1', level: 'B1' }),
    });
    expect(prisma.profile.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' }, data: { currentLevel: 'B1' },
    });
  });

  it('all wrong estimates A0; all correct estimates C2; profile opt-out respected', async () => {
    const { prisma, service } = make();
    const low = await service.submit('user-1', {
      answers: answersThrough('none'), updateProfile: false,
    });
    expect(low.level).toBe('A0');
    expect(low.profileUpdated).toBe(false);
    expect(prisma.profile.updateMany).not.toHaveBeenCalled();
    const high = await service.submit('user-1', {
      answers: answersThrough('C2'), updateProfile: true,
    });
    expect(high.level).toBe('C2');
    expect(high.nextLevel).toBeNull();
  });

  it('rejects unknown questions, unknown options and duplicates', async () => {
    const { service } = make();
    await expect(service.submit('user-1', {
      answers: [{ questionId: 'nope', selectedOptionId: null }], updateProfile: true,
    })).rejects.toThrow('Unknown question');
    const first = PLACEMENT_QUESTIONS[0] as (typeof PLACEMENT_QUESTIONS)[number];
    await expect(service.submit('user-1', {
      answers: [{ questionId: first.id, selectedOptionId: 'bogus' }], updateProfile: true,
    })).rejects.toThrow('Unknown option');
    await expect(service.submit('user-1', {
      answers: [
        { questionId: first.id, selectedOptionId: null },
        { questionId: first.id, selectedOptionId: null },
      ],
      updateProfile: true,
    })).rejects.toThrow('Duplicate answer');
  });

  it('latest returns null when the user has no placement result', async () => {
    const { service } = make();
    await expect(service.latest('user-1')).resolves.toBeNull();
  });
});
