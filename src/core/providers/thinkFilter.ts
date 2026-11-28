/**
 * Drops a reasoning block from the start of a model's answer.
 *
 * Most servers hand a reasoning model's thinking back in a separate field
 * (`reasoning_content`), which we never read. Some do not — vLLM started
 * without `--reasoning-parser`, older mlx-lm — and then the thinking arrives
 * in `content` as `<think>…</think>` ahead of the answer, and would end up in
 * the translation. Models that cannot turn thinking off (gpt-oss, the
 * `-Thinking` variants) do this whatever the request says.
 *
 * Only a block at the very start counts: a `<think>` later in the text is the
 * text. Works on a stream, where the tags can be split across chunks.
 */
const OPEN = '<think>';
const CLOSE = '</think>';

export class ThinkFilter {
  private state: 'start' | 'inside' | 'after' | 'pass' = 'start';
  private pending = '';
  private cutOff = false;

  /**
   * The answer ended inside the block: the model ran out of room while still
   * reasoning, and there is no answer to show. Set by flush().
   */
  get unfinished(): boolean {
    return this.cutOff;
  }

  /** Feed the next piece of the answer; returns what may be shown of it. */
  push(text: string): string {
    if (!text) return '';
    if (this.state === 'pass') return text;
    this.pending += text;

    if (this.state === 'start') {
      const head = this.pending.trimStart();
      if (head.length < OPEN.length && OPEN.startsWith(head)) return '';
      if (!head.startsWith(OPEN)) return this.release();
      this.state = 'inside';
      this.pending = head.slice(OPEN.length);
    }

    if (this.state === 'inside') {
      const end = this.pending.indexOf(CLOSE);
      if (end < 0) {
        // Keep just enough to catch a closing tag split across chunks.
        this.pending = this.pending.slice(-(CLOSE.length - 1));
        return '';
      }
      this.state = 'after';
      this.pending = this.pending.slice(end + CLOSE.length);
    }

    // 'after': the blank lines that separate the block from the answer.
    this.pending = this.pending.trimStart();
    return this.pending ? this.release() : '';
  }

  /** The end of the answer: whatever is still held back, if it is text. */
  flush(): string {
    if (this.state === 'start') return this.release();
    if (this.state === 'inside') this.cutOff = true;
    this.pending = '';
    return '';
  }

  private release(): string {
    const out = this.pending;
    this.pending = '';
    this.state = 'pass';
    return out;
  }
}

/** One-shot form, for a whole answer. Null when it ended inside the block. */
export function stripThinking(text: string): string | null {
  const filter = new ThinkFilter();
  const out = filter.push(text) + filter.flush();
  return filter.unfinished ? null : out;
}
