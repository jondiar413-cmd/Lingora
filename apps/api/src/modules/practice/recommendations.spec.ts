/**
 * PrismaService is mocked so the suite runs without a generated Prisma
 * client or a database (prisma generate cannot download engines here).
 */
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

import { PracticeService } from './practice.service';

describe('PracticeService.recommendations', () => {
  it('aggregates attempt/exam/skill/AI-feedback signals into weak skills', async () => {
    const prisma = {
      attempt: {
        findMany: jest.fn().mockResolvedValue([
          { weakSkills: ['grammar'], scorePercent: 40 },
          { weakSkills: ['grammar', 'vocabulary'], scorePercent: 50 },
        ]),
      },
      examAttempt: {
        findMany: jest.fn().mockResolvedValue([{ scorePercent: 55 }]),
      },
      skillProgress: {
        findMany: jest.fn().mockResolvedValue([
          { skill: 'listening', mastery: 0.3, xp: 120 },
          { skill: 'reading', mastery: 0.95, xp: 900 },
        ]),
      },
      aiMessage: {
        findMany: jest.fn().mockResolvedValue([
          { feedback: { issues: [{ type: 'grammar' }, { type: 'word-choice' }] } },
          { feedback: null },
        ]),
      },
    };
    const service = new PracticeService(prisma as never);
    const report = await service.recommendations('user-1');
    const skills = report.weakSkills.map((w) => w.skill);
    expect(skills).toContain('grammar');
    expect(skills).toContain('listening');
    expect(skills).not.toContain('reading');
    expect(report.recommendations.length).toBeGreaterThan(0);
    for (const rec of report.recommendations) {
      expect(rec).toMatchObject({
        id: expect.stringMatching(/^rec-/),
        route: expect.stringContaining('skill='),
      });
      expect(rec.title.length).toBeGreaterThan(0);
      expect(rec.reason.length).toBeGreaterThan(0);
    }
  });

  it('no signals -> empty report, nothing invented', async () => {
    const prisma = {
      attempt: { findMany: jest.fn().mockResolvedValue([]) },
      examAttempt: { findMany: jest.fn().mockResolvedValue([]) },
      skillProgress: { findMany: jest.fn().mockResolvedValue([]) },
      aiMessage: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new PracticeService(prisma as never);
    await expect(service.recommendations('user-1'))
      .resolves.toEqual({ weakSkills: [], recommendations: [] });
  });
});
