import { z } from 'zod';
import { CEFR_LEVELS, type CefrLevel } from '@lingora/shared';

/** Zod schema for a CEFR level, derived from the shared constant. */
export const cefrLevelSchema = z.enum([...CEFR_LEVELS] as [CefrLevel, ...CefrLevel[]]);
