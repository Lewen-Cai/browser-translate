import { describe, it, expect } from 'vitest';
import { ThinkFilter, stripThinking } from './thinkFilter';

/** Feed the pieces one by one, as a stream would, and join what comes out. */
function stream(pieces: string[]): string {
  const filter = new ThinkFilter();
  return pieces.map((p) => filter.push(p)).join('') + filter.flush();
}

describe('ThinkFilter', () => {
  it('drops a reasoning block at the start, and the blank lines after it', () => {
    expect(stripThinking('<think>\nThe user wants French.\n</think>\n\nBonjour')).toBe('Bonjour');
  });

  it('leaves an answer without one untouched', () => {
    expect(stripThinking('Hello world')).toBe('Hello world');
    expect(stripThinking('  indented')).toBe('  indented');
    expect(stripThinking('')).toBe('');
  });

  it('only counts a block at the very start', () => {
    expect(stripThinking('Use <think> tags</think> here')).toBe('Use <think> tags</think> here');
  });

  it('finds the tags when the stream splits them', () => {
    expect(stream(['<thi', 'nk>reason', 'ing</th', 'ink>', '\n\n', 'Bon', 'jour'])).toBe('Bonjour');
    expect(stream(['\n', '<', 'think>', 'x', '<', '/', 'think>Hi'])).toBe('Hi');
  });

  it('streams the answer as it comes once the block is over', () => {
    const filter = new ThinkFilter();
    expect(filter.push('<think>a</think>')).toBe('');
    expect(filter.push('\nBon')).toBe('Bon');
    expect(filter.push('jour')).toBe('jour');
  });

  it('holds back a possible tag only until it stops looking like one', () => {
    const filter = new ThinkFilter();
    expect(filter.push('<th')).toBe('');
    expect(filter.push('e cat>')).toBe('<the cat>');
  });

  it('gives back held text when the answer ends early', () => {
    expect(stream(['<thi'])).toBe('<thi');
  });

  it('shows nothing of a block that never closes, and says it was cut off', () => {
    const filter = new ThinkFilter();
    expect(filter.push('<think>still thinking when the tokens ran out') + filter.flush()).toBe('');
    expect(filter.unfinished).toBe(true);
    expect(stripThinking('<think>still thinking')).toBeNull();
  });

  it('is not cut off when the block closed, or there was none', () => {
    const closed = new ThinkFilter();
    closed.push('<think>a</think>Hi');
    closed.flush();
    expect(closed.unfinished).toBe(false);
    expect(stripThinking('Hi')).toBe('Hi');
  });
});
