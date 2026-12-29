export const CEFR_LEVELS = ['A0','A1','A2','B1','B2','C1','C2'] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];
export const MVP_LEVELS: CefrLevel[] = ['A1','A2','B1'];
export function cefrIndex(level: CefrLevel): number { return CEFR_LEVELS.indexOf(level); }
export function isWithinMvp(level: CefrLevel): boolean { return MVP_LEVELS.includes(level); }
