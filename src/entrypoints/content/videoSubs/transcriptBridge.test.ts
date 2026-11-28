import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { fetchTranscriptText } from './transcriptBridge';
import { BT_FETCH_REQ, BT_FETCH_RES } from './bridgeProtocol';
import { TranscriptTimeoutError } from './site';

/** Play the MAIN-world bridge: answer each request with the given reply. */
function answerWith(reply: Record<string, unknown>): () => void {
  const onMessage = (e: MessageEvent) => {
    const d = e.data as { source?: string; id?: string };
    if (d?.source !== BT_FETCH_REQ) return;
    window.postMessage({ source: BT_FETCH_RES, id: d.id, body: '', ...reply }, '*');
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

describe('fetchTranscriptText', () => {
  let stop: () => void = () => {};
  beforeEach(() => { stop = () => {}; });
  afterEach(() => stop());

  it('resolves with the body', async () => {
    stop = answerWith({ body: '{"events":[]}' });
    await expect(fetchTranscriptText('en')).resolves.toBe('{"events":[]}');
  });

  it('tells a timeout apart from other failures', async () => {
    stop = answerWith({ error: 'timeout', timeout: true });
    await expect(fetchTranscriptText('en')).rejects.toBeInstanceOf(TranscriptTimeoutError);
  });

  it('passes any other failure on as it is', async () => {
    stop = answerWith({ error: 'no caption track for lang en' });
    const err = await fetchTranscriptText('en').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(TranscriptTimeoutError);
  });

  it('counts a bridge that never answers as a timeout', async () => {
    await expect(fetchTranscriptText('en', {}, 20)).rejects.toBeInstanceOf(TranscriptTimeoutError);
  });
});
