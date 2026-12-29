import type { CefrLevel } from '@lingora/shared';

/**
 * Starter listening exercises bundled with the app, clearly labeled in the
 * UI: audio is generated on-device by TTS from these scripts (not recorded
 * speakers), and CMS content replaces them later.
 */
export interface ListeningSegment {
  speaker: string;
  en: string;
  fa: string;
}

export interface ListeningQuestion {
  id: string;
  prompt: string;
  promptFa: string;
  options: { id: string; text: string; textFa: string }[];
  correctOptionId: string;
  explanation: string;
  explanationFa: string;
}

export interface ListeningExercise {
  id: string;
  level: CefrLevel;
  title: string;
  titleFa: string;
  segments: ListeningSegment[];
  questions: ListeningQuestion[];
}

export const LISTENING_EXERCISES: ListeningExercise[] = [
  {
    id: 'listen-cafe',
    level: 'A1',
    title: 'At the café',
    titleFa: 'در کافه',
    segments: [
      { speaker: 'Waiter', en: 'Hello! What would you like to drink?', fa: 'سلام! چه نوشیدنی‌ای میل دارید؟' },
      { speaker: 'Sara', en: 'A cup of tea with a little sugar, please.', fa: 'لطفاً یک فنجان چای با کمی شکر.' },
      { speaker: 'Waiter', en: 'Would you like anything to eat?', fa: 'چیزی برای خوردن هم میل دارید؟' },
      { speaker: 'Sara', en: 'Yes, a small cake. How much is it?', fa: 'بله، یک کیک کوچک. قیمتش چقدر است؟' },
      { speaker: 'Waiter', en: 'The tea and cake are five dollars together.', fa: 'چای و کیک با هم پنج دلار می‌شود.' },
    ],
    questions: [
      {
        id: 'cafe-q1',
        prompt: 'What does Sara order to drink?',
        promptFa: 'سارا چه نوشیدنی‌ای سفارش می‌دهد؟',
        options: [
          { id: 'a', text: 'Coffee', textFa: 'قهوه' },
          { id: 'b', text: 'Tea with a little sugar', textFa: 'چای با کمی شکر' },
          { id: 'c', text: 'Water', textFa: 'آب' },
        ],
        correctOptionId: 'b',
        explanation: 'Sara says: “A cup of tea with a little sugar, please.”',
        explanationFa: 'سارا می‌گوید: «لطفاً یک فنجان چای با کمی شکر.»',
      },
      {
        id: 'cafe-q2',
        prompt: 'How much are the tea and cake together?',
        promptFa: 'چای و کیک با هم چقدر می‌شود؟',
        options: [
          { id: 'a', text: 'Three dollars', textFa: 'سه دلار' },
          { id: 'b', text: 'Ten dollars', textFa: 'ده دلار' },
          { id: 'c', text: 'Five dollars', textFa: 'پنج دلار' },
        ],
        correctOptionId: 'c',
        explanation: 'The waiter says they are five dollars together.',
        explanationFa: 'پیشخدمت می‌گوید با هم پنج دلار می‌شود.',
      },
    ],
  },
  {
    id: 'listen-station',
    level: 'A2',
    title: 'At the train station',
    titleFa: 'در ایستگاه قطار',
    segments: [
      { speaker: 'Ali', en: 'Excuse me, when does the next train to the city leave?', fa: 'ببخشید، قطار بعدی به شهر چه ساعتی حرکت می‌کند؟' },
      { speaker: 'Clerk', en: 'It leaves at half past nine from platform three.', fa: 'ساعت نه و نیم از سکوی سه حرکت می‌کند.' },
      { speaker: 'Ali', en: 'And how long does the journey take?', fa: 'و سفر چقدر طول می‌کشد؟' },
      { speaker: 'Clerk', en: 'About two hours, if there is no delay.', fa: 'حدود دو ساعت، اگر تأخیری نباشد.' },
      { speaker: 'Ali', en: 'Great, one ticket please. Can I pay by card?', fa: 'عالی، لطفاً یک بلیت. می‌توانم با کارت پرداخت کنم؟' },
    ],
    questions: [
      {
        id: 'station-q1',
        prompt: 'When does the train leave?',
        promptFa: 'قطار چه ساعتی حرکت می‌کند؟',
        options: [
          { id: 'a', text: 'At nine o’clock', textFa: 'ساعت نه' },
          { id: 'b', text: 'At half past nine', textFa: 'ساعت نه و نیم' },
          { id: 'c', text: 'At half past ten', textFa: 'ساعت ده و نیم' },
        ],
        correctOptionId: 'b',
        explanation: 'The clerk says: “It leaves at half past nine from platform three.”',
        explanationFa: 'کارمند می‌گوید: «ساعت نه و نیم از سکوی سه حرکت می‌کند.»',
      },
      {
        id: 'station-q2',
        prompt: 'How long is the journey?',
        promptFa: 'سفر چقدر طول می‌کشد؟',
        options: [
          { id: 'a', text: 'About one hour', textFa: 'حدود یک ساعت' },
          { id: 'b', text: 'About two hours', textFa: 'حدود دو ساعت' },
          { id: 'c', text: 'About three hours', textFa: 'حدود سه ساعت' },
        ],
        correctOptionId: 'b',
        explanation: 'The clerk says: “About two hours, if there is no delay.”',
        explanationFa: 'کارمند می‌گوید: «حدود دو ساعت، اگر تأخیری نباشد.»',
      },
    ],
  },
  {
    id: 'listen-interview',
    level: 'B1',
    title: 'A short job interview',
    titleFa: 'یک مصاحبهٔ کاری کوتاه',
    segments: [
      { speaker: 'Manager', en: 'Tell me about your experience, please.', fa: 'لطفاً دربارهٔ تجربه‌تان بگویید.' },
      { speaker: 'Mina', en: 'I have worked in customer service for three years.', fa: 'سه سال در بخش خدمات مشتریان کار کرده‌ام.' },
      { speaker: 'Manager', en: 'What is your greatest strength?', fa: 'بزرگ‌ترین نقطهٔ قوت شما چیست؟' },
      { speaker: 'Mina', en: 'I stay calm under pressure and I enjoy solving problems.', fa: 'زیر فشار آرام می‌مانم و از حل مسئله لذت می‌برم.' },
      { speaker: 'Manager', en: 'Why do you want this job?', fa: 'چرا این شغل را می‌خواهید؟' },
      { speaker: 'Mina', en: 'Because your team values learning, and I want to grow.', fa: 'چون تیم شما برای یادگیری ارزش قائل است و من می‌خواهم رشد کنم.' },
    ],
    questions: [
      {
        id: 'interview-q1',
        prompt: 'How long has Mina worked in customer service?',
        promptFa: 'مینا چند سال در خدمات مشتریان کار کرده است؟',
        options: [
          { id: 'a', text: 'One year', textFa: 'یک سال' },
          { id: 'b', text: 'Three years', textFa: 'سه سال' },
          { id: 'c', text: 'Five years', textFa: 'پنج سال' },
        ],
        correctOptionId: 'b',
        explanation: 'Mina says she has worked in customer service for three years.',
        explanationFa: 'مینا می‌گوید سه سال در خدمات مشتریان کار کرده است.',
      },
      {
        id: 'interview-q2',
        prompt: 'Why does Mina want the job?',
        promptFa: 'مینا چرا این شغل را می‌خواهد؟',
        options: [
          { id: 'a', text: 'The salary is high', textFa: 'حقوقش بالاست' },
          { id: 'b', text: 'The office is near her home', textFa: 'دفتر نزدیک خانه‌اش است' },
          { id: 'c', text: 'The team values learning and she wants to grow', textFa: 'تیم برای یادگیری ارزش قائل است و او می‌خواهد رشد کند' },
        ],
        correctOptionId: 'c',
        explanation: 'Mina says the team values learning and she wants to grow.',
        explanationFa: 'مینا می‌گوید تیم برای یادگیری ارزش قائل است و او می‌خواهد رشد کند.',
      },
    ],
  },
];
