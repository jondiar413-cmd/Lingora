import type { CefrLevel } from '@lingora/shared';

/**
 * Placement question bank (starter, authored in-repo): 4 multiple-choice
 * items per CEFR level A0–C2 across grammar/vocabulary/reading/listening.
 * Listening items carry a transcript in the prompt until audio media is
 * attached via the CMS; productive skills (speaking/writing) cannot be
 * measured by MCQ and are not claimed here.
 *
 * SERVER-ONLY: correctIndex must never be serialised to clients before
 * submission (see PlacementService.questions). Do not move this bank into
 * @lingora/shared — it ships in the client bundle.
 */
export type PlacementSkill = 'grammar' | 'vocabulary' | 'reading' | 'listening';

export interface PlacementQuestion {
  id: string;
  level: CefrLevel;
  skill: PlacementSkill;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

function q(
  id: string, level: CefrLevel, skill: PlacementSkill,
  prompt: string, options: string[], correctIndex: number, explanation: string,
): PlacementQuestion {
  return { id, level, skill, prompt, options, correctIndex, explanation };
}

export const PLACEMENT_QUESTIONS: PlacementQuestion[] = [
  // A0
  q('pl-a0-1', 'A0', 'grammar', 'I ___ Sara.', ['am', 'is', 'are', 'be'], 0, 'I am.'),
  q('pl-a0-2', 'A0', 'vocabulary', 'Which word is a colour?', ['blue', 'table', 'run', 'happy'], 0, 'Blue is a colour.'),
  q('pl-a0-3', 'A0', 'reading', 'Read: "Tom has a dog. The dog is black." What colour is the dog?', ['Black', 'White', 'Red', 'Brown'], 0, 'The text says black.'),
  q('pl-a0-4', 'A0', 'listening', 'Transcript: "Good morning! How are you?" — "I am fine, thank you." How is the second person?', ['Fine', 'Sad', 'Hungry', 'Tired'], 0, '"I am fine."'),
  // A1
  q('pl-a1-1', 'A1', 'grammar', 'She ___ to school every day.', ['goes', 'go', 'going', 'gone'], 0, 'She/he/it + verb-s.'),
  q('pl-a1-2', 'A1', 'vocabulary', 'Your mother\'s brother is your ___.', ['uncle', 'aunt', 'cousin', 'nephew'], 0, 'Mother\'s brother = uncle.'),
  q('pl-a1-3', 'A1', 'reading', 'Read: "Lina lives in Tehran. She is a nurse and works at night." When does Lina work?', ['At night', 'In the morning', 'At noon', 'On Fridays only'], 0, '"works at night".'),
  q('pl-a1-4', 'A1', 'listening', 'Transcript: "Excuse me, where is the station?" — "Go straight and turn left." What must the person do?', ['Go straight, then turn left', 'Turn right immediately', 'Take a bus', 'Go back home'], 0, 'Straight, then left.'),
  // A2
  q('pl-a2-1', 'A2', 'grammar', 'Yesterday we ___ a film at home.', ['watched', 'watch', 'watches', 'watching'], 0, 'Past simple with yesterday.'),
  q('pl-a2-2', 'A2', 'vocabulary', 'I need to ___ some money from the bank.', ['borrow', 'lend to', 'steal', 'owe'], 0, 'Borrow = take and return later.'),
  q('pl-a2-3', 'A2', 'reading', 'Read: "The museum is closed on Mondays, but it opens at nine on other days." When can you visit?', ['Tuesday at ten', 'Monday at ten', 'Monday at nine', 'Never'], 0, 'Closed Mondays; open from nine otherwise.'),
  q('pl-a2-4', 'A2', 'listening', 'Transcript: "I\'d like a ticket to Shiraz, please." — "Single or return?" — "Return, please. I come back on Sunday." When does the traveller return?', ['On Sunday', 'On Saturday', 'Today', 'Next month'], 0, '"I come back on Sunday."'),
  // B1
  q('pl-b1-1', 'B1', 'grammar', 'I have lived here ___ 2019.', ['since', 'for', 'from', 'until'], 0, 'Since + point in time.'),
  q('pl-b1-2', 'B1', 'vocabulary', 'The meeting was ___ because the manager was ill.', ['postponed', 'cancelled forever', 'attended', 'prepared'], 0, 'Postponed = moved to a later time.'),
  q('pl-b1-3', 'B1', 'reading', 'Read: "Although the course was expensive, most students said it was worth the money because the feedback was detailed." Why did students value the course?', ['The detailed feedback', 'It was cheap', 'It was short', 'There was no homework'], 0, '"because the feedback was detailed".'),
  q('pl-b1-4', 'B1', 'listening', 'Transcript: "I was going to drive, but the car wouldn\'t start, so I took the train instead." How did the speaker travel?', ['By train', 'By car', 'On foot', 'By bus'], 0, '"so I took the train instead".'),
  // B2
  q('pl-b2-1', 'B2', 'grammar', 'If she ___ earlier, she would not have missed the flight.', ['had left', 'leaves', 'would leave', 'has left'], 0, 'Third conditional: If + past perfect.'),
  q('pl-b2-2', 'B2', 'vocabulary', 'The new policy had a significant ___ on small businesses.', ['impact', 'impression of', 'affect to', 'influence in'], 0, 'Have an impact on.'),
  q('pl-b2-3', 'B2', 'reading', 'Read: "Remote work boosts output for focused tasks, yet teams report weaker mentoring; the effect, in other words, depends on the work being done." What is the writer\'s conclusion?', ['The effect depends on the type of work', 'Remote work is always better', 'Mentoring does not matter', 'Output always falls'], 0, '"depends on the work being done".'),
  q('pl-b2-4', 'B2', 'listening', 'Transcript: "Sales rose slightly in March, though not enough to offset February\'s sharp decline." What happened overall?', ['Sales are still down over the two months', 'Sales grew strongly', 'Sales were unchanged', 'February was the best month'], 0, 'March rise did not offset February decline.'),
  // C1
  q('pl-c1-1', 'C1', 'grammar', 'Not until the results were published ___ how serious the problem was.', ['did we realise', 'we realised', 'we did realise', 'realised we'], 0, 'Inversion after "Not until…".'),
  q('pl-c1-2', 'C1', 'vocabulary', 'His argument was undermined by a lack of ___ evidence.', ['empirical', 'empathic', 'imperial', 'emphatic'], 0, 'Empirical = based on observation.'),
  q('pl-c1-3', 'C1', 'reading', 'Read: "The reform, hailed as bold, merely redistributed the same constraints; what changed was who bore them." What is the writer implying?', ['The reform changed little of substance', 'The reform solved the problem', 'Constraints were abolished', 'Everyone welcomed the reform'], 0, '"merely redistributed the same constraints".'),
  q('pl-c1-4', 'C1', 'listening', 'Transcript: "I\'m not questioning the data — I\'m questioning what we\'re entitled to conclude from it." What is the speaker challenging?', ['The inference drawn from the data', 'The accuracy of the data', 'The speaker before them', 'The need for any data'], 0, 'Entitled to conclude = inference.'),
  // C2
  q('pl-c2-1', 'C2', 'grammar', '___ the committee requested a review, the board demanded a full audit.', ['Whereas', 'Despite', 'Unless', 'Lest'], 0, 'Whereas contrasts two clauses.'),
  q('pl-c2-2', 'C2', 'vocabulary', 'Calling the plan "bold" rather than "reckless" is a difference of ___.', ['connotation', 'denotation only', 'spelling', 'register of address'], 0, 'Same facts, different connotation.'),
  q('pl-c2-3', 'C2', 'reading', 'Read: "Her prose is praised for its economy, though economy here is less a virtue than a refusal: nothing is explained that can be implied." The writer suggests her style…', ['deliberately leaves meaning to implication', 'is simply short', 'explains everything', 'is careless'], 0, '"nothing is explained that can be implied".'),
  q('pl-c2-4', 'C2', 'listening', 'Transcript: "That is a fair challenge; it qualifies, but does not overturn, the argument." The speaker is…', ['conceding a point while maintaining their thesis', 'abandoning their position', 'rejecting the question entirely', 'changing the subject'], 0, 'Qualifies ≠ overturns.'),
];

export const PLACEMENT_BANK_VERSION = 'placement-starter-v1';
