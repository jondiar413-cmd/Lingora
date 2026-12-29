export type PlanId = 'free' | 'premium';
export interface Plan { id: PlanId; name: string; limits: Record<string, number>; features: string[]; }
export const PLANS: Plan[] = [
  { id:'free', name:'Free', limits:{ aiMessagesPerDay:20, aiVoiceMinutesPerDay:5, downloads:5, flashcards:200 }, features:['core-courses','dictionary-basic','daily-goals'] },
  { id:'premium', name:'Premium', limits:{ aiMessagesPerDay:1000, aiVoiceMinutesPerDay:120, downloads:10000, flashcards:100000 }, features:['core-courses','dictionary-basic','dictionary-advanced','daily-goals','exam-simulations','offline-downloads','ai-voice','pronunciation-analysis'] },
];
export function planById(id: PlanId): Plan { return PLANS.find(p => p.id === id) ?? PLANS[0]; }
export function hasEntitlement(planId: PlanId, feature: string): boolean { return planById(planId).features.includes(feature); }
export function withinQuota(planId: PlanId, limitKey: string, used: number): boolean {
  const limit = planById(planId).limits[limitKey]; return limit === undefined ? false : used < limit;
}
