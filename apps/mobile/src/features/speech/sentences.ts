import type { CefrLevel } from '@lingora/shared';

/**
 * Starter speaking sentences bundled with the app (labeled as starter
 * content in the UI). CMS content replaces these later; nothing here is
 * presented as a full curriculum.
 */
export interface SpeakingSentence {
  id: string;
  level: CefrLevel;
  text: string;
  fa: string;
}

export const SPEAKING_SENTENCES: SpeakingSentence[] = [
  { id: 'sp-a1-1', level: 'A1', text: 'Hello, my name is Sara. Nice to meet you.', fa: 'سلام، اسم من سارا است. از آشنایی با شما خوشحالم.' },
  { id: 'sp-a1-2', level: 'A1', text: 'I get up early and have breakfast at eight.', fa: 'من زود بیدار می‌شوم و ساعت هشت صبحانه می‌خورم.' },
  { id: 'sp-a1-3', level: 'A1', text: 'Where is the train station, please?', fa: 'ببخشید، ایستگاه قطار کجاست؟' },
  { id: 'sp-a2-1', level: 'A2', text: 'We watched a film last night and enjoyed it very much.', fa: 'دیشب یک فیلم دیدیم و خیلی از آن لذت بردیم.' },
  { id: 'sp-a2-2', level: 'A2', text: 'I would like a cup of tea with a little sugar, please.', fa: 'لطفاً یک فنجان چای با کمی شکر می‌خواهم.' },
  { id: 'sp-a2-3', level: 'A2', text: 'The journey took two hours because the traffic was heavy.', fa: 'سفر دو ساعت طول کشید چون ترافیک سنگین بود.' },
  { id: 'sp-b1-1', level: 'B1', text: 'In my opinion, daily practice matters more than talent.', fa: 'به نظر من تمرین روزانه مهم‌تر از استعداد است.' },
  { id: 'sp-b1-2', level: 'B1', text: 'Although it was raining, we decided to walk to the museum.', fa: 'با اینکه باران می‌بارید، تصمیم گرفتیم پیاده به موزه برویم.' },
  { id: 'sp-b1-3', level: 'B1', text: 'I have been learning English for two years, and I feel more confident now.', fa: 'دو سال است که انگلیسی یاد می‌گیرم و حالا اعتمادبه‌نفس بیشتری دارم.' },
];
