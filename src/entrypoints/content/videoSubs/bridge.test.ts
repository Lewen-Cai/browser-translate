import { afterEach, expect, it, vi } from 'vitest';
import { BT_REQ, BT_RES, type CaptionsResponse } from './bridgeProtocol';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it('takes a stream for live only while it is on air, not its replay', async () => {
  let main = () => {};
  vi.stubGlobal('defineContentScript', (script: { main: () => void }) => { main = script.main; });
  await import('../../youtube-bridge.content');
  main();
  const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {});

  const ask = (videoDetails: object): CaptionsResponse => {
    document.body.innerHTML = '<div id="movie_player"></div>';
    Object.assign(document.getElementById('movie_player')!, {
      getPlayerResponse: () => ({
        videoDetails,
        captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'u', languageCode: 'en' }] } },
      }),
    });
    post.mockClear();
    window.dispatchEvent(new MessageEvent('message', { data: { source: BT_REQ }, source: window }));
    return post.mock.calls[0]![0] as CaptionsResponse;
  };

  expect(ask({ isLive: true, isLiveContent: true }).isLive).toBe(true);
  const replay = ask({ isLiveContent: true });
  expect(replay.source).toBe(BT_RES);
  expect(replay.isLive).toBe(false);
  expect(replay.tracks).toHaveLength(1);
});
