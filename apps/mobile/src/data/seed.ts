import type { CefrLevel, SrsState } from '@lingora/shared';
import { initialSrs } from '@lingora/shared';
import type { Skill } from '../store/useAppStore';

/**
 * SEED / DEV CONTENT ONLY.
 * Hand-written sample data so screens and local logic (quiz scoring, SRS,
 * dictionary search) are demonstrable offline. Production content comes
 * from the CMS via the backend API; nothing here is presented as a full
 * curriculum. Shapes mirror the planned API payloads.
 */

export interface Lesson {
  id: string;
  title: string;
  level: CefrLevel;
  skill: Skill;
  minutes: number;
  objective: string;
  body: string[];
  examples: { en: string; fa: string }[];
  vocabulary: string[];
}
export interface Chapter { id: string; title: string; lessons: Lesson[] }
export interface Course { id: string; level: CefrLevel; title: string; chapters: Chapter[] }

export const seedCourses: Course[] = [
  {
    id: 'course-a1', level: 'A1', title: 'A1 · Foundations',
    chapters: [
      {
        id: 'a1-ch1', title: 'Introducing yourself',
        lessons: [
          {
            id: 'a1-l1', title: 'Hello! My name is…', level: 'A1', skill: 'speaking', minutes: 8,
            objective: 'Introduce yourself and ask someone’s name.',
            body: [
              'Use “My name is …” to say your name, and “What is your name?” to ask.',
              '“I am from …” says where you come from. “Nice to meet you” is a polite greeting.',
            ],
            examples: [
              { en: 'Hello, my name is Sara. I am from Tehran.', fa: 'سلام، اسم من سارا است. من اهل تهران هستم.' },
              { en: 'Nice to meet you!', fa: 'از آشنایی با شما خوشحالم!' },
            ],
            vocabulary: ['hello', 'name', 'meet'],
          },
          {
            id: 'a1-l2', title: 'The verb “be”', level: 'A1', skill: 'grammar', minutes: 10,
            objective: 'Use am / is / are correctly.',
            body: [
              'I am, you/we/they are, he/she/it is.',
              'Short forms: I’m, you’re, he’s. Negatives add “not”: I am not, she isn’t.',
            ],
            examples: [
              { en: 'She is a teacher. They are students.', fa: 'او معلم است. آن‌ها دانش‌آموز هستند.' },
            ],
            vocabulary: ['teacher', 'student'],
          },
        ],
      },
      {
        id: 'a1-ch2', title: 'Daily life',
        lessons: [
          {
            id: 'a1-l3', title: 'My daily routine', level: 'A1', skill: 'vocabulary', minutes: 9,
            objective: 'Talk about everyday actions in the present simple.',
            body: ['I get up at 7. I have breakfast. I go to work by bus.'],
            examples: [{ en: 'I get up early every day.', fa: 'من هر روز زود بیدار می‌شوم.' }],
            vocabulary: ['early', 'breakfast', 'every'],
          },
        ],
      },
    ],
  },
  {
    id: 'course-a2', level: 'A2', title: 'A2 · Everyday English',
    chapters: [{
      id: 'a2-ch1', title: 'Past experiences',
      lessons: [{
        id: 'a2-l1', title: 'Past simple: regular verbs', level: 'A2', skill: 'grammar', minutes: 12,
        objective: 'Describe finished past actions with -ed verbs.',
        body: ['Add -ed for most verbs: work → worked, watch → watched. Watch spelling: study → studied.'],
        examples: [{ en: 'We watched a film last night.', fa: 'دیشب فیلم تماشا کردیم.' }],
        vocabulary: ['last', 'night'],
      }],
    }],
  },
  {
    id: 'course-b1', level: 'B1', title: 'B1 · Independent User',
    chapters: [{
      id: 'b1-ch1', title: 'Opinions and plans',
      lessons: [{
        id: 'b1-l1', title: 'Giving opinions', level: 'B1', skill: 'speaking', minutes: 12,
        objective: 'Give and justify an opinion politely.',
        body: ['Use “In my opinion…”, “I think… because…”, and agree/disagree politely: “I see your point, but…”'],
        examples: [{ en: 'In my opinion, practice matters more than talent.', fa: 'به نظر من تمرین از استعداد مهم‌تر است.' }],
        vocabulary: ['opinion', 'practice'],
      }],
    }],
  },
];

export const allSeedLessons: Lesson[] = seedCourses.flatMap((c) =>
  c.chapters.flatMap((ch) => ch.lessons),
);
export function lessonById(id: string): Lesson | undefined {
  return allSeedLessons.find((l) => l.id === id);
}

export interface QuizQuestion {
  id: string;
  prompt: string;
  skill: Skill;
  options: { id: string; text: string }[];
  correctOptionId: string;
  explanation: string;
}

export const seedQuiz: QuizQuestion[] = [
  {
    id: 'q1', prompt: 'She ___ a teacher.', skill: 'grammar',
    options: [{ id: 'a', text: 'am' }, { id: 'b', text: 'is' }, { id: 'c', text: 'are' }],
    correctOptionId: 'b', explanation: 'He/she/it takes “is”: She is a teacher.',
  },
  {
    id: 'q2', prompt: 'Choose the correct sentence.', skill: 'grammar',
    options: [
      { id: 'a', text: 'They is students.' }, { id: 'b', text: 'They are students.' },
      { id: 'c', text: 'They am students.' },
    ],
    correctOptionId: 'b', explanation: 'They/we/you take “are”.',
  },
  {
    id: 'q3', prompt: '“Breakfast” is…', skill: 'vocabulary',
    options: [
      { id: 'a', text: 'the morning meal' }, { id: 'b', text: 'the evening meal' },
      { id: 'c', text: 'a drink' },
    ],
    correctOptionId: 'a', explanation: 'Breakfast is the first meal of the day.',
  },
  {
    id: 'q4', prompt: 'I get up ___ every day.', skill: 'vocabulary',
    options: [{ id: 'a', text: 'early' }, { id: 'b', text: 'hungry' }, { id: 'c', text: 'tired' }],
    correctOptionId: 'a', explanation: '“Early” describes time; the others describe feelings.',
  },
  {
    id: 'q5', prompt: '“Nice to ___ you!”', skill: 'speaking',
    options: [{ id: 'a', text: 'meet' }, { id: 'b', text: 'meets' }, { id: 'c', text: 'meeting' }],
    correctOptionId: 'a', explanation: 'After “to” use the base verb: nice to meet you.',
  },
];

export interface DictionaryEntry {
  id: string;
  headword: string;
  phonetic: string;
  partOfSpeech: string;
  level: CefrLevel;
  definitionEn: string;
  definitionFa: string;
  example: string;
  collocations: string[];
}

export const seedDictionary: DictionaryEntry[] = [
  { id: 'd-hello', headword: 'hello', phonetic: '/həˈləʊ/', partOfSpeech: 'exclamation', level: 'A1', definitionEn: 'A greeting when meeting someone.', definitionFa: 'سلام', example: 'Hello, how are you?', collocations: ['say hello'] },
  { id: 'd-meet', headword: 'meet', phonetic: '/miːt/', partOfSpeech: 'verb', level: 'A1', definitionEn: 'To see and talk to someone for the first time, or by arrangement.', definitionFa: 'ملاقات کردن', example: 'Nice to meet you.', collocations: ['meet a friend', 'meet at 7'] },
  { id: 'd-teacher', headword: 'teacher', phonetic: '/ˈtiːtʃə/', partOfSpeech: 'noun', level: 'A1', definitionEn: 'A person who teaches.', definitionFa: 'معلم', example: 'She is an English teacher.', collocations: ['English teacher'] },
  { id: 'd-early', headword: 'early', phonetic: '/ˈɜːli/', partOfSpeech: 'adverb/adjective', level: 'A1', definitionEn: 'Before the usual or expected time.', definitionFa: 'زود', example: 'I get up early.', collocations: ['early morning', 'arrive early'] },
  { id: 'd-breakfast', headword: 'breakfast', phonetic: '/ˈbrekfəst/', partOfSpeech: 'noun', level: 'A1', definitionEn: 'The first meal of the day.', definitionFa: 'صبحانه', example: 'I have breakfast at 8.', collocations: ['have breakfast'] },
  { id: 'd-practice', headword: 'practice', phonetic: '/ˈpræktɪs/', partOfSpeech: 'noun/verb', level: 'A2', definitionEn: 'Repeated exercise to improve a skill.', definitionFa: 'تمرین', example: 'Daily practice builds fluency.', collocations: ['daily practice', 'practice speaking'] },
  { id: 'd-opinion', headword: 'opinion', phonetic: '/əˈpɪnjən/', partOfSpeech: 'noun', level: 'B1', definitionEn: 'What you think about something.', definitionFa: 'نظر، عقیده', example: 'In my opinion, it works.', collocations: ['in my opinion', 'give an opinion'] },
  { id: 'd-journey', headword: 'journey', phonetic: '/ˈdʒɜːni/', partOfSpeech: 'noun', level: 'A2', definitionEn: 'Travel from one place to another.', definitionFa: 'سفر', example: 'The journey took two hours.', collocations: ['long journey'] },
];

export interface Flashcard { id: string; front: string; back: string; hint?: string; srs: SrsState }

export function seedFlashcards(): Flashcard[] {
  return seedDictionary.slice(0, 6).map((e) => ({
    id: `fc-${e.id}`,
    front: e.headword,
    back: `${e.definitionFa} — ${e.definitionEn}`,
    hint: e.example,
    srs: initialSrs(),
  }));
}

export interface CommunityGroup { id: string; name: string; level: CefrLevel; members: number; topic: string }
export interface Challenge { id: string; title: string; description: string; days: number; participants: number }

/** SEED community data — no real members, messages, or moderation exist yet. */
export const seedGroups: CommunityGroup[] = [
  { id: 'g-a1', name: 'A1 Starters', level: 'A1', members: 0, topic: 'First steps, introductions, daily words' },
  { id: 'g-speaking', name: 'Speaking Practice B1', level: 'B1', members: 0, topic: 'Weekly speaking topics' },
  { id: 'g-exam', name: 'IELTS Foundations', level: 'B1', members: 0, topic: 'Exam skills and study plans' },
];
export const seedChallenges: Challenge[] = [
  { id: 'c-7day', title: '7-Day Streak', description: 'Learn at least 10 minutes a day for 7 days.', days: 7, participants: 0 },
  { id: 'c-words', title: '50 New Words', description: 'Review flashcards until 50 words are due-free.', days: 14, participants: 0 },
];
