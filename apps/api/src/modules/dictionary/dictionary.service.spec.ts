jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));
jest.mock('@lingora/shared', () => ({
  CEFR_LEVELS: ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
}), { virtual: false });

import { patchLessonSchema, patchVocabularySchema, upsertVocabularySchema } from '../cms/cms.service';
import { DictionaryService, flashcardBack } from './dictionary.service';

describe('flashcardBack', () => {
  it('includes definition, Persian gloss and example when present', () => {
    expect(flashcardBack({ definition: 'A building.', faTranslation: 'خانه', exampleEn: 'Their house is big.' }))
      .toBe('A building.\nخانه\nExample: Their house is big.');
    expect(flashcardBack({ definition: 'A building.' })).toBe('A building.');
  });
});

describe('DictionaryService save/unsave', () => {
  function make() {
    const prisma = {
      vocabularyEntry: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'vocab-1', headword: 'house', definition: 'A building.',
          faTranslation: 'خانه', exampleEn: 'Their house is big.',
        }),
      },
      savedWord: {
        upsert: jest.fn().mockResolvedValue({ id: 'saved-1' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      flashcard: {
        upsert: jest.fn().mockResolvedValue({ id: 'card-1', dueAt: new Date(), repetitions: 0 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    return { prisma, service: new DictionaryService(prisma as never) };
  }

  it('save upserts SavedWord and an SRS flashcard due now', async () => {
    const { prisma, service } = make();
    const result = await service.save('user-1', 'vocab-1');
    expect(result.flashcard.id).toBe('card-1');
    expect(prisma.savedWord.upsert).toHaveBeenCalled();
    const cardCall = prisma.flashcard.upsert.mock.calls[0][0];
    expect(cardCall.where).toEqual({
      userId_vocabularyEntryId: { userId: 'user-1', vocabularyEntryId: 'vocab-1' },
    });
    expect(cardCall.create.front).toBe('house');
    expect(cardCall.create.back).toContain('خانه');
    expect(cardCall.create.dueAt).toBeInstanceOf(Date);
    // Re-save un-archives and resurfaces the card without resetting SM-2.
    expect(cardCall.update.deletedAt).toBeNull();
    expect(cardCall.update).not.toHaveProperty('repetitions');
  });

  it('unsave removes the saved word and archives (not deletes) the card', async () => {
    const { prisma, service } = make();
    await expect(service.unsave('user-1', 'vocab-1'))
      .resolves.toEqual({ removed: true, flashcardArchived: true });
    expect(prisma.flashcard.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { deletedAt: expect.any(Date) },
    }));
  });

  it('save rejects unknown/unpublished entries', async () => {
    const { prisma, service } = make();
    prisma.vocabularyEntry.findFirst.mockResolvedValue(null);
    await expect(service.save('user-1', 'nope')).rejects.toThrow('Word not found');
  });
});

describe('CMS schemas', () => {
  it('patch lesson requires at least one field and validates enums', () => {
    expect(patchLessonSchema.safeParse({}).success).toBe(false);
    expect(patchLessonSchema.safeParse({ title: 'New' }).success).toBe(true);
    expect(patchLessonSchema.safeParse({ type: 'bogus' }).success).toBe(false);
  });

  it('vocabulary create defaults lists/fa fields; patch is partial', () => {
    const parsed = upsertVocabularySchema.parse({
      headword: 'house', partOfSpeech: 'noun', definition: 'A building.',
    });
    expect(parsed.faTranslation).toBe('');
    expect(parsed.examples).toEqual([]);
    expect(patchVocabularySchema.safeParse({ faTranslation: 'خانه' }).success).toBe(true);
    expect(patchVocabularySchema.safeParse({}).success).toBe(false);
  });
});
