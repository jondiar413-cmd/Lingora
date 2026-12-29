import type { Locale } from '../../i18n';
import type { AiScenario } from './types';

/**
 * Local fallback metadata for the 6 contract scenario ids, used ONLY when
 * GET /ai/scenarios is unreachable. Screens must label it as local/offline
 * metadata — it is not presented as live server data. Ids match the backend
 * contract exactly so a chosen scenario can still be sent once back online.
 */
export interface LocalScenario extends AiScenario {
  titleFa: string;
  descriptionFa: string;
}

export const LOCAL_SCENARIOS: LocalScenario[] = [
  {
    id: 'travel', minLevel: 'A1',
    title: 'Travel', description: 'Airports, hotels, directions and getting around.',
    titleFa: 'سفر', descriptionFa: 'فرودگاه، هتل، آدرس پرسیدن و گشت‌وگذار.',
  },
  {
    id: 'job-interview', minLevel: 'B1',
    title: 'Job interview', description: 'Talk about your experience, strengths and goals.',
    titleFa: 'مصاحبهٔ کاری', descriptionFa: 'دربارهٔ تجربه، توانایی‌ها و هدف‌هایتان صحبت کنید.',
  },
  {
    id: 'restaurant', minLevel: 'A1',
    title: 'Restaurant', description: 'Ordering food, asking about the menu and paying.',
    titleFa: 'رستوران', descriptionFa: 'سفارش غذا، پرسیدن دربارهٔ منو و پرداخت.',
  },
  {
    id: 'doctor', minLevel: 'A2',
    title: 'At the doctor', description: 'Describing symptoms and understanding advice.',
    titleFa: 'نزد پزشک', descriptionFa: 'توضیح علائم و فهمیدن توصیه‌های پزشک.',
  },
  {
    id: 'shopping', minLevel: 'A1',
    title: 'Shopping', description: 'Prices, sizes, colours and returns.',
    titleFa: 'خرید', descriptionFa: 'قیمت، اندازه، رنگ و پس دادن کالا.',
  },
  {
    id: 'small-talk', minLevel: 'A2',
    title: 'Small talk', description: 'Everyday chat about weather, work and weekends.',
    titleFa: 'گفت‌وگوی روزمره', descriptionFa: 'صحبت روزمره دربارهٔ هوا، کار و آخر هفته.',
  },
];

export function scenarioTitle(scenario: AiScenario, locale: Locale): string {
  const local = LOCAL_SCENARIOS.find((s) => s.id === scenario.id);
  return locale === 'fa' && local ? local.titleFa : scenario.title;
}

export function scenarioDescription(scenario: AiScenario, locale: Locale): string {
  const local = LOCAL_SCENARIOS.find((s) => s.id === scenario.id);
  return locale === 'fa' && local ? local.descriptionFa : scenario.description;
}
