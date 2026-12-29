import {
  advanceAfterSegment, clampSegment, initialPlayerState, isLastSegment,
  nextSegment, prevSegment, resetPlayer, scoreAnswers, setSpeed,
  toggleSubtitles,
} from '../player';
import { LISTENING_EXERCISES } from '../content';

describe('listening player logic', () => {
  it('navigates segments with clamping at both ends', () => {
    const s = { ...initialPlayerState, segmentIndex: 0 };
    expect(prevSegment(s, 5).segmentIndex).toBe(0);
    expect(nextSegment(s, 5).segmentIndex).toBe(1);
    expect(nextSegment({ ...s, segmentIndex: 4 }, 5).segmentIndex).toBe(4);
    expect(clampSegment(99, 5)).toBe(4);
    expect(clampSegment(-3, 5)).toBe(0);
    expect(clampSegment(2, 0)).toBe(0);
  });

  it('advanceAfterSegment stops (null) after the last segment', () => {
    expect(advanceAfterSegment({ ...initialPlayerState, segmentIndex: 0 }, 3)?.segmentIndex).toBe(1);
    expect(advanceAfterSegment({ ...initialPlayerState, segmentIndex: 2 }, 3)).toBeNull();
    expect(isLastSegment({ ...initialPlayerState, segmentIndex: 2 }, 3)).toBe(true);
    expect(isLastSegment(initialPlayerState, 3)).toBe(false);
  });

  it('only accepts 0.75/1/1.25 speeds, defaulting to 1', () => {
    expect(setSpeed(initialPlayerState, 0.75).speed).toBe(0.75);
    expect(setSpeed(initialPlayerState, 1.25).speed).toBe(1.25);
    expect(setSpeed(initialPlayerState, 2).speed).toBe(1);
    expect(setSpeed(initialPlayerState, Number.NaN).speed).toBe(1);
  });

  it('toggles subtitles and resets keeping speed/subtitle prefs', () => {
    const off = toggleSubtitles(initialPlayerState);
    expect(off.subtitlesVisible).toBe(false);
    expect(toggleSubtitles(off).subtitlesVisible).toBe(true);
    const reset = resetPlayer({ segmentIndex: 3, speed: 1.25, subtitlesVisible: false, playing: true });
    expect(reset).toEqual({ segmentIndex: 0, speed: 1.25, subtitlesVisible: false, playing: false });
  });

  it('scores comprehension answers locally', () => {
    const questions = [
      { id: 'q1', correctOptionId: 'b' },
      { id: 'q2', correctOptionId: 'c' },
    ];
    expect(scoreAnswers(questions, { q1: 'b', q2: 'a' })).toEqual({
      correct: 1, total: 2, perQuestion: { q1: true, q2: false },
    });
    expect(scoreAnswers(questions, {}).correct).toBe(0);
  });

  it('bundled content: 3 exercises with fa/en segments and valid answers', () => {
    expect(LISTENING_EXERCISES).toHaveLength(3);
    for (const exercise of LISTENING_EXERCISES) {
      expect(exercise.segments.length).toBeGreaterThan(2);
      for (const segment of exercise.segments) {
        expect(segment.en.length).toBeGreaterThan(0);
        expect(segment.fa.length).toBeGreaterThan(0);
      }
      for (const q of exercise.questions) {
        expect(q.options.some((o) => o.id === q.correctOptionId)).toBe(true);
        expect(q.explanationFa.length).toBeGreaterThan(0);
      }
    }
  });
});
