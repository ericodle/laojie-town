import { describe, expect, it } from 'vitest';
import { renderCharacter } from '../src/art/character.ts';
import { REST } from '../src/shared/gesture.ts';
import { cleanLook, DEFAULT_LOOK, SLOTS, type Look, type Slot } from '../src/shared/look.ts';

const draw = (look: Look) => [0, 1, 2].map((f) => renderCharacter(look, REST, f).data.join()).join('|');

describe('accessories', () => {
  for (const slot of ['hat', 'ears', 'glasses', 'neck', 'held', 'back'] as Slot[]) {
    it(`every choice of ${slot} looks different`, () => {
      const seen = SLOTS[slot].map((v) => draw({ ...DEFAULT_LOOK, [slot]: v }));
      expect(new Set(seen).size).toBe(SLOTS[slot].length);
    });
  }
  it('characters saved before earrings existed still load', () => {
    const { ears: _e, earColor: _c, glassesColor: _g, ...old } = { ...DEFAULT_LOOK, hat: 'cap' as const };
    expect(cleanLook(old)).toEqual({ ...DEFAULT_LOOK, hat: 'cap' });
  });
});
