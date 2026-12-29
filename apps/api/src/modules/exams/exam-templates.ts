/**
 * Authored STARTER mock templates. These are original, IELTS-style /
 * TOEFL-style practice sets written for LINGORA — they are NOT official
 * IELTS or TOEFL material, are much shorter than the real exams, and the
 * band/scaled results are estimates only. Every surface that returns them
 * labels them `starter: true`.
 */
export interface StarterQuestion {
  skill: string;
  topic: string;
  prompt: string;
  explanation: string;
  options: Array<{ text: string; isCorrect: boolean }>;
}
export interface StarterSection {
  title: string;
  skill: string;
  durationMinutes: number;
  instructions: string;
  questions: StarterQuestion[];
}
export interface StarterTemplate {
  slug: string;
  title: string;
  type: 'ielts' | 'toefl';
  durationMinutes: number;
  instructions: string;
  sections: StarterSection[];
}

const q = (
  skill: string, topic: string, prompt: string, explanation: string,
  correct: string, wrong: [string, string, string],
): StarterQuestion => ({
  skill, topic, prompt, explanation,
  options: [
    { text: correct, isCorrect: true },
    ...wrong.map((text) => ({ text, isCorrect: false })),
  ],
});

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    slug: 'ielts-starter-mock-1',
    title: 'IELTS-style Starter Mock 1 (not official IELTS)',
    type: 'ielts',
    durationMinutes: 30,
    instructions: 'Starter practice in an IELTS style. Read each passage or transcript, then choose the best answer. Your band score is an estimate.',
    sections: [
      {
        title: 'Reading', skill: 'reading', durationMinutes: 12,
        instructions: 'Read the passage and answer the questions.',
        questions: [
          q('reading', 'environment',
            'Passage: "City trees do more than decorate streets. A single mature tree can absorb roughly 20 kilograms of carbon dioxide a year, and shaded streets can be several degrees cooler in summer. Yet many cities plant trees and then neglect them; without watering in the first two years, most young trees die."\nAccording to the passage, why do many young city trees die?',
            'The passage says most young trees die without watering in the first two years.',
            'They are not watered enough when young',
            ['They absorb too much carbon dioxide', 'Summers are too cool for them', 'They are planted too close to streets']),
          q('reading', 'environment',
            'Passage (same as before): shaded streets can be several degrees cooler in summer.\nThe word "shaded" is closest in meaning to:',
            '"Shaded" means protected from direct sunlight.',
            'protected from sunlight',
            ['painted a dark colour', 'very crowded', 'recently repaired']),
          q('reading', 'education',
            'Passage: "When the library extended its opening hours to midnight during exam weeks, student visits rose by 40 percent. Librarians, however, reported that most students came to work in groups rather than to borrow books."\nWhat happened after the library stayed open later?',
            'Visits rose by 40 percent, mostly for group work.',
            'More students visited, mainly to study together',
            ['Fewer students borrowed books than before', 'The library closed earlier on weekends', 'Students stopped working in groups']),
          q('reading', 'education',
            'Passage (same as before): What can be inferred about the librarians\' report?',
            'They observed behaviour: group work, not borrowing, drove the increase.',
            'Group study spaces were in high demand',
            ['Students disliked the new hours', 'Books were too expensive to borrow', 'Exam weeks were cancelled']),
        ],
      },
      {
        title: 'Listening', skill: 'listening', durationMinutes: 10,
        instructions: 'Read the transcript as if listening, then answer.',
        questions: [
          q('listening', 'travel',
            'Transcript: "Good morning, passengers. The train to the airport is delayed by fifteen minutes because of signal problems. A replacement bus will leave from platform two in five minutes, and it should reach the airport at about the same time as the train."\nWhy is the train delayed?',
            'The announcement blames signal problems.',
            'Signal problems',
            ['Bad weather', 'A staff strike', 'Track repairs at the airport']),
          q('listening', 'travel',
            'Transcript (same as before): Where should passengers who are in a hurry go?',
            'The replacement bus leaves from platform two.',
            'Platform two',
            ['The ticket office', 'Platform fifteen', 'The airport bus station']),
          q('listening', 'work',
            'Transcript: "Hi, Sara, it\'s Tom. I\'ve moved our meeting from Tuesday to Thursday because the client needs more time to review the report. Same time, two o\'clock, but we\'ll meet online instead of in my office."\nWhat has changed about the meeting?',
            'Day and place changed; the time stayed at two o\'clock.',
            'The day and the place',
            ['Only the time', 'The client attending', 'Nothing has changed']),
          q('listening', 'work',
            'Transcript (same as before): Why was the meeting moved?',
            'The client needs more time to review the report.',
            'The client needs more time',
            ['Tom is travelling on Tuesday', 'The office is closed on Thursday', 'Sara asked for a later time']),
        ],
      },
      {
        title: 'Language Use', skill: 'grammar', durationMinutes: 8,
        instructions: 'Choose the sentence that is grammatically correct.',
        questions: [
          q('grammar', 'conditionals',
            'Choose the correct sentence:',
            'Second conditional: If + past simple, would + verb.',
            'If I had more time, I would travel more.',
            ['If I will have more time, I would travel more.', 'If I had more time, I will travel more yesterday.', 'If I have more time, I would have travelled tomorrow.']),
          q('vocabulary', 'work',
            'The manager asked the team to _____ the deadline because the client needed the report sooner.',
            '"Bring forward" means move to an earlier time.',
            'bring forward',
            ['put up with', 'look down on', 'run out of']),
          q('grammar', 'passive',
            'Choose the correct sentence:',
            'Past passive: was + past participle.',
            'The bridge was built in 1998.',
            ['The bridge was build in 1998.', 'The bridge is build in 1998 yesterday.', 'The bridge built was in 1998.']),
          q('vocabulary', 'health',
            'Regular exercise can _____ the risk of heart disease.',
            '"Reduce" collocates with risk.',
            'reduce',
            ['decline down', 'lessen up', 'fall over']),
        ],
      },
    ],
  },
  {
    slug: 'toefl-starter-mock-1',
    title: 'TOEFL-style Starter Mock 1 (not official TOEFL)',
    type: 'toefl',
    durationMinutes: 30,
    instructions: 'Starter practice in a TOEFL style. Your scaled score (0-120) is an estimate based on this short set.',
    sections: [
      {
        title: 'Reading', skill: 'reading', durationMinutes: 12,
        instructions: 'Read the passage and answer the questions.',
        questions: [
          q('reading', 'science',
            'Passage: "Honeybees communicate the location of flowers through a movement called the waggle dance. The angle of the dance relative to the sun indicates direction, while its duration signals distance. Other bees watch the dance and then fly to the food source with surprising accuracy."\nWhat does the duration of the waggle dance communicate?',
            'Duration signals distance to the food.',
            'The distance to the food',
            ['The colour of the flowers', 'The time of day', 'The number of bees needed']),
          q('reading', 'science',
            'Passage (same as before): The word "accuracy" is closest in meaning to:',
            'Accuracy means correctness/precision.',
            'precision',
            ['speed', 'strength', 'distance']),
          q('reading', 'history',
            'Passage: "Before printed timetables, railway companies set their clocks by local solar time, so noon in one town could differ by several minutes from noon in the next. Standard time zones were introduced largely because railways needed a single, predictable schedule."\nWhy were standard time zones introduced?',
            'Railways needed one predictable schedule.',
            'Railways needed a unified schedule',
            ['Towns wanted later sunsets', 'Printed timetables were banned', 'Clocks became cheaper']),
          q('reading', 'history',
            'Passage (same as before): According to the passage, local solar time caused:',
            'Noon differed between towns, confusing schedules.',
            'different times in neighbouring towns',
            ['trains to travel faster', 'earlier sunrises', 'cheaper tickets']),
        ],
      },
      {
        title: 'Listening', skill: 'listening', durationMinutes: 10,
        instructions: 'Read the transcript as if listening, then answer.',
        questions: [
          q('listening', 'campus',
            'Transcript: Professor: "Your essays are due next Monday, but if you submit a draft by Friday, I will give you feedback over the weekend. The draft does not affect your grade; it is purely to help you improve."\nWhat is the advantage of submitting a draft by Friday?',
            'The professor will give weekend feedback.',
            'Receiving feedback before the deadline',
            ['A higher grade automatically', 'An extension until Wednesday', 'Skipping the final essay']),
          q('listening', 'campus',
            'Transcript (same as before): When are the essays finally due?',
            'Essays are due next Monday.',
            'Next Monday',
            ['This Friday', 'Over the weekend', 'Next Wednesday']),
          q('listening', 'science',
            'Transcript: "In today\'s lab we will measure how quickly ice melts in salt water compared with fresh water. Most students predict salt water melts ice faster, but keep an open mind: the temperature of the water matters as much as the salt."\nWhat will students compare in the lab?',
            'Melting speed in salt water vs fresh water.',
            'Ice melting in salt water and fresh water',
            ['Two kinds of salt', 'Ice and steam', 'Water temperatures in winter']),
          q('listening', 'science',
            'Transcript (same as before): What does the instructor warn students about?',
            'Water temperature matters as much as salt.',
            'Temperature also affects the result',
            ['Salt is dangerous in the lab', 'Ice melts too quickly to measure', 'Predictions are graded']),
        ],
      },
      {
        title: 'Structure and Vocabulary', skill: 'grammar', durationMinutes: 8,
        instructions: 'Choose the best completion.',
        questions: [
          q('grammar', 'comparatives',
            'The new library is _____ the old one.',
            'Comparative + than: larger than.',
            'larger than',
            ['more larger then', 'largest than', 'as larger as']),
          q('vocabulary', 'academic',
            'The results were _____ with earlier studies, which increased confidence in the theory.',
            '"Consistent with" is the academic collocation.',
            'consistent',
            ['resistant', 'insistent', 'persistent at']),
          q('grammar', 'relative-clauses',
            'The scientist _____ discovered the vaccine received an award.',
            'Subject relative pronoun: who.',
            'who',
            ['which she', 'whom it', 'whose the']),
          q('vocabulary', 'academic',
            'To _____ means to make something smaller in amount or size.',
            'Reduce = make smaller.',
            'reduce',
            ['expand', 'maintain', 'observe']),
        ],
      },
    ],
  },
];

export function starterTemplateBySlug(slug: string): StarterTemplate | undefined {
  return STARTER_TEMPLATES.find((t) => t.slug === slug);
}
