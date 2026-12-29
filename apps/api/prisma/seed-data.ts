/**
 * LINGORA starter seed content — versioned, authored in-repo.
 *
 * IMPORTANT: this is a STARTER set to make the app usable end-to-end
 * (starter-v2: one course per CEFR level A0–C2, two chapters and six
 * lessons per course covering grammar/vocabulary/reading/listening/
 * writing/speaking, exercises and dictionary entries). It is NOT a full
 * curriculum. Real curriculum import
 * should replace/extend this via the CMS or a versioned import pipeline;
 * bump STARTER_SEED_VERSION when the starter content changes.
 *
 * seed.ts upserts everything by natural key (course slug, chapter
 * course+sortOrder, lesson chapter+slug, vocabulary headword+partOfSpeech),
 * so re-running is idempotent.
 */
export const STARTER_SEED_VERSION = 'starter-v2';

export type SeedLevel = 'A0' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type SeedLessonType =
  | 'grammar' | 'vocabulary' | 'reading' | 'listening' | 'writing' | 'speaking';
export type SeedSkill =
  | 'grammar' | 'vocabulary' | 'reading' | 'listening' | 'writing' | 'speaking';

export interface SeedQuestion {
  prompt: string;
  explanation: string;
  options: { text: string; isCorrect: boolean }[];
}

export interface SeedLesson {
  slug: string;
  title: string;
  type: SeedLessonType;
  skill: SeedSkill;
  xpReward: number;
  blocks: { kind: string; text: string; fa?: string }[];
  exercise: {
    type: 'multiple_choice' | 'fill_blank' | 'speaking_prompt' | 'writing_prompt';
    prompt: string;
    questions: SeedQuestion[];
  };
}

export interface SeedChapter {
  title: string;
  lessons: SeedLesson[];
}

export interface SeedCourse {
  slug: string;
  title: string;
  description: string;
  level: SeedLevel;
  chapters: SeedChapter[];
}

export interface SeedVocabulary {
  headword: string;
  partOfSpeech: string;
  ipa: string;
  level: SeedLevel;
  definition: string;
  faTranslation: string;
  exampleEn: string;
  exampleFa: string;
  synonyms: string[];
  collocations: string[];
}

function mc(prompt: string, correct: string, wrong: string[], explanation: string): SeedQuestion {
  return {
    prompt,
    explanation,
    options: [
      { text: correct, isCorrect: true },
      ...wrong.map((text) => ({ text, isCorrect: false })),
    ],
  };
}

export const STARTER_COURSES: SeedCourse[] = [
  {
    slug: 'starter-a0-first-steps',
    title: 'A0 First Steps (Starter)',
    description: 'Starter unit for absolute beginners: alphabet and sounds, numbers and colours, first words and greetings.',
    level: 'A0',
    chapters: [
      {
        title: 'Sounds and First Words',
        lessons: [
          {
            slug: 'a0-grammar-this-is',
            title: 'Grammar: This is / I am',
            type: 'grammar', skill: 'grammar', xpReward: 10,
            blocks: [
              { kind: 'text', text: 'Say who you are: "I am Sara." Point at things: "This is a book. That is a door." Use "a" before one thing: a cat, a pen, an apple.', fa: 'برای معرفی خود بگویید I am و برای اشاره به اشیا This is / That is.' },
              { kind: 'example', text: 'I am Ali. This is my bag. That is a school.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct sentence.',
              questions: [
                mc('___ is a pen. (near you)', 'This', ['These', 'They', 'Am'], '"This is" points at one near thing.'),
                mc('I ___ a student.', 'am', ['is', 'are', 'be'], 'I am — always "am" with I.'),
              ],
            },
          },
          {
            slug: 'a0-vocabulary-numbers-colours',
            title: 'Vocabulary: Numbers and Colours',
            type: 'vocabulary', skill: 'vocabulary', xpReward: 10,
            blocks: [
              { kind: 'text', text: 'Numbers: one, two, three, four, five, six, seven, eight, nine, ten. Colours: red, blue, green, yellow, black, white.', fa: 'اعداد یک تا ده و رنگ‌های اصلی را تمرین کنید.' },
              { kind: 'example', text: 'I have two red pens and one blue book.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct word.',
              questions: [
                mc('3 + 4 = ___', 'seven', ['six', 'eight', 'ten'], 'Three plus four is seven.'),
                mc('The sky is usually ___.', 'blue', ['green', 'red', 'black'], 'The sky is blue.'),
              ],
            },
          },
          {
            slug: 'a0-reading-hello',
            title: 'Reading: Hello!',
            type: 'reading', skill: 'reading', xpReward: 10,
            blocks: [
              { kind: 'text', text: 'Hello! My name is Mina. I am from Iran. I am a student. This is my cat. Her name is Pishi. She is white.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Read the text and answer.',
              questions: [
                mc('Where is Mina from?', 'Iran', ['Turkey', 'Iraq', 'India'], '"I am from Iran."'),
                mc('What colour is the cat?', 'White', ['Black', 'Red', 'Blue'], '"She is white."'),
              ],
            },
          },
        ],
      },
      {
        title: 'Greetings and You',
        lessons: [
          {
            slug: 'a0-listening-greetings',
            title: 'Listening: Greetings',
            type: 'listening', skill: 'listening', xpReward: 10,
            blocks: [
              { kind: 'dialogue', text: 'Teacher: Good morning, class! Students: Good morning, teacher! Teacher: How are you today? Students: We are fine, thank you.' },
              { kind: 'text', text: 'Listen (or read the transcript) and answer. Audio is added via the CMS media library.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Answer about the dialogue.',
              questions: [
                mc('When is it?', 'Morning', ['Night', 'Evening', 'Noon'], '"Good morning" = start of the day.'),
                mc('How are the students?', 'Fine', ['Sad', 'Tired', 'Hungry'], '"We are fine, thank you."'),
              ],
            },
          },
          {
            slug: 'a0-writing-my-name',
            title: 'Writing: My Name and Country',
            type: 'writing', skill: 'writing', xpReward: 15,
            blocks: [
              { kind: 'text', text: 'Write three sentences: your name, your country, and one thing you like. Start sentences with a capital letter and end with a full stop.', fa: 'سه جمله بنویسید: نام، کشور و یک چیز که دوست دارید.' },
              { kind: 'example', text: 'My name is Reza. I am from Iran. I like tea.' },
            ],
            exercise: {
              type: 'writing_prompt', prompt: 'Write your three sentences, then check these forms.',
              questions: [
                mc('Which sentence is correct?', 'My name is Reza.', ['my name is Reza', 'My name Reza is.', 'Name my is Reza.'], 'Capital letter + "My name is …".'),
                mc('Which ends a sentence?', 'A full stop (.)', ['A comma (,)', 'A question mark for a statement', 'Nothing'], 'Statements end with a full stop.'),
              ],
            },
          },
          {
            slug: 'a0-speaking-hello-goodbye',
            title: 'Speaking: Hello and Goodbye',
            type: 'speaking', skill: 'speaking', xpReward: 15,
            blocks: [
              { kind: 'dialogue', text: 'A: Hello! B: Hi! A: What is your name? B: My name is Sara. A: Goodbye, Sara! B: Bye! See you tomorrow.' },
              { kind: 'text', text: 'Practise aloud: say hello, say your name, say goodbye.' },
            ],
            exercise: {
              type: 'speaking_prompt', prompt: 'Say the dialogue aloud, then answer.',
              questions: [
                mc('How do you ask a name?', 'What is your name?', ['Where name?', 'Name you what?', 'How name is?'], 'What is your name?'),
                mc('Which means the same as "Goodbye"?', 'Bye!', ['Hello!', 'Thank you!', 'Please!'], 'Bye is short for goodbye.'),
              ],
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'starter-a1-foundations',
    title: 'A1 Foundations (Starter)',
    description: 'Starter unit: everyday basics — be/have, family words, short texts, simple dialogues.',
    level: 'A1',
    chapters: [
      {
        title: 'Me and My World',
        lessons: [
          {
            slug: 'a1-grammar-be-have',
            title: 'Grammar: be and have',
            type: 'grammar', skill: 'grammar', xpReward: 20,
            blocks: [
              { kind: 'text', text: 'Use "am/is/are" for identity and feelings: I am a student. She is happy. They are friends.', fa: 'برای هویت و احساس از am/is/are استفاده کنید.' },
              { kind: 'text', text: 'Use "have/has" for possession: I have a book. He has a car.' },
              { kind: 'example', text: 'I am Sara. I have two brothers. My brother is a teacher.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct form.',
              questions: [
                mc('She ___ a doctor.', 'is', ['am', 'are', 'have'], 'She/he/it take "is".'),
                mc('They ___ a big house.', 'have', ['has', 'is', 'am'], 'They/we/you/I take "have".'),
              ],
            },
          },
          {
            slug: 'a1-vocabulary-family-home',
            title: 'Vocabulary: Family and Home',
            type: 'vocabulary', skill: 'vocabulary', xpReward: 15,
            blocks: [
              { kind: 'text', text: 'mother, father, sister, brother, house, room, kitchen, door.', fa: 'مادر، پدر، خواهر، برادر، خانه، اتاق، آشپزخانه، در.' },
              { kind: 'example', text: 'My mother is in the kitchen. The door of my room is open.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct word.',
              questions: [
                mc('Your father\'s wife is your ___.', 'mother', ['sister', 'brother', 'friend'], 'Father + mother are parents.'),
                mc('We cook food in the ___.', 'kitchen', ['bedroom', 'door', 'garden'], 'Cooking happens in the kitchen.'),
              ],
            },
          },
          {
            slug: 'a1-reading-my-day',
            title: 'Reading: My Day',
            type: 'reading', skill: 'reading', xpReward: 20,
            blocks: [
              { kind: 'text', text: 'Ali wakes up at seven. He eats bread and cheese. He goes to school by bus. In the evening, he reads a book and sleeps at ten.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Read the text and answer.',
              questions: [
                mc('What time does Ali wake up?', 'At seven', ['At ten', 'At noon', 'At six'], 'The first sentence says seven.'),
                mc('How does Ali go to school?', 'By bus', ['By car', 'On foot', 'By train'], '"He goes to school by bus."'),
              ],
            },
          },
        ],
      },
      {
        title: 'Everyday Communication',
        lessons: [
          {
            slug: 'a1-listening-at-the-shop',
            title: 'Listening: At the Shop',
            type: 'listening', skill: 'listening', xpReward: 20,
            blocks: [
              { kind: 'dialogue', text: 'Shopkeeper: Hello! Can I help you? Customer: Yes, please. I want two apples and a bottle of water. Shopkeeper: Here you are. That is three dollars. Customer: Thank you!' },
              { kind: 'text', text: 'Listen (or read the transcript) and answer. Audio is added via the CMS media library.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Answer about the dialogue.',
              questions: [
                mc('What does the customer buy?', 'Two apples and water', ['Bread and milk', 'One apple', 'Tea and sugar'], 'Two apples and a bottle of water.'),
                mc('How much is it?', 'Three dollars', ['Two dollars', 'Five dollars', 'One dollar'], '"That is three dollars."'),
              ],
            },
          },
          {
            slug: 'a1-writing-about-me',
            title: 'Writing: About Me',
            type: 'writing', skill: 'writing', xpReward: 25,
            blocks: [
              { kind: 'text', text: 'Write 4–5 sentences about yourself: name, city, job/study, family, one hobby.', fa: 'چهار تا پنج جمله درباره خودتان بنویسید.' },
              { kind: 'example', text: 'My name is Sara. I live in Tehran. I am a student. I have one sister. I like music.' },
            ],
            exercise: {
              type: 'writing_prompt', prompt: 'Write about yourself (4–5 sentences).',
              questions: [
                mc('Which sentence is correct?', 'I live in Tehran.', ['I lives in Tehran.', 'I living Tehran.', 'Me live Tehran.'], 'I + base verb: I live.'),
                mc('Which is a good opening?', 'My name is Sara.', ['Sara name my is.', 'Is Sara my name.', 'Name Sara.'], 'Standard introduction order.'),
              ],
            },
          },
          {
            slug: 'a1-speaking-introductions',
            title: 'Speaking: Introductions',
            type: 'speaking', skill: 'speaking', xpReward: 25,
            blocks: [
              { kind: 'dialogue', text: 'A: Hi! I\'m Tom. What\'s your name? B: I\'m Lina. Nice to meet you. A: Nice to meet you too. Where are you from? B: I\'m from Iran.' },
              { kind: 'text', text: 'Practise aloud: introduce yourself in three sentences.' },
            ],
            exercise: {
              type: 'speaking_prompt', prompt: 'Say the introduction aloud, then answer.',
              questions: [
                mc('How do you answer "Where are you from?"', 'I\'m from Iran.', ['I\'m fine.', 'Yes, please.', 'At seven.'], 'Answer with your country/city.'),
                mc('Which is polite after meeting someone?', 'Nice to meet you.', ['Give me water.', 'Go away.', 'How much?'], 'A standard greeting.'),
              ],
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'starter-a2-everyday-life',
    title: 'A2 Everyday Life (Starter)',
    description: 'Starter unit: past simple, travel and health words, stories, plans and opinions.',
    level: 'A2',
    chapters: [
      {
        title: 'Past and Plans',
        lessons: [
          {
            slug: 'a2-grammar-past-simple',
            title: 'Grammar: Past Simple',
            type: 'grammar', skill: 'grammar', xpReward: 25,
            blocks: [
              { kind: 'text', text: 'Regular verbs add -ed: visit → visited. Irregular verbs change: go → went, see → saw, buy → bought.', fa: 'فعل‌های باقاعده ed می‌گیرند؛ بی‌قاعده‌ها تغییر می‌کنند.' },
              { kind: 'example', text: 'Yesterday we visited a museum and saw old photos. I bought a postcard.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the past form.',
              questions: [
                mc('Last week she ___ to Isfahan.', 'went', ['go', 'goes', 'going'], 'Go → went in the past.'),
                mc('They ___ a film last night.', 'watched', ['watch', 'watches', 'watching'], 'Regular verb + -ed.'),
              ],
            },
          },
          {
            slug: 'a2-vocabulary-travel-health',
            title: 'Vocabulary: Travel and Health',
            type: 'vocabulary', skill: 'vocabulary', xpReward: 20,
            blocks: [
              { kind: 'text', text: 'ticket, journey, hotel, map, headache, medicine, tired, healthy.', fa: 'بلیت، سفر، هتل، نقشه، سردرد، دارو، خسته، سالم.' },
              { kind: 'example', text: 'I bought a ticket for the journey. I have a headache, so I need medicine.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct word.',
              questions: [
                mc('You need a ___ to travel by train.', 'ticket', ['map', 'hotel', 'medicine'], 'A ticket allows travel.'),
                mc('My head hurts. I have a ___.', 'headache', ['journey', 'ticket', 'hotel'], 'Pain in the head = headache.'),
              ],
            },
          },
          {
            slug: 'a2-reading-a-short-trip',
            title: 'Reading: A Short Trip',
            type: 'reading', skill: 'reading', xpReward: 25,
            blocks: [
              { kind: 'text', text: 'Last Friday, Mina travelled to Shiraz with her friend. They stayed in a small hotel near the garden. On Saturday they visited old houses and drank tea. Mina took many photos because the city was beautiful in spring.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Read and answer.',
              questions: [
                mc('When did Mina travel?', 'Last Friday', ['Last Monday', 'Next Friday', 'On Saturday'], 'First sentence: last Friday.'),
                mc('Why did Mina take photos?', 'The city was beautiful', ['It rained', 'She lost her map', 'The hotel was small'], '"because the city was beautiful".'),
              ],
            },
          },
        ],
      },
      {
        title: 'Talking and Writing',
        lessons: [
          {
            slug: 'a2-listening-making-plans',
            title: 'Listening: Making Plans',
            type: 'listening', skill: 'listening', xpReward: 25,
            blocks: [
              { kind: 'dialogue', text: 'Sara: Are you free on Saturday? Reza: Yes. What shall we do? Sara: Let\'s visit the museum, then have lunch. Reza: Good idea. Let\'s meet at ten in front of the museum.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Answer about the dialogue.',
              questions: [
                mc('When will they meet?', 'Saturday at ten', ['Friday at ten', 'Saturday at lunch', 'Sunday morning'], '"meet at ten" on Saturday.'),
                mc('What will they do first?', 'Visit the museum', ['Have lunch', 'Go home', 'Buy tickets online'], 'Museum first, then lunch.'),
              ],
            },
          },
          {
            slug: 'a2-writing-a-postcard',
            title: 'Writing: A Postcard',
            type: 'writing', skill: 'writing', xpReward: 30,
            blocks: [
              { kind: 'text', text: 'Write a postcard (60–80 words): where you are, what you did yesterday, what you will do tomorrow.' },
              { kind: 'example', text: 'Dear Anna, I am in Yazd. Yesterday we walked in the old town. Tomorrow we will visit a desert village. See you soon, Mina' },
            ],
            exercise: {
              type: 'writing_prompt', prompt: 'Write your postcard, then check these forms.',
              questions: [
                mc('Which sentence is in the past?', 'Yesterday we walked in the old town.', ['Tomorrow we will walk.', 'We walk every day.', 'We are walking now.'], 'Yesterday + walked.'),
                mc('Which shows a future plan?', 'Tomorrow we will visit a village.', ['We visited a village.', 'We visit villages.', 'Visiting villages is fun.'], 'will + verb for plans.'),
              ],
            },
          },
          {
            slug: 'a2-speaking-my-weekend',
            title: 'Speaking: My Weekend',
            type: 'speaking', skill: 'speaking', xpReward: 30,
            blocks: [
              { kind: 'text', text: 'Talk for one minute about last weekend: where you went, who you were with, what you liked most.' },
              { kind: 'example', text: 'Last weekend I went to the mountains with my cousins. We cooked lunch outside. I liked the fresh air most.' },
            ],
            exercise: {
              type: 'speaking_prompt', prompt: 'Speak for one minute, then answer.',
              questions: [
                mc('Which opener fits talking about last weekend?', 'Last weekend I went…', ['Tomorrow I went…', 'Every weekend I went yesterday…', 'I will went…'], 'Past time marker + past verb.'),
                mc('How do you add a reason?', 'because it was relaxing', ['but because relaxing', 'so because', 'because of was'], 'because + clause.'),
              ],
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'starter-b1-independent',
    title: 'B1 Independent User (Starter)',
    description: 'Starter unit: present perfect vs past simple, work/technology words, articles, debates and essays.',
    level: 'B1',
    chapters: [
      {
        title: 'Experience and Opinion',
        lessons: [
          {
            slug: 'b1-grammar-present-perfect',
            title: 'Grammar: Present Perfect vs Past Simple',
            type: 'grammar', skill: 'grammar', xpReward: 30,
            blocks: [
              { kind: 'text', text: 'Present perfect (have/has + past participle) connects past to now, often with ever/never/already/yet/since/for. Past simple is for finished time: yesterday, last year, in 2020.', fa: 'حال کامل گذشته را به اکنون وصل می‌کند؛ گذشته ساده برای زمان تمام‌شده است.' },
              { kind: 'example', text: 'I have visited Tabriz twice. I visited Tabriz in 2022. She has lived here since 2019.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct form.',
              questions: [
                mc('I ___ this film already.', 'have seen', ['saw yesterday already', 'see', 'am see'], 'Already → present perfect.'),
                mc('We ___ to the coast last summer.', 'went', ['have gone last summer', 'go', 'has went'], 'Finished time → past simple.'),
              ],
            },
          },
          {
            slug: 'b1-vocabulary-work-technology',
            title: 'Vocabulary: Work and Technology',
            type: 'vocabulary', skill: 'vocabulary', xpReward: 25,
            blocks: [
              { kind: 'text', text: 'deadline, colleague, schedule, software, download, password, meeting, experience.', fa: 'مهلت، همکار، برنامه زمانی، نرم‌افزار، دانلود، رمز عبور، جلسه، تجربه.' },
              { kind: 'example', text: 'My colleague sent the software before the deadline, but I forgot my password.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct word.',
              questions: [
                mc('The last day to finish a task is the ___.', 'deadline', ['schedule', 'password', 'meeting'], 'Deadline = final time limit.'),
                mc('A person you work with is a ___.', 'colleague', ['customer', 'manager only', 'stranger'], 'Colleague = workmate.'),
              ],
            },
          },
          {
            slug: 'b1-reading-remote-work',
            title: 'Reading: Working from Home',
            type: 'reading', skill: 'reading', xpReward: 30,
            blocks: [
              { kind: 'text', text: 'Remote work has become common since 2020. Many employees save time because they do not travel to an office. However, some people feel lonely and find it harder to separate work from rest. Companies now try hybrid schedules to get the advantages of both.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Read and answer.',
              questions: [
                mc('What is one advantage mentioned?', 'Saving travel time', ['Higher salary', 'Shorter meetings', 'Free computers'], '"save time because they do not travel".'),
                mc('What problem do some people have?', 'Feeling lonely', ['Too much travel', 'No internet everywhere', 'Longer holidays'], '"some people feel lonely".'),
              ],
            },
          },
        ],
      },
      {
        title: 'Communicate with Confidence',
        lessons: [
          {
            slug: 'b1-listening-a-job-interview',
            title: 'Listening: A Job Interview',
            type: 'listening', skill: 'listening', xpReward: 30,
            blocks: [
              { kind: 'dialogue', text: 'Interviewer: Tell me about your experience. Candidate: I have worked in customer support for three years. I enjoy solving problems and I have trained two new colleagues. Interviewer: Why do you want this job? Candidate: Because your team builds products that help students learn.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Answer about the interview.',
              questions: [
                mc('How long has the candidate worked in support?', 'Three years', ['Two years', 'Five years', 'One year'], '"for three years".'),
                mc('Why does the candidate want the job?', 'The products help students learn', ['The office is near home', 'The salary is highest', 'A friend works there'], 'Stated reason in the dialogue.'),
              ],
            },
          },
          {
            slug: 'b1-writing-opinion-essay',
            title: 'Writing: Opinion Essay',
            type: 'writing', skill: 'writing', xpReward: 35,
            blocks: [
              { kind: 'text', text: 'Write 120–150 words: "Online learning is better than classroom learning." Give your opinion, two reasons with examples, and a conclusion. Use linking words: firstly, however, for example, in conclusion.' },
            ],
            exercise: {
              type: 'writing_prompt', prompt: 'Write your essay, then check these linkers.',
              questions: [
                mc('Which linker introduces a contrast?', 'However', ['Firstly', 'For example', 'In conclusion'], 'However = contrast.'),
                mc('Which phrase gives an example?', 'For instance', ['On the other hand', 'As a result only', 'In my opinion'], 'For instance = for example.'),
              ],
            },
          },
          {
            slug: 'b1-speaking-discussion',
            title: 'Speaking: Discussion Skills',
            type: 'speaking', skill: 'speaking', xpReward: 35,
            blocks: [
              { kind: 'text', text: 'Useful phrases: In my opinion… / I agree because… / On the other hand… / Could you explain that? Practise a two-minute discussion: "Should students use phones in class?"' },
            ],
            exercise: {
              type: 'speaking_prompt', prompt: 'Discuss for two minutes, then answer.',
              questions: [
                mc('Which phrase politely disagrees?', 'I see your point, but…', ['You are wrong, stop.', 'Whatever.', 'No, never.'], 'Acknowledges then contrasts.'),
                mc('How do you ask for clarification?', 'Could you explain that?', ['Explain now!', 'What nonsense?', 'Say again fast.'], 'Polite request form.'),
              ],
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'starter-b2-upper-intermediate',
    title: 'B2 Upper-Intermediate (Starter)',
    description: 'Starter unit: conditionals and passive voice, abstract vocabulary, argumentative reading, presentations and formal writing.',
    level: 'B2',
    chapters: [
      {
        title: 'Argue and Explain',
        lessons: [
          {
            slug: 'b2-grammar-conditionals-passive',
            title: 'Grammar: Conditionals and the Passive',
            type: 'grammar', skill: 'grammar', xpReward: 35,
            blocks: [
              { kind: 'text', text: 'Second conditional (unreal present): If I had more time, I would travel. Third conditional (unreal past): If she had studied, she would have passed. Passive: The bridge was built in 1990; the agent is unknown or unimportant.', fa: 'شرطی نوع دوم برای موقعیت غیرواقعی حال و نوع سوم برای گذشته غیرواقعی است.' },
              { kind: 'example', text: 'If the report had been checked, the error would have been found. Mistakes were made, but lessons were learned.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct form.',
              questions: [
                mc('If I ___ you, I would accept the offer.', 'were', ['am', 'will be', 'would be'], 'Second conditional: If I were you…'),
                mc('The new library ___ last year.', 'was opened', ['opened by', 'is open yesterday', 'has open'], 'Passive past: was + past participle.'),
              ],
            },
          },
          {
            slug: 'b2-vocabulary-abstract-ideas',
            title: 'Vocabulary: Abstract Ideas and Collocations',
            type: 'vocabulary', skill: 'vocabulary', xpReward: 30,
            blocks: [
              { kind: 'text', text: 'significant, factor, consequence, achieve a goal, make progress, take responsibility, in contrast, as a result. Learn words in phrases, not alone.', fa: 'واژگان انتزاعی را همراه با هم‌نشین‌هایشان یاد بگیرید.' },
              { kind: 'example', text: 'Cost was a significant factor; as a result, the team took responsibility and made progress.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the natural collocation.',
              questions: [
                mc('She worked hard to ___ her goal.', 'achieve', ['make', 'do', 'reach to'], 'Achieve a goal is the collocation.'),
                mc('The result of an action is its ___.', 'consequence', ['factor', 'progress', 'contrast'], 'Consequence = result/effect.'),
              ],
            },
          },
          {
            slug: 'b2-reading-cities-of-tomorrow',
            title: 'Reading: Cities of Tomorrow',
            type: 'reading', skill: 'reading', xpReward: 35,
            blocks: [
              { kind: 'text', text: 'Cities consume most of the world\'s energy, yet they also concentrate the talent needed to solve climate problems. Dense neighbourhoods shorten journeys and make public transport viable; however, density without green space damages health. The challenge, planners argue, is not growth itself but its design: compact, shaded and connected districts can cut emissions while improving daily life.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Read and answer.',
              questions: [
                mc('What is the writer\'s main point?', 'City growth must be well designed, not stopped', ['Cities should stop growing', 'Public transport is useless', 'Green space causes emissions'], '"not growth itself but its design".'),
                mc('Why can density help the climate?', 'Shorter journeys and viable public transport', ['More cars per person', 'Taller buildings always save energy', 'People travel further'], 'Stated in the second sentence.'),
              ],
            },
          },
        ],
      },
      {
        title: 'Present and Persuade',
        lessons: [
          {
            slug: 'b2-listening-a-presentation',
            title: 'Listening: A Project Presentation',
            type: 'listening', skill: 'listening', xpReward: 35,
            blocks: [
              { kind: 'dialogue', text: 'Presenter: Our survey of 400 students shows that most revise the night before an exam. Surprisingly, those who spread revision over two weeks scored 18% higher. So our recommendation is simple: the app should schedule short reviews automatically. Audience: What about students with part-time jobs? Presenter: Good question — sessions can be as short as five minutes.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Answer about the presentation.',
              questions: [
                mc('What did the survey find?', 'Spaced revision raised scores by 18%', ['Night-before revision works best', '400 students failed', 'Jobs improve scores'], 'Two-week spread scored 18% higher.'),
                mc('What does the presenter recommend?', 'Automatic short review scheduling', ['Longer exams', 'No revision', 'More part-time jobs'], '"schedule short reviews automatically".'),
              ],
            },
          },
          {
            slug: 'b2-writing-for-and-against',
            title: 'Writing: For-and-Against Essay',
            type: 'writing', skill: 'writing', xpReward: 40,
            blocks: [
              { kind: 'text', text: 'Write 180–220 words: "University education should be free for everyone." Present both sides fairly before your conclusion. Use concession: Although fees fund quality, they may exclude talented students.' },
            ],
            exercise: {
              type: 'writing_prompt', prompt: 'Write your essay, then check these forms.',
              questions: [
                mc('Which sentence concedes a point?', 'Although fees fund quality, they can exclude students.', ['Fees are bad.', 'Everyone agrees with me.', 'In conclusion, fees.'], 'Although introduces a concession.'),
                mc('Which is a formal linker for adding a point?', 'Furthermore', ['And also stuff', 'Plus thing', 'Anyway'], 'Furthermore is formal register.'),
              ],
            },
          },
          {
            slug: 'b2-speaking-negotiating',
            title: 'Speaking: Negotiating and Softening',
            type: 'speaking', skill: 'speaking', xpReward: 40,
            blocks: [
              { kind: 'text', text: 'Soften disagreement and proposals: I\'m not entirely convinced… / Would it be possible to…? / What if we tried…? Practise negotiating a deadline extension with a manager for two minutes.' },
            ],
            exercise: {
              type: 'speaking_prompt', prompt: 'Negotiate aloud, then answer.',
              questions: [
                mc('Which is the most diplomatic request?', 'Would it be possible to extend the deadline?', ['Extend it now.', 'You must give more time.', 'Deadline extension, yes?'], 'Would it be possible to…? is polite.'),
                mc('How do you soften disagreement?', 'I see your point; however…', ['That is nonsense.', 'No way.', 'You are simply wrong.'], 'Acknowledge, then contrast.'),
              ],
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'starter-c1-advanced',
    title: 'C1 Advanced (Starter)',
    description: 'Starter unit: inversion and cleft sentences, academic vocabulary, critical reading, lectures, formal reports and nuanced discussion.',
    level: 'C1',
    chapters: [
      {
        title: 'Precision and Nuance',
        lessons: [
          {
            slug: 'c1-grammar-inversion-clefts',
            title: 'Grammar: Inversion and Cleft Sentences',
            type: 'grammar', skill: 'grammar', xpReward: 40,
            blocks: [
              { kind: 'text', text: 'After negative adverbials, invert subject and auxiliary: Rarely have we seen such results. Not only did costs fall, but quality rose. Clefts emphasise one element: It was the design, not the budget, that failed. What matters is evidence.', fa: 'پس از قیدهای منفی در ابتدای جمله، جای فاعل و فعل کمکی عوض می‌شود.' },
              { kind: 'example', text: 'Seldom does a single study settle a debate; what it can do is shift the burden of proof.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the correct form.',
              questions: [
                mc('Rarely ___ such a clear result.', 'have we seen', ['we have seen', 'seen we have', 'we seen'], 'Negative adverbial triggers inversion.'),
                mc('___ the method, not the sample, that was flawed.', 'It was', ['There was', 'What was', 'That was it'], 'It-cleft: It was X that…'),
              ],
            },
          },
          {
            slug: 'c1-vocabulary-academic-register',
            title: 'Vocabulary: Academic Register',
            type: 'vocabulary', skill: 'vocabulary', xpReward: 35,
            blocks: [
              { kind: 'text', text: 'substantial, inevitable, ambiguous, undermine, coherent, empirical, in light of, with regard to, tend to. Hedging (suggests, appears to, is likely to) is precision, not weakness.' },
              { kind: 'example', text: 'In light of the empirical evidence, the claim appears to undermine a coherent account of the data.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the best word.',
              questions: [
                mc('A statement open to two interpretations is ___.', 'ambiguous', ['inevitable', 'coherent', 'substantial'], 'Ambiguous = unclear meaning.'),
                mc('Which phrase hedges a claim?', 'The data suggest that…', ['This proves absolutely that…', 'Everyone knows that…', 'It is a fact beyond doubt that…'], 'Suggest hedges; prove overclaims.'),
              ],
            },
          },
          {
            slug: 'c1-reading-the-attention-economy',
            title: 'Reading: The Attention Economy',
            type: 'reading', skill: 'reading', xpReward: 40,
            blocks: [
              { kind: 'text', text: 'Platforms do not merely compete for time; they compete for the moments in which habits form. A notification timed to a commute is worth more than one sent at random, because context converts a glance into a routine. Critics therefore argue that regulation aimed only at content misses the mechanism: the scarce resource being traded is not information but predictable behaviour.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Read and answer.',
              questions: [
                mc('What, according to critics, is really being traded?', 'Predictable behaviour', ['Information', 'News content', 'Notifications themselves'], '"the scarce resource … is predictable behaviour".'),
                mc('Why is a commute-timed notification valuable?', 'Context turns a glance into a habit', ['Commuters have more money', 'Trains have better signal', 'It is longer'], '"context converts a glance into a routine".'),
              ],
            },
          },
        ],
      },
      {
        title: 'Academic and Professional Voice',
        lessons: [
          {
            slug: 'c1-listening-a-lecture-extract',
            title: 'Listening: A Lecture Extract',
            type: 'listening', skill: 'listening', xpReward: 40,
            blocks: [
              { kind: 'dialogue', text: 'Lecturer: We tend to treat memory as a recording, but the evidence points the other way: recall is reconstruction. Each time you remember an event, you rebuild it from fragments — and, crucially, you may store the rebuilt version. That is why confident eyewitnesses can be sincerely wrong.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Answer about the lecture.',
              questions: [
                mc('How does the lecturer describe recall?', 'As reconstruction from fragments', ['As a perfect recording', 'As unimportant', 'As purely visual'], '"recall is reconstruction".'),
                mc('Why can eyewitnesses be sincerely wrong?', 'They store the rebuilt version of the event', ['They always lie', 'They forget everything', 'Courts confuse them'], 'Stated mechanism in the extract.'),
              ],
            },
          },
          {
            slug: 'c1-writing-a-formal-report',
            title: 'Writing: A Formal Report',
            type: 'writing', skill: 'writing', xpReward: 45,
            blocks: [
              { kind: 'text', text: 'Write a 220–260 word report on a course or workplace process: purpose, findings (with data), and recommendations. Nominalise where natural (the implementation of…), avoid contractions, and signpost sections.' },
            ],
            exercise: {
              type: 'writing_prompt', prompt: 'Write your report, then check these forms.',
              questions: [
                mc('Which is formal report style?', 'It is recommended that the process be reviewed.', ['You should totally review it.', 'Review it, please!', 'We reckon review it.'], 'Impersonal passive recommendation.'),
                mc('Which heading fits findings?', 'Findings', ['Stuff we found', 'Wow results', 'My thoughts'], 'Neutral section heading.'),
              ],
            },
          },
          {
            slug: 'c1-speaking-hedging-and-stance',
            title: 'Speaking: Hedging, Stance and Repair',
            type: 'speaking', skill: 'speaking', xpReward: 45,
            blocks: [
              { kind: 'text', text: 'Calibrate claims aloud: The evidence is mixed, but on balance… / I would argue that… / Let me rephrase that. Discuss for three minutes: "Remote work has made organisations less creative."' },
            ],
            exercise: {
              type: 'speaking_prompt', prompt: 'Discuss aloud, then answer.',
              questions: [
                mc('Which phrase repairs a statement?', 'Let me rephrase that.', ['Forget I exist.', 'Whatever I said.', 'No talking now.'], 'Rephrase = say it more clearly.'),
                mc('Which shows balanced stance?', 'On balance, the benefits outweigh the costs.', ['It is 100% perfect.', 'Nobody can disagree.', 'It is simply terrible.'], 'On balance signals weighing evidence.'),
              ],
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'starter-c2-mastery',
    title: 'C2 Mastery (Starter)',
    description: 'Starter unit: ellipsis and register control, idiom and connotation, dense critical reading, debate, stylistic rewriting and precision speaking.',
    level: 'C2',
    chapters: [
      {
        title: 'Mastery of Form',
        lessons: [
          {
            slug: 'c2-grammar-ellipsis-register',
            title: 'Grammar: Ellipsis, Substitution and Register',
            type: 'grammar', skill: 'grammar', xpReward: 45,
            blocks: [
              { kind: 'text', text: 'Ellipsis omits recoverable material: "Coming?" for "Are you coming?"; substitution avoids repetition: I thought he would resign, and so he did. Register control means choosing the same content in legal, academic, journalistic or conversational form deliberately.', fa: 'حذف و جانشینی از تکرار جلوگیری می‌کنند و انتخاب سبک باید آگاهانه باشد.' },
              { kind: 'example', text: 'The committee requested a review; the board, a full audit. (Ellipsis of "requested".)' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the best completion.',
              questions: [
                mc('"Will she attend?" "I believe ___."', 'so', ['it', 'that', 'yes she'], '"I believe so" substitutes for the clause.'),
                mc('Which is the most formal?', 'Applicants are requested to submit two references.', ['Send us two references, please.', 'We need two references from you.', 'Two refs, thanks!'], 'Impersonal passive, nominal style.'),
              ],
            },
          },
          {
            slug: 'c2-vocabulary-connotation-idiom',
            title: 'Vocabulary: Connotation and Idiom',
            type: 'vocabulary', skill: 'vocabulary', xpReward: 40,
            blocks: [
              { kind: 'text', text: 'Near-synonyms differ in connotation: frugal (positive), stingy (negative), economical (neutral). Idioms must fit register: "a blessing in disguise" suits reflective prose; overusing idioms in formal writing reads as cliché.' },
              { kind: 'example', text: 'Calling the policy "bold" praises it; calling it "reckless" condemns the same facts.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Choose the best word.',
              questions: [
                mc('Which word praises careful spending?', 'frugal', ['stingy', 'miserly', 'cheapskate'], 'Frugal has positive connotation.'),
                mc('"A blessing in disguise" means…', 'something that seemed bad but proved beneficial', ['a hidden gift', 'a religious ceremony', 'a secret plan'], 'Idiom meaning, not literal.'),
              ],
            },
          },
          {
            slug: 'c2-reading-on-expertise',
            title: 'Reading: On Expertise',
            type: 'reading', skill: 'reading', xpReward: 45,
            blocks: [
              { kind: 'text', text: 'Expertise is often mistaken for the accumulation of facts, yet its hallmark is discrimination: the chess master does not see more pieces but fewer, better chunks. This compression is also its vulnerability. Patterns that accelerate judgement within a stable domain mislead when the domain shifts, which is why the most reliable experts are those who know the boundary conditions of their own intuition.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Read and answer.',
              questions: [
                mc('What is the hallmark of expertise here?', 'Discrimination — seeing fewer, better patterns', ['Memorising the most facts', 'Speed at any cost', 'Confidence'], '"its hallmark is discrimination".'),
                mc('When does expert intuition mislead?', 'When the domain shifts beyond its patterns', ['When experts think slowly', 'In chess only', 'When facts are forgotten'], '"mislead when the domain shifts".'),
              ],
            },
          },
        ],
      },
      {
        title: 'Voice and Argument',
        lessons: [
          {
            slug: 'c2-listening-a-debate',
            title: 'Listening: A Debate Extract',
            type: 'listening', skill: 'listening', xpReward: 45,
            blocks: [
              { kind: 'dialogue', text: 'Speaker A: Transparency is not a courtesy; it is the mechanism by which errors surface before they compound. Speaker B: I accept the premise but not the conclusion. Publish everything and you do not get candour — you get performance. The question is not whether to be open, but what openness is for.' },
            ],
            exercise: {
              type: 'multiple_choice', prompt: 'Answer about the debate.',
              questions: [
                mc('What does Speaker B accept?', 'The premise, but not the conclusion', ['Everything Speaker A says', 'Nothing at all', 'That secrecy is ideal'], 'Explicit in the extract.'),
                mc('What risk does Speaker B raise?', 'Total openness produces performance, not candour', ['Errors compound', 'Transparency is a courtesy', 'Debates are too long'], '"you get performance".'),
              ],
            },
          },
          {
            slug: 'c2-writing-stylistic-rewriting',
            title: 'Writing: Stylistic Rewriting',
            type: 'writing', skill: 'writing', xpReward: 50,
            blocks: [
              { kind: 'text', text: 'Rewrite one paragraph three ways — academic, journalistic, conversational — preserving every fact while changing syntax, lexis and rhythm. Then write 80 words on which choices carried the register shift.' },
            ],
            exercise: {
              type: 'writing_prompt', prompt: 'Do the rewriting, then check these judgements.',
              questions: [
                mc('Which change most signals journalistic style?', 'Short paragraphs and a strong opening line', ['More Latinate nominalisations', 'Removing all facts', 'Adding contractions everywhere'], 'News style: pace and lead.'),
                mc('What must rewriting preserve?', 'Every fact', ['Every word', 'Sentence length', 'The original register'], 'Facts constant; form varies.'),
              ],
            },
          },
          {
            slug: 'c2-speaking-precision-under-pressure',
            title: 'Speaking: Precision Under Pressure',
            type: 'speaking', skill: 'speaking', xpReward: 50,
            blocks: [
              { kind: 'text', text: 'Defend a position for three minutes against interruptions, conceding valid points without surrendering your thesis: That is a fair challenge; it qualifies, but does not overturn, the argument because…' },
            ],
            exercise: {
              type: 'speaking_prompt', prompt: 'Speak for three minutes, then answer.',
              questions: [
                mc('Which concedes without surrendering?', 'That qualifies, but does not overturn, the argument.', ['Fine, I give up.', 'You are wrong about everything.', 'No comment.'], 'Concession + maintained thesis.'),
                mc('Which phrase buys thinking time gracefully?', 'That is precisely the distinction I want to draw…', ['Um, um, um.', 'Ask someone else.', 'Silence for a minute.'], 'Signposts the next move.'),
              ],
            },
          },
        ],
      },
    ],
  },
];

export const STARTER_VOCABULARY: SeedVocabulary[] = [
  // A1
  { headword: 'mother', partOfSpeech: 'noun', ipa: '/ˈmʌð.ər/', level: 'A1', definition: 'A female parent.', faTranslation: 'مادر', exampleEn: 'My mother is a teacher.', exampleFa: 'مادرم معلم است.', synonyms: ['mum', 'mom'], collocations: ['single mother'] },
  { headword: 'house', partOfSpeech: 'noun', ipa: '/haʊs/', level: 'A1', definition: 'A building where people live.', faTranslation: 'خانه', exampleEn: 'Their house is near the school.', exampleFa: 'خانه آن‌ها نزدیک مدرسه است.', synonyms: ['home'], collocations: ['big house'] },
  { headword: 'happy', partOfSpeech: 'adjective', ipa: '/ˈhæp.i/', level: 'A1', definition: 'Feeling pleased and content.', faTranslation: 'خوشحال', exampleEn: 'She is happy today.', exampleFa: 'او امروز خوشحال است.', synonyms: ['glad', 'pleased'], collocations: ['very happy'] },
  { headword: 'eat', partOfSpeech: 'verb', ipa: '/iːt/', level: 'A1', definition: 'To put food in your mouth and swallow it.', faTranslation: 'خوردن', exampleEn: 'We eat lunch at one.', exampleFa: 'ما ساعت یک ناهار می‌خوریم.', synonyms: [], collocations: ['eat breakfast'] },
  { headword: 'book', partOfSpeech: 'noun', ipa: '/bʊk/', level: 'A1', definition: 'Pages bound together for reading.', faTranslation: 'کتاب', exampleEn: 'This book is interesting.', exampleFa: 'این کتاب جالب است.', synonyms: [], collocations: ['read a book'] },
  { headword: 'friend', partOfSpeech: 'noun', ipa: '/frend/', level: 'A1', definition: 'A person you like and trust.', faTranslation: 'دوست', exampleEn: 'He is my best friend.', exampleFa: 'او بهترین دوست من است.', synonyms: [], collocations: ['best friend'] },
  { headword: 'water', partOfSpeech: 'noun', ipa: '/ˈwɔː.tər/', level: 'A1', definition: 'The clear liquid we drink.', faTranslation: 'آب', exampleEn: 'Please drink some water.', exampleFa: 'لطفاً کمی آب بنوشید.', synonyms: [], collocations: ['a bottle of water'] },
  { headword: 'school', partOfSpeech: 'noun', ipa: '/skuːl/', level: 'A1', definition: 'A place where children learn.', faTranslation: 'مدرسه', exampleEn: 'The school opens at eight.', exampleFa: 'مدرسه ساعت هشت باز می‌شود.', synonyms: [], collocations: ['go to school'] },
  // A2
  { headword: 'journey', partOfSpeech: 'noun', ipa: '/ˈdʒɜː.ni/', level: 'A2', definition: 'Travelling from one place to another.', faTranslation: 'سفر', exampleEn: 'The journey took five hours.', exampleFa: 'سفر پنج ساعت طول کشید.', synonyms: ['trip'], collocations: ['long journey'] },
  { headword: 'ticket', partOfSpeech: 'noun', ipa: '/ˈtɪk.ɪt/', level: 'A2', definition: 'A piece of paper or digital pass that allows travel or entry.', faTranslation: 'بلیت', exampleEn: 'I bought a train ticket online.', exampleFa: 'بلیت قطار را آنلاین خریدم.', synonyms: [], collocations: ['buy a ticket'] },
  { headword: 'headache', partOfSpeech: 'noun', ipa: '/ˈhed.eɪk/', level: 'A2', definition: 'Pain in your head.', faTranslation: 'سردرد', exampleEn: 'I have a headache today.', exampleFa: 'امروز سردرد دارم.', synonyms: [], collocations: ['have a headache'] },
  { headword: 'healthy', partOfSpeech: 'adjective', ipa: '/ˈhel.θi/', level: 'A2', definition: 'In good physical condition.', faTranslation: 'سالم', exampleEn: 'Vegetables keep you healthy.', exampleFa: 'سبزیجات شما را سالم نگه می‌دارد.', synonyms: ['fit'], collocations: ['healthy food'] },
  { headword: 'visit', partOfSpeech: 'verb', ipa: '/ˈvɪz.ɪt/', level: 'A2', definition: 'To go and see a person or place.', faTranslation: 'دیدار کردن، بازدید کردن', exampleEn: 'We visited a museum yesterday.', exampleFa: 'دیروز از یک موزه بازدید کردیم.', synonyms: [], collocations: ['visit a city'] },
  { headword: 'weather', partOfSpeech: 'noun', ipa: '/ˈweð.ər/', level: 'A2', definition: 'Rain, sun, wind and temperature outside.', faTranslation: 'هوا (وضعیت جوی)', exampleEn: 'The weather is sunny today.', exampleFa: 'هوا امروز آفتابی است.', synonyms: [], collocations: ['good weather'] },
  { headword: 'borrow', partOfSpeech: 'verb', ipa: '/ˈbɒr.əʊ/', level: 'A2', definition: 'To take something and return it later.', faTranslation: 'قرض گرفتن', exampleEn: 'Can I borrow your pen?', exampleFa: 'می‌توانم خودکارت را قرض بگیرم؟', synonyms: [], collocations: ['borrow a book'] },
  { headword: 'quiet', partOfSpeech: 'adjective', ipa: '/ˈkwaɪ.ət/', level: 'A2', definition: 'Making little or no noise.', faTranslation: 'آرام، ساکت', exampleEn: 'The library is quiet.', exampleFa: 'کتابخانه ساکت است.', synonyms: ['silent', 'calm'], collocations: ['quiet room'] },
  // B1
  { headword: 'deadline', partOfSpeech: 'noun', ipa: '/ˈded.laɪn/', level: 'B1', definition: 'The latest time something must be finished.', faTranslation: 'مهلت نهایی', exampleEn: 'The deadline is Friday.', exampleFa: 'مهلت نهایی جمعه است.', synonyms: [], collocations: ['meet a deadline'] },
  { headword: 'colleague', partOfSpeech: 'noun', ipa: '/ˈkɒl.iːɡ/', level: 'B1', definition: 'A person you work with.', faTranslation: 'همکار', exampleEn: 'My colleague helped me with the report.', exampleFa: 'همکارم در گزارش به من کمک کرد.', synonyms: ['coworker'], collocations: ['close colleague'] },
  { headword: 'experience', partOfSpeech: 'noun', ipa: '/ɪkˈspɪə.ri.əns/', level: 'B1', definition: 'Knowledge or skill gained by doing something.', faTranslation: 'تجربه', exampleEn: 'She has three years of experience.', exampleFa: 'او سه سال تجربه دارد.', synonyms: [], collocations: ['work experience'] },
  { headword: 'advantage', partOfSpeech: 'noun', ipa: '/ədˈvɑːn.tɪdʒ/', level: 'B1', definition: 'A good point or benefit.', faTranslation: 'مزیت', exampleEn: 'Saving time is a big advantage.', exampleFa: 'صرفه‌جویی در زمان مزیت بزرگی است.', synonyms: ['benefit'], collocations: ['main advantage'] },
  { headword: 'separate', partOfSpeech: 'verb', ipa: '/ˈsep.ər.eɪt/', level: 'B1', definition: 'To divide into different parts.', faTranslation: 'جدا کردن', exampleEn: 'Separate work from rest.', exampleFa: 'کار را از استراحت جدا کنید.', synonyms: ['divide'], collocations: ['separate from'] },
  { headword: 'opinion', partOfSpeech: 'noun', ipa: '/əˈpɪn.jən/', level: 'B1', definition: 'What you think about something.', faTranslation: 'نظر، عقیده', exampleEn: 'In my opinion, practice matters most.', exampleFa: 'به نظر من، تمرین مهم‌ترین است.', synonyms: ['view'], collocations: ['in my opinion'] },
  { headword: 'improve', partOfSpeech: 'verb', ipa: '/ɪmˈpruːv/', level: 'B1', definition: 'To become or make something better.', faTranslation: 'بهبود دادن، بهتر شدن', exampleEn: 'Daily reading improves vocabulary.', exampleFa: 'خواندن روزانه واژگان را بهبود می‌دهد.', synonyms: [], collocations: ['improve skills'] },
  { headword: 'schedule', partOfSpeech: 'noun', ipa: '/ˈʃed.juːl/', level: 'B1', definition: 'A plan of times for activities.', faTranslation: 'برنامه زمانی', exampleEn: 'My schedule is full this week.', exampleFa: 'برنامه‌ام این هفته پر است.', synonyms: ['timetable'], collocations: ['busy schedule'] },
  // A0 (starter-v2)
  { headword: 'hello', partOfSpeech: 'interjection', ipa: '/həˈləʊ/', level: 'A0', definition: 'A greeting when you meet someone.', faTranslation: 'سلام', exampleEn: 'Hello! My name is Sara.', exampleFa: 'سلام! اسم من سارا است.', synonyms: ['hi'], collocations: ['say hello'] },
  { headword: 'name', partOfSpeech: 'noun', ipa: '/neɪm/', level: 'A0', definition: 'The word people call you.', faTranslation: 'نام، اسم', exampleEn: 'What is your name?', exampleFa: 'اسم شما چیست؟', synonyms: [], collocations: ['my name is'] },
  { headword: 'cat', partOfSpeech: 'noun', ipa: '/kæt/', level: 'A0', definition: 'A small pet animal with soft fur.', faTranslation: 'گربه', exampleEn: 'The cat is white.', exampleFa: 'گربه سفید است.', synonyms: [], collocations: ['pet cat'] },
  { headword: 'red', partOfSpeech: 'adjective', ipa: '/red/', level: 'A0', definition: 'The colour of blood or a ripe apple.', faTranslation: 'قرمز', exampleEn: 'I have a red pen.', exampleFa: 'یک خودکار قرمز دارم.', synonyms: [], collocations: ['red apple'] },
  { headword: 'one', partOfSpeech: 'number', ipa: '/wʌn/', level: 'A0', definition: 'The number 1.', faTranslation: 'یک', exampleEn: 'One book, please.', exampleFa: 'یک کتاب، لطفاً.', synonyms: [], collocations: ['one more'] },
  { headword: 'thank you', partOfSpeech: 'phrase', ipa: '/ˈθæŋk juː/', level: 'A0', definition: 'Words you say when someone helps you.', faTranslation: 'متشکرم، ممنون', exampleEn: 'Thank you very much!', exampleFa: 'خیلی ممنون!', synonyms: ['thanks'], collocations: ['thank you very much'] },
  { headword: 'teacher', partOfSpeech: 'noun', ipa: '/ˈtiː.tʃər/', level: 'A0', definition: 'A person who helps students learn.', faTranslation: 'معلم', exampleEn: 'My teacher is kind.', exampleFa: 'معلم من مهربان است.', synonyms: [], collocations: ['English teacher'] },
  { headword: 'goodbye', partOfSpeech: 'interjection', ipa: '/ˌɡʊdˈbaɪ/', level: 'A0', definition: 'Words you say when you leave.', faTranslation: 'خداحافظ', exampleEn: 'Goodbye! See you tomorrow.', exampleFa: 'خداحافظ! فردا می‌بینمت.', synonyms: ['bye'], collocations: ['say goodbye'] },
  // B2 (starter-v2)
  { headword: 'significant', partOfSpeech: 'adjective', ipa: '/sɪɡˈnɪf.ɪ.kənt/', level: 'B2', definition: 'Important or large enough to notice.', faTranslation: 'قابل‌توجه، مهم', exampleEn: 'There was a significant improvement in her writing.', exampleFa: 'بهبود قابل‌توجهی در نوشتار او بود.', synonyms: ['considerable', 'substantial'], collocations: ['significant difference'] },
  { headword: 'consequence', partOfSpeech: 'noun', ipa: '/ˈkɒn.sɪ.kwəns/', level: 'B2', definition: 'A result or effect of an action.', faTranslation: 'پیامد، نتیجه', exampleEn: 'Every decision has consequences.', exampleFa: 'هر تصمیمی پیامدهایی دارد.', synonyms: ['result', 'outcome'], collocations: ['serious consequences'] },
  { headword: 'achieve', partOfSpeech: 'verb', ipa: '/əˈtʃiːv/', level: 'B2', definition: 'To succeed in reaching a goal.', faTranslation: 'دست یافتن، موفق شدن', exampleEn: 'She achieved her goal after a year of practice.', exampleFa: 'او پس از یک سال تمرین به هدفش رسید.', synonyms: ['accomplish'], collocations: ['achieve a goal'] },
  { headword: 'responsibility', partOfSpeech: 'noun', ipa: '/rɪˌspɒn.səˈbɪl.ə.ti/', level: 'B2', definition: 'A duty to deal with something.', faTranslation: 'مسئولیت', exampleEn: 'Taking responsibility is part of leadership.', exampleFa: 'پذیرش مسئولیت بخشی از رهبری است.', synonyms: ['duty'], collocations: ['take responsibility'] },
  { headword: 'persuade', partOfSpeech: 'verb', ipa: '/pəˈsweɪd/', level: 'B2', definition: 'To convince someone to do or believe something.', faTranslation: 'متقاعد کردن', exampleEn: 'He persuaded me to try again.', exampleFa: 'او مرا متقاعد کرد دوباره تلاش کنم.', synonyms: ['convince'], collocations: ['persuade someone to'] },
  { headword: 'efficient', partOfSpeech: 'adjective', ipa: '/ɪˈfɪʃ.ənt/', level: 'B2', definition: 'Working well without wasting time or energy.', faTranslation: 'کارآمد', exampleEn: 'Short daily reviews are an efficient way to learn.', exampleFa: 'مرور کوتاه روزانه روشی کارآمد برای یادگیری است.', synonyms: ['effective'], collocations: ['efficient method'] },
  { headword: 'negotiate', partOfSpeech: 'verb', ipa: '/nɪˈɡəʊ.ʃi.eɪt/', level: 'B2', definition: 'To discuss in order to reach an agreement.', faTranslation: 'مذاکره کردن', exampleEn: 'They negotiated a later deadline.', exampleFa: 'آن‌ها برای مهلتی دیرتر مذاکره کردند.', synonyms: [], collocations: ['negotiate a deal'] },
  { headword: 'reluctant', partOfSpeech: 'adjective', ipa: '/rɪˈlʌk.tənt/', level: 'B2', definition: 'Unwilling or hesitant to do something.', faTranslation: 'بی‌میل، مردد', exampleEn: 'She was reluctant to speak in public.', exampleFa: 'او برای صحبت در جمع مردد بود.', synonyms: ['hesitant'], collocations: ['reluctant to'] },
  // C1 (starter-v2)
  { headword: 'ambiguous', partOfSpeech: 'adjective', ipa: '/æmˈbɪɡ.ju.əs/', level: 'C1', definition: 'Open to more than one interpretation; unclear.', faTranslation: 'مبهم، دوپهلو', exampleEn: 'His ambiguous answer satisfied nobody.', exampleFa: 'پاسخ مبهم او کسی را راضی نکرد.', synonyms: ['unclear', 'vague'], collocations: ['ambiguous statement'] },
  { headword: 'undermine', partOfSpeech: 'verb', ipa: '/ˌʌn.dəˈmaɪn/', level: 'C1', definition: 'To gradually weaken something.', faTranslation: 'تضعیف کردن، زیر سؤال بردن', exampleEn: 'Constant criticism can undermine confidence.', exampleFa: 'انتقاد مداوم می‌تواند اعتمادبه‌نفس را تضعیف کند.', synonyms: ['weaken'], collocations: ['undermine confidence'] },
  { headword: 'coherent', partOfSpeech: 'adjective', ipa: '/kəʊˈhɪə.rənt/', level: 'C1', definition: 'Logical and consistent; easy to follow.', faTranslation: 'منسجم، منطقی', exampleEn: 'She presented a coherent argument.', exampleFa: 'او استدلالی منسجم ارائه کرد.', synonyms: ['consistent'], collocations: ['coherent argument'] },
  { headword: 'inevitable', partOfSpeech: 'adjective', ipa: '/ɪnˈev.ɪ.tə.bəl/', level: 'C1', definition: 'Certain to happen and impossible to avoid.', faTranslation: 'اجتناب‌ناپذیر', exampleEn: 'Change is inevitable; adaptation is a choice.', exampleFa: 'تغییر اجتناب‌ناپذیر است؛ سازگاری یک انتخاب است.', synonyms: ['unavoidable'], collocations: ['inevitable consequence'] },
  { headword: 'empirical', partOfSpeech: 'adjective', ipa: '/ɪmˈpɪr.ɪ.kəl/', level: 'C1', definition: 'Based on observation or experiment, not theory alone.', faTranslation: 'تجربی، مبتنی بر مشاهده', exampleEn: 'The claim lacks empirical support.', exampleFa: 'این ادعا پشتوانه تجربی ندارد.', synonyms: [], collocations: ['empirical evidence'] },
  { headword: 'nuance', partOfSpeech: 'noun', ipa: '/ˈnjuː.ɑːns/', level: 'C1', definition: 'A subtle difference in meaning or feeling.', faTranslation: 'ظرافت، تفاوت جزئی', exampleEn: 'Translation loses some nuance.', exampleFa: 'ترجمه بخشی از ظرافت معنا را از دست می‌دهد.', synonyms: ['subtlety'], collocations: ['subtle nuance'] },
  { headword: 'reluctance', partOfSpeech: 'noun', ipa: '/rɪˈlʌk.təns/', level: 'C1', definition: 'Unwillingness to do something.', faTranslation: 'بی‌میلی', exampleEn: 'He agreed with obvious reluctance.', exampleFa: 'او با بی‌میلی آشکار موافقت کرد.', synonyms: ['hesitation'], collocations: ['with reluctance'] },
  { headword: 'comprehensive', partOfSpeech: 'adjective', ipa: '/ˌkɒm.prɪˈhen.sɪv/', level: 'C1', definition: 'Complete and including everything important.', faTranslation: 'جامع، کامل', exampleEn: 'The report gives a comprehensive overview.', exampleFa: 'گزارش مروری جامع ارائه می‌دهد.', synonyms: ['thorough'], collocations: ['comprehensive review'] },
  // C2 (starter-v2)
  { headword: 'frugal', partOfSpeech: 'adjective', ipa: '/ˈfruː.ɡəl/', level: 'C2', definition: 'Careful with money and resources (positive connotation).', faTranslation: 'صرفه‌جو، مقتصد', exampleEn: 'A frugal household wastes little.', exampleFa: 'خانواده صرفه‌جو کم هدر می‌دهد.', synonyms: ['thrifty', 'economical'], collocations: ['frugal lifestyle'] },
  { headword: 'stingy', partOfSpeech: 'adjective', ipa: '/ˈstɪn.dʒi/', level: 'C2', definition: 'Unwilling to spend or share (negative connotation).', faTranslation: 'خسیس', exampleEn: 'Calling him stingy was unfair; he is simply frugal.', exampleFa: 'خسیس خواندن او ناعادلانه بود؛ او فقط صرفه‌جوست.', synonyms: ['miserly'], collocations: ['stingy with money'] },
  { headword: 'connotation', partOfSpeech: 'noun', ipa: '/ˌkɒn.əˈteɪ.ʃən/', level: 'C2', definition: 'The feeling or association a word carries beyond its literal meaning.', faTranslation: 'بار معنایی، دلالت ضمنی', exampleEn: '“Bold” and “reckless” differ in connotation.', exampleFa: '«جسور» و «بی‌پروا» در بار معنایی تفاوت دارند.', synonyms: [], collocations: ['negative connotation'] },
  { headword: 'ellipsis', partOfSpeech: 'noun', ipa: '/ɪˈlɪp.sɪs/', level: 'C2', definition: 'Omission of words that can be understood from context.', faTranslation: 'حذف (در دستور زبان)', exampleEn: '“Coming?” is ellipsis for “Are you coming?”', exampleFa: '«می‌آیی؟» نمونه حذف در گفتار است.', synonyms: [], collocations: [] },
  { headword: 'candour', partOfSpeech: 'noun', ipa: '/ˈkæn.dər/', level: 'C2', definition: 'Openness and honesty in expression.', faTranslation: 'صراحت، صداقت', exampleEn: 'Her candour earned the team’s trust.', exampleFa: 'صراحت او اعتماد تیم را جلب کرد.', synonyms: ['frankness', 'honesty'], collocations: ['with candour'] },
  { headword: 'discrimination', partOfSpeech: 'noun', ipa: '/dɪˌskrɪm.ɪˈneɪ.ʃən/', level: 'C2', definition: 'Here: the ability to distinguish fine differences; also unfair treatment of a group.', faTranslation: 'تشخیص دقیق؛ تبعیض', exampleEn: 'Expertise is discrimination between similar patterns.', exampleFa: 'تخصص یعنی تشخیص دقیق میان الگوهای مشابه.', synonyms: ['discernment'], collocations: ['fine discrimination'] },
  { headword: 'reckless', partOfSpeech: 'adjective', ipa: '/ˈrek.ləs/', level: 'C2', definition: 'Acting without thinking about danger or consequences.', faTranslation: 'بی‌پروا، بی‌ملاحظه', exampleEn: 'It was a reckless decision, not a bold one.', exampleFa: 'تصمیمی بی‌پروا بود، نه جسورانه.', synonyms: ['rash'], collocations: ['reckless behaviour'] },
  { headword: 'overturn', partOfSpeech: 'verb', ipa: '/ˌəʊ.vəˈtɜːn/', level: 'C2', definition: 'To reverse a decision or defeat an argument/system.', faTranslation: 'واژگون کردن، نقض کردن', exampleEn: 'New evidence may overturn the verdict.', exampleFa: 'شواهد جدید ممکن است حکم را نقض کند.', synonyms: ['reverse'], collocations: ['overturn a decision'] },
];
