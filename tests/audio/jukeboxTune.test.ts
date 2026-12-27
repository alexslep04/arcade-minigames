import { describe, expect, it } from 'vitest';
import { TUNE_LENGTH_S, TUNE_NOTES, TUNE_VOICES, notesBetween, type TuneNote } from '../../src/audio/jukeboxTune';

const midi = ({ hz }: TuneNote) => 69 + 12 * Math.log2(hz / 440);
const pitchClass = (note: TuneNote) => Math.round(midi(note)) % 12;
const BEAT_S = 60 / 64;
const BAR_S = 4 * BEAT_S;
/** Notes held, not just fading, at `atS` into the tune. */
const heldAt = (atS: number) => TUNE_NOTES.filter((n) => (
  n.atS <= atS && atS < n.atS + n.lengthS - TUNE_VOICES[n.voice].releaseS - 1e-9
));

describe('the jukebox score', () => {
  it('the loop is 56 to 72 seconds and ends on a chord that leads back', () => {
    expect(TUNE_LENGTH_S).toBe(60);
    const chord = (atS: number) => [...new Set(heldAt(atS).filter((n) => n.voice !== 'melody').map(pitchClass))].sort((a, b) => a - b);
    expect(chord(0)).toEqual([0, 4, 5, 9]); // F A C E: home.
    expect(chord(TUNE_LENGTH_S - 0.1)).toEqual([0, 4, 7, 10]); // C E G Bb: its dominant seventh.
  });

  it('notes keep to one scale, below 900 Hz, with never a silent gap over 2 s', () => {
    const fMajor = [0, 2, 4, 5, 7, 9, 10];
    for (const note of TUNE_NOTES) {
      expect(midi(note)).toBeCloseTo(Math.round(midi(note)), 6);
      expect(fMajor).toContain(pitchClass(note));
      expect(note.hz).toBeLessThan(900);
    }
    expect(TUNE_NOTES.map((n) => n.atS)).toEqual(TUNE_NOTES.map((n) => n.atS).sort((a, b) => a - b));
    // No gap at all, in fact: some pad note is held at every moment.
    for (let atS = 0; atS < TUNE_LENGTH_S; atS += 0.1) {
      expect(heldAt(atS).some((n) => n.voice === 'pad')).toBe(true);
    }
  });

  it('is calm: three-note chords a bar or longer, chord notes on strong beats, soft attacks, no wide leaps', () => {
    expect(TUNE_VOICES.melody.attackS).toBeGreaterThanOrEqual(0.05);
    expect(TUNE_VOICES.pad.attackS).toBeGreaterThanOrEqual(0.4);
    const melody = TUNE_NOTES.filter((n) => n.voice === 'melody');
    const pads = TUNE_NOTES.filter((n) => n.voice === 'pad');
    for (const pad of pads) expect(pad.lengthS - TUNE_VOICES.pad.releaseS).toBeGreaterThanOrEqual(BAR_S);
    for (let bar = 0; bar < 16; bar++) {
      expect(heldAt(bar * BAR_S).filter((n) => n.voice === 'pad')).toHaveLength(3);
    }
    for (const note of melody) {
      if ((note.atS / BEAT_S) % 2 !== 0) continue;
      const chord = heldAt(note.atS).filter((n) => n.voice !== 'melody').map(pitchClass);
      expect(chord).toContain(pitchClass(note));
    }
    melody.forEach((note, i) => {
      expect(Math.abs(midi(note) - midi(melody.at(i - 1)!))).toBeLessThanOrEqual(7.01);
    });
    // Never the same note as the pad, which could cancel it out.
    expect(Math.min(...melody.map((n) => n.hz))).toBeGreaterThan(Math.max(...pads.map((n) => n.hz)));
  });

  it('chords change without a gap, a rub or a click', () => {
    const { pad, bass } = TUNE_VOICES;
    // Each release fades, and lasts through the next chord's attack but hardly longer.
    for (const { attackS, releaseS } of [pad, bass]) {
      expect(releaseS).toBeGreaterThan(attackS);
      expect(releaseS - attackS).toBeLessThanOrEqual(0.2);
    }
    expect([pad.releaseS, bass.releaseS]).toEqual([0.9, 0.3]);
    // The three-note chord's loudness, in full notes.
    const padAt = (atS: number) => notesBetween(atS - TUNE_LENGTH_S, atS).filter((n) => n.voice === 'pad')
      .map((n) => Math.max(0, Math.min(1, (atS - n.startsAtS) / pad.attackS, (n.startsAtS + n.lengthS - atS) / pad.releaseS)))
      .reduce((sum, part) => sum + part, 0);
    for (let atS = TUNE_LENGTH_S; atS < 2 * TUNE_LENGTH_S; atS += 0.05) {
      expect(padAt(atS), `${atS}`).toBeGreaterThan(2.9);
      expect(padAt(atS), `${atS}`).toBeLessThan(3.4);
    }
  });

  it("notesBetween covers the loop's seam with nothing missing or doubled", () => {
    const key = (n: { startsAtS: number; hz: number }) => `${n.startsAtS}:${n.hz}`;
    const whole = notesBetween(0, 3 * TUNE_LENGTH_S);
    expect(whole).toHaveLength(3 * TUNE_NOTES.length);
    expect(new Set(whole.map(key)).size).toBe(whole.length);
    expect(whole[TUNE_NOTES.length]).toEqual({ ...TUNE_NOTES[0], startsAtS: TUNE_LENGTH_S });

    const pieces = [];
    for (let i = 0; i < 1800; i++) pieces.push(...notesBetween(i / 10, (i + 1) / 10));
    expect(pieces.map(key)).toEqual(whole.map(key));
    // The end is left out and the start is not.
    expect(notesBetween(59, 60).every((n) => n.startsAtS < 60)).toBe(true);
    expect(notesBetween(60, 60.01).map((n) => n.startsAtS)).toEqual(TUNE_NOTES.filter((n) => n.atS === 0).map(() => 60));
    expect(notesBetween(5, 5)).toEqual([]);
  });
});
