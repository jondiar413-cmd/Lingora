/**
 * LINGORA seed / starter-content import pipeline.
 *
 * Idempotent: every row is upserted by natural key, so running twice does
 * not duplicate content. Content is the STARTER set from seed-data.ts
 * (STARTER_SEED_VERSION, starter-v2) — one starter course per CEFR
 * level A0–C2, not a full curriculum.
 *
 * Run (after `prisma generate` + migrate, with DATABASE_URL set):
 *   pnpm --filter @lingora/api prisma:seed
 * The script compiles this file with the bundled tsc (no ts-node dependency)
 * and runs it with node.
 */
import { PrismaClient } from '@prisma/client';
import { STARTER_COURSES, STARTER_SEED_VERSION, STARTER_VOCABULARY } from './seed-data';

const prisma = new PrismaClient();

// Mirrors @lingora/shared PLANS / TUTORS (kept inline: the seed runs as
// plain CommonJS and shared currently ships ESM TS; keep values in sync).
const PLANS = [
  {
    slug: 'free', name: 'Free',
    limits: { aiMessagesPerDay: 20, aiVoiceMinutesPerDay: 5, downloads: 5, flashcards: 200 },
    features: ['core-courses', 'dictionary-basic', 'daily-goals'],
  },
  {
    slug: 'premium', name: 'Premium',
    limits: { aiMessagesPerDay: 1000, aiVoiceMinutesPerDay: 120, downloads: 10000, flashcards: 100000 },
    features: [
      'core-courses', 'dictionary-basic', 'dictionary-advanced', 'daily-goals',
      'exam-simulations', 'offline-downloads', 'ai-voice', 'pronunciation-analysis',
    ],
  },
];

const TUTORS = [
  { slug: 'english-teacher', name: 'English Teacher', focus: 'Structured lessons & explanation', minLevel: 'A0', premium: false },
  { slug: 'conversation-partner', name: 'Conversation Partner', focus: 'Natural conversation practice', minLevel: 'A1', premium: false },
  { slug: 'grammar-expert', name: 'Grammar Expert', focus: 'Grammar rules & correction', minLevel: 'A1', premium: false },
  { slug: 'pronunciation-coach', name: 'Pronunciation Coach', focus: 'Sounds, stress, intonation', minLevel: 'A1', premium: true },
  { slug: 'vocabulary-expert', name: 'Vocabulary Expert', focus: 'Words, collocations, word families', minLevel: 'A0', premium: false },
  { slug: 'writing-assistant', name: 'Writing Assistant', focus: 'Writing feedback & rewriting', minLevel: 'A2', premium: true },
  { slug: 'reading-coach', name: 'Reading Coach', focus: 'Comprehension strategies', minLevel: 'A1', premium: false },
  { slug: 'listening-coach', name: 'Listening Coach', focus: 'Listening strategies', minLevel: 'A1', premium: false },
  { slug: 'exam-coach', name: 'IELTS/TOEFL Coach', focus: 'Exam strategy & scoring', minLevel: 'B1', premium: true },
] as const;

async function seedRolesPlansTutors(): Promise<void> {
  for (const name of ['learner', 'viewer', 'editor', 'admin'] as const) {
    await prisma.role.upsert({ where: { name }, update: {}, create: { name } });
  }
  for (const plan of PLANS) {
    await prisma.plan.upsert({
      where: { slug: plan.slug },
      update: { name: plan.name, limits: plan.limits, features: plan.features },
      create: plan,
    });
  }
  for (const tutor of TUTORS) {
    await prisma.aiTutor.upsert({
      where: { slug: tutor.slug },
      update: { name: tutor.name, focus: tutor.focus, minLevel: tutor.minLevel, premium: tutor.premium },
      create: {
        ...tutor,
        // Server-only persona prompt; refined in modules/ai-gateway/tutor-prompts.ts.
        systemPrompt: `You are the LINGORA ${tutor.name}. Focus: ${tutor.focus}. Adapt to the learner's CEFR level, be encouraging, and correct gently with examples.`,
      },
    });
  }
}

async function seedCourses(): Promise<{ courses: number; chapters: number; lessons: number; exercises: number }> {
  let chapters = 0;
  let lessons = 0;
  let exercises = 0;
  for (const [courseIndex, seedCourse] of STARTER_COURSES.entries()) {
    const course = await prisma.course.upsert({
      where: { slug: seedCourse.slug },
      update: {
        title: seedCourse.title, description: seedCourse.description,
        level: seedCourse.level, status: 'published', sortOrder: courseIndex, deletedAt: null,
      },
      create: {
        slug: seedCourse.slug, title: seedCourse.title, description: seedCourse.description,
        level: seedCourse.level, status: 'published', sortOrder: courseIndex,
      },
    });
    for (const [chapterIndex, seedChapter] of seedCourse.chapters.entries()) {
      const existingChapter = await prisma.chapter.findFirst({
        where: { courseId: course.id, sortOrder: chapterIndex },
      });
      const chapter = existingChapter
        ? await prisma.chapter.update({
            where: { id: existingChapter.id },
            data: { title: seedChapter.title, status: 'published', deletedAt: null },
          })
        : await prisma.chapter.create({
            data: {
              courseId: course.id, title: seedChapter.title,
              sortOrder: chapterIndex, status: 'published',
            },
          });
      chapters += 1;
      for (const [lessonIndex, seedLesson] of seedChapter.lessons.entries()) {
        const lessonData = {
          title: seedLesson.title, type: seedLesson.type, skill: seedLesson.skill,
          level: seedCourse.level, status: 'published' as const,
          sortOrder: lessonIndex, xpReward: seedLesson.xpReward,
          blocks: seedLesson.blocks, deletedAt: null,
        };
        const lesson = await prisma.lesson.upsert({
          where: { chapterId_slug: { chapterId: chapter.id, slug: seedLesson.slug } },
          update: lessonData,
          create: { chapterId: chapter.id, slug: seedLesson.slug, ...lessonData },
        });
        lessons += 1;

        // One starter exercise per lesson (sortOrder 0); questions are
        // replaced wholesale so edits in seed-data propagate on re-run.
        const existingExercise = await prisma.exercise.findFirst({
          where: { lessonId: lesson.id, sortOrder: 0 },
        });
        const exercise = existingExercise
          ? await prisma.exercise.update({
              where: { id: existingExercise.id },
              data: {
                type: seedLesson.exercise.type, skill: seedLesson.skill,
                prompt: seedLesson.exercise.prompt, status: 'published', deletedAt: null,
              },
            })
          : await prisma.exercise.create({
              data: {
                lessonId: lesson.id, type: seedLesson.exercise.type, skill: seedLesson.skill,
                prompt: seedLesson.exercise.prompt, status: 'published', sortOrder: 0,
              },
            });
        exercises += 1;
        await prisma.question.deleteMany({ where: { exerciseId: exercise.id } });
        for (const [qIndex, q] of seedLesson.exercise.questions.entries()) {
          await prisma.question.create({
            data: {
              exerciseId: exercise.id, skill: seedLesson.skill, prompt: q.prompt,
              explanation: q.explanation, sortOrder: qIndex,
              options: {
                create: q.options.map((o, oIndex) => ({
                  text: o.text, isCorrect: o.isCorrect, sortOrder: oIndex,
                })),
              },
            },
          });
        }
      }
    }
  }
  return { courses: STARTER_COURSES.length, chapters, lessons, exercises };
}

async function seedVocabulary(): Promise<number> {
  for (const entry of STARTER_VOCABULARY) {
    const data = {
      ipa: entry.ipa, level: entry.level, definition: entry.definition,
      status: 'published' as const, faTranslation: entry.faTranslation,
      exampleEn: entry.exampleEn, exampleFa: entry.exampleFa,
      examples: [entry.exampleEn], synonyms: entry.synonyms,
      collocations: entry.collocations, deletedAt: null,
    };
    await prisma.vocabularyEntry.upsert({
      where: { headword_partOfSpeech: { headword: entry.headword, partOfSpeech: entry.partOfSpeech } },
      update: data,
      create: { headword: entry.headword, partOfSpeech: entry.partOfSpeech, ...data },
    });
  }
  return STARTER_VOCABULARY.length;
}

async function main(): Promise<void> {
  await seedRolesPlansTutors();
  const content = await seedCourses();
  const vocabulary = await seedVocabulary();
  const version = Number(STARTER_SEED_VERSION.replace(/\D/g, '')) || 1;
  await prisma.contentVersion.upsert({
    where: { entityType_entityId_version: { entityType: 'seed', entityId: STARTER_SEED_VERSION, version } },
    update: { payload: { ...content, vocabulary } },
    create: {
      entityType: 'seed', entityId: STARTER_SEED_VERSION, version,
      payload: { ...content, vocabulary },
    },
  });
  console.log(
    `Seeded ${STARTER_SEED_VERSION} (starter content, not a full curriculum): ` +
      `${content.courses} courses, ${content.chapters} chapters, ${content.lessons} lessons, ` +
      `${content.exercises} exercises, ${vocabulary} vocabulary entries, roles/plans/tutors.`,
  );
}

main()
  .catch((err: unknown) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
