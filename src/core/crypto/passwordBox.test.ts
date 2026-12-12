import { describe, it, expect } from 'vitest';
import { isPasswordBox, lockText, randomPassword, unlockText } from './passwordBox';

describe('password box', () => {
  it('gives the text back to the right password only', async () => {
    const box = await lockText('sk-secret 密钥', 'a');
    expect(JSON.stringify(box)).not.toContain('sk-secret');
    expect(await unlockText(box, 'a')).toBe('sk-secret 密钥');
    expect(await unlockText(box, 'b')).toBeNull();
    expect(await unlockText(box, '')).toBeNull();
  });

  it('never locks the same text the same way twice', async () => {
    const [a, b] = await Promise.all([lockText('x', 'p'), lockText('x', 'p')]);
    expect(a.salt).not.toBe(b.salt);
    expect(a.data).not.toBe(b.data);
  });

  it('notices altered data', async () => {
    const box = await lockText('text', 'p');
    const flipped = (box.data[0] === 'A' ? 'B' : 'A') + box.data.slice(1);
    expect(await unlockText({ ...box, data: flipped }, 'p')).toBeNull();
    expect(await unlockText({ ...box, data: '%%%' }, 'p')).toBeNull();
  });

  it('does not mind capitals, spaces or missing hyphens', async () => {
    const box = await lockText('text', 'k7wm2-abcde');
    expect(await unlockText(box, ' K7WM2 ABCDE ')).toBe('text');
    expect(await unlockText(box, 'k7wm2abcde')).toBe('text');
    expect(await unlockText(box, 'k7wm2-abcdf')).toBeNull();
  });

  it('refuses a box that is not one, or that asks for endless work', async () => {
    const box = await lockText('text', 'p');
    expect(isPasswordBox(JSON.parse(JSON.stringify(box)))).toBe(true);
    expect(isPasswordBox({ ...box, iterations: 1e12 })).toBe(false);
    expect(isPasswordBox({ ...box, iv: 3 })).toBe(false);
    expect(isPasswordBox({ ...box, kdf: 'none' })).toBe(false);
    expect(isPasswordBox(null)).toBe(false);
  });

  it('makes a different random password each time', () => {
    expect(randomPassword()).toMatch(/^([a-km-np-z2-9]{5}-){3}[a-km-np-z2-9]{5}$/);
    expect(new Set(Array.from({ length: 50 }, randomPassword)).size).toBe(50);
  });
});
