import { describe, expect, it } from 'vitest';
import { cabinetPlateText, cabinetPromptSuffix } from '../../src/world/recordDisplay';

describe('cabinet record display text', () => {
  it('words the plate with and without the challenge star', () => {
    expect(cabinetPlateText(74, false)).toBe("TODAY'S BEST 74");
    expect(cabinetPlateText(74, true)).toBe("★ TODAY'S BEST 74");
  });

  it('builds the prompt suffix from the record and the live challenge', () => {
    const challenge = { machineId: 'snake' as const, targetScore: 90, awarded: false };
    expect(cabinetPromptSuffix(74, challenge, 'snake')).toBe(" · Today's Best 74 · ★ Challenge 90");
    expect(cabinetPromptSuffix(74, challenge, 'pong_blitz')).toBe(" · Today's Best 74");
    expect(cabinetPromptSuffix(74, { ...challenge, awarded: true }, 'snake')).toBe(" · Today's Best 74");
    expect(cabinetPromptSuffix(74, null, 'snake')).toBe(" · Today's Best 74");
    expect(cabinetPromptSuffix(undefined, null, 'snake')).toBe('');
  });
});
