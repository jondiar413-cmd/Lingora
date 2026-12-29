import type { CefrLevel } from './cefr.js';
// System prompts are server-side only (AI Gateway in apps/api), never shipped to mobile.
export interface TutorPersona { id: string; name: string; focus: string; minLevel: CefrLevel; premium: boolean; }
export const TUTORS: TutorPersona[] = [
  { id:'english-teacher', name:'English Teacher', focus:'Structured lessons & explanation', minLevel:'A0', premium:false },
  { id:'conversation-partner', name:'Conversation Partner', focus:'Natural conversation practice', minLevel:'A1', premium:false },
  { id:'grammar-expert', name:'Grammar Expert', focus:'Grammar rules & correction', minLevel:'A1', premium:false },
  { id:'pronunciation-coach', name:'Pronunciation Coach', focus:'Sounds, stress, intonation', minLevel:'A1', premium:true },
  { id:'vocabulary-expert', name:'Vocabulary Expert', focus:'Words, collocations, word families', minLevel:'A0', premium:false },
  { id:'writing-assistant', name:'Writing Assistant', focus:'Writing feedback & rewriting', minLevel:'A2', premium:true },
  { id:'reading-coach', name:'Reading Coach', focus:'Comprehension strategies', minLevel:'A1', premium:false },
  { id:'listening-coach', name:'Listening Coach', focus:'Listening strategies', minLevel:'A1', premium:false },
  { id:'exam-coach', name:'IELTS/TOEFL Coach', focus:'Exam strategy & scoring', minLevel:'B1', premium:true },
];
export function tutorById(id: string): TutorPersona | undefined { return TUTORS.find(t => t.id === id); }
