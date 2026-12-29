import type { CefrLevel } from '@lingora/shared';

/** Starter writing prompts bundled with the app (labeled in the UI). */
export interface WritingPrompt {
  id: string;
  level: CefrLevel;
  prompt: string;
  promptFa: string;
}

export const WRITING_PROMPTS: WritingPrompt[] = [
  {
    id: 'wr-a1-1', level: 'A1',
    prompt: 'Introduce yourself: your name, where you are from, and what you do.',
    promptFa: 'خودتان را معرفی کنید: نام، اهل کجا هستید و چه کار می‌کنید.',
  },
  {
    id: 'wr-a1-2', level: 'A1',
    prompt: 'Describe your daily routine from morning to night.',
    promptFa: 'برنامهٔ روزانه‌تان را از صبح تا شب توضیح دهید.',
  },
  {
    id: 'wr-a2-1', level: 'A2',
    prompt: 'Write about a trip you took. Where did you go and what did you do?',
    promptFa: 'دربارهٔ سفری که رفته‌اید بنویسید. کجا رفتید و چه کار کردید؟',
  },
  {
    id: 'wr-a2-2', level: 'A2',
    prompt: 'Describe your best friend and say why you like them.',
    promptFa: 'بهترین دوستتان را توصیف کنید و بگویید چرا دوستش دارید.',
  },
  {
    id: 'wr-b1-1', level: 'B1',
    prompt: 'Do you think daily practice is more important than talent? Give your opinion with reasons.',
    promptFa: 'آیا تمرین روزانه مهم‌تر از استعداد است؟ نظرتان را با دلیل بنویسید.',
  },
  {
    id: 'wr-b1-2', level: 'B1',
    prompt: 'Write a short email to a teacher asking to move a class to another day.',
    promptFa: 'ایمیل کوتاهی به معلم بنویسید و درخواست کنید کلاس به روز دیگری منتقل شود.',
  },
];
