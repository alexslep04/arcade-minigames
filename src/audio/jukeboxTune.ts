/**
 * The jukeboxes' tune as a score: data and arithmetic only, no Web Audio. Its
 * place comes from the clock it is asked about, so every reader is in step.
 */

export interface TuneNote {
  atS: number;
  /** From the start to silence, the fade included. */
  lengthS: number;
  hz: number;
  voice: 'pad' | 'melody' | 'bass';
  /** Peak, as a share of the whole tune's loudness. */
  level: number;
}

interface VoiceShape {
  wave: OscillatorType;
  level: number;
  attackS: number;
  releaseS: number;
  /** What is left of the peak when the release starts. */
  sustain: number;
}

/** Pad and bass releases just outlast the next chord's attack: no gap, and little rub between the two chords. */
export const TUNE_VOICES: Readonly<Record<TuneNote['voice'], VoiceShape>> = {
  pad: { wave: 'triangle', level: 0.15, attackS: 0.8, releaseS: 0.9, sustain: 1 },
  melody: { wave: 'sine', level: 0.27, attackS: 0.08, releaseS: 0.6, sustain: 0.35 },
  bass: { wave: 'triangle', level: 0.19, attackS: 0.15, releaseS: 0.3, sustain: 0.5 },
};

/** Semitones above C of the F major scale, the only notes the tune can use. */
const F_MAJOR = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, Bb: 10 } as const;
type Pitch = `${keyof typeof F_MAJOR}${2 | 3 | 4 | 5}`;

interface Bar {
  bass: Pitch;
  pad: readonly Pitch[];
  /** [beat from 1, pitch, beats held] */
  melody: readonly (readonly [number, Pitch, number])[];
}

const BEATS_PER_MINUTE = 64;
const BEAT_S = 60 / BEATS_PER_MINUTE;
const BAR_S = 4 * BEAT_S;

// Close voicings over the root in the bass, a step or a third from each other.
const F_MAJ7 = { bass: 'F2', pad: ['A3', 'C4', 'E4'] } as const;
const G_MIN7 = { bass: 'G2', pad: ['Bb3', 'D4', 'F4'] } as const;
const A_MIN7 = { bass: 'A2', pad: ['G3', 'C4', 'E4'] } as const;
const BB_MAJ7 = { bass: 'Bb2', pad: ['A3', 'D4', 'F4'] } as const;
const C_7 = { bass: 'C3', pad: ['G3', 'Bb3', 'E4'] } as const;
const D_MIN7 = { bass: 'D3', pad: ['A3', 'C4', 'F4'] } as const;

/** The melody keeps to chord notes on beats 1 and 3, and above every pad note. */
const BARS: readonly Bar[] = [
  { ...F_MAJ7, melody: [[1, 'C5', 2], [3, 'A4', 2]] },
  { ...D_MIN7, melody: [[1, 'D5', 3], [4, 'C5', 1]] },
  { ...BB_MAJ7, melody: [[1, 'A4', 2], [3, 'D5', 2]] },
  { ...C_7, melody: [[1, 'C5', 2], [3, 'G4', 2]] },

  { ...F_MAJ7, melody: [[1, 'A4', 2], [3, 'C5', 2]] },
  { ...A_MIN7, melody: [[1, 'E5', 3]] },
  { ...BB_MAJ7, melody: [[1, 'D5', 2], [3, 'A4', 2]] },
  { ...C_7, melody: [[1, 'G4', 2], [3, 'C5', 2]] },

  { ...D_MIN7, melody: [[1, 'F5', 3], [4, 'E5', 1]] },
  { ...A_MIN7, melody: [[1, 'C5', 2], [3, 'A4', 2]] },
  { ...BB_MAJ7, melody: [[1, 'D5', 3], [4, 'C5', 1]] },
  { ...F_MAJ7, melody: [[1, 'A4', 4]] },

  { ...G_MIN7, melody: [[1, 'D5', 2], [3, 'Bb4', 2]] },
  { ...A_MIN7, melody: [[1, 'C5', 3]] },
  { ...BB_MAJ7, melody: [[1, 'A4', 2], [3, 'D5', 2]] },
  { ...C_7, melody: [[1, 'G4', 2], [3, 'Bb4', 2]] },
];

export const TUNE_LENGTH_S = BARS.length * BAR_S;

function hzOf(pitch: Pitch): number {
  const semitone = F_MAJOR[pitch.slice(0, -1) as keyof typeof F_MAJOR];
  const midi = 12 * (Number(pitch.slice(-1)) + 1) + semitone;
  return 440 * 2 ** ((midi - 69) / 12);
}

/** A note held for `heldS`, its release ringing on over what follows. */
function note(voice: TuneNote['voice'], pitch: Pitch, atS: number, heldS: number): TuneNote {
  const { level, releaseS } = TUNE_VOICES[voice];
  return { atS, lengthS: heldS + releaseS, hz: hzOf(pitch), voice, level };
}

function writeScore(): TuneNote[] {
  const notes = BARS.flatMap(({ bass, pad, melody }, bar) => {
    const atS = bar * BAR_S;
    // A pad note the next chord shares is held on, not struck again.
    const struck = pad.filter((pitch) => !BARS[bar - 1]?.pad.includes(pitch));
    return [
      note('bass', bass, atS, BAR_S),
      ...struck.map((pitch) => {
        let bars = 1;
        while (BARS[bar + bars]?.pad.includes(pitch)) bars++;
        return note('pad', pitch, atS, bars * BAR_S);
      }),
      ...melody.map(([beat, pitch, beats]) => note('melody', pitch, atS + (beat - 1) * BEAT_S, beats * BEAT_S)),
    ];
  });
  return notes.sort((a, b) => a.atS - b.atS);
}

export const TUNE_NOTES: readonly TuneNote[] = writeScore();

/** Notes starting in [fromS, toS) of a clock that loops the tune for ever, with absolute start times. */
export function notesBetween(fromS: number, toS: number): (TuneNote & { startsAtS: number })[] {
  const found: (TuneNote & { startsAtS: number })[] = [];
  for (let loopS = Math.floor(fromS / TUNE_LENGTH_S) * TUNE_LENGTH_S; loopS < toS; loopS += TUNE_LENGTH_S) {
    for (const tuneNote of TUNE_NOTES) {
      const startsAtS = loopS + tuneNote.atS;
      if (startsAtS >= fromS && startsAtS < toS) found.push({ ...tuneNote, startsAtS });
    }
  }
  return found;
}
