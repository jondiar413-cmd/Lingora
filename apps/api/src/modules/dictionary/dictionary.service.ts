import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

/** Flashcard back text built from a dictionary entry (pure, unit-tested). */
export function flashcardBack(entry: {
  definition: string;
  faTranslation?: string | null;
  exampleEn?: string | null;
}): string {
  const parts = [entry.definition];
  if (entry.faTranslation) parts.push(entry.faTranslation);
  if (entry.exampleEn) parts.push(`Example: ${entry.exampleEn}`);
  return parts.join('\n');
}

/**
 * Smart-dictionary reads over published VocabularyEntry rows.
 * Saving a word also creates/refreshes its SRS flashcard (due immediately);
 * unsaving removes the SavedWord and soft-deletes (archives) the flashcard,
 * preserving its review history. Re-saving restores the card, due now,
 * with its previous SM-2 state intact.
 * TODO: pg_trgm / full-text index for fuzzy + prefix search at scale, and a
 * Redis cache for hot headwords. `contains` is fine for the seeded MVP set.
 */
@Injectable()
export class DictionaryService {
  constructor(private readonly prisma: PrismaService) {}

  search(q: string, limit = 20) {
    return this.prisma.vocabularyEntry.findMany({
      where: { deletedAt: null, status: 'published', headword: { contains: q, mode: 'insensitive' } },
      orderBy: { headword: 'asc' }, take: Math.min(limit, 50),
      select: {
        id: true, headword: true, partOfSpeech: true, ipa: true, level: true,
        definition: true, faTranslation: true,
      },
    });
  }

  async entry(id: string, userId: string) {
    const entry = await this.prisma.vocabularyEntry.findFirst({
      where: { id, deletedAt: null, status: 'published' },
      include: { translations: true, savedBy: { where: { userId }, select: { id: true } } },
    });
    if (!entry) throw new NotFoundException('Word not found');
    const { savedBy, ...rest } = entry;
    return { ...rest, saved: savedBy.length > 0 };
  }

  async save(userId: string, vocabularyEntryId: string) {
    const entry = await this.prisma.vocabularyEntry.findFirst({
      where: { id: vocabularyEntryId, deletedAt: null, status: 'published' },
    });
    if (!entry) throw new NotFoundException('Word not found');
    const now = new Date();
    const [savedWord, flashcard] = await this.prisma.$transaction([
      this.prisma.savedWord.upsert({
        where: { userId_vocabularyEntryId: { userId, vocabularyEntryId } },
        update: {}, create: { userId, vocabularyEntryId },
      }),
      this.prisma.flashcard.upsert({
        where: { userId_vocabularyEntryId: { userId, vocabularyEntryId } },
        // Refresh text + un-archive + make due now; keep SM-2 state.
        update: {
          front: entry.headword, back: flashcardBack(entry),
          deletedAt: null, dueAt: now,
        },
        create: {
          userId, vocabularyEntryId, front: entry.headword,
          back: flashcardBack(entry), dueAt: now,
        },
      }),
    ]);
    return {
      savedWord,
      flashcard: { id: flashcard.id, dueAt: flashcard.dueAt, repetitions: flashcard.repetitions },
    };
  }

  async unsave(
    userId: string, vocabularyEntryId: string,
  ): Promise<{ removed: boolean; flashcardArchived: boolean }> {
    const [saved, cards] = await this.prisma.$transaction([
      this.prisma.savedWord.deleteMany({ where: { userId, vocabularyEntryId } }),
      this.prisma.flashcard.updateMany({
        where: { userId, vocabularyEntryId, deletedAt: null },
        data: { deletedAt: new Date() },
      }),
    ]);
    return { removed: saved.count > 0, flashcardArchived: cards.count > 0 };
  }

  saved(userId: string) {
    return this.prisma.savedWord.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, include: { vocabularyEntry: true },
    });
  }
}
