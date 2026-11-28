/**
 * Which audio track of a YouTube video is the original.
 *
 * A dubbed video has one audio track per language, and the player makes the
 * viewer's own language the default — so the default track says nothing about
 * what the video was made in. Each audio format carries `xtags`, a base64url
 * protobuf of key/value pairs, and those say it outright: `acont` is
 * `original` for the creator's audio and `dubbed` for the rest, and `lang` is
 * the track's language.
 */

interface AdaptiveFormat {
  audioTrack?: { id?: string };
  xtags?: string;
}

/** Decode base64url into bytes; null when it is not valid base64. */
function decodeBase64Url(input: string): Uint8Array | null {
  try {
    const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/**
 * The length-delimited fields of one protobuf message, by field number. Other
 * wire types are skipped. Returns null on anything malformed.
 */
function readMessage(bytes: Uint8Array): Array<[number, Uint8Array]> | null {
  const fields: Array<[number, Uint8Array]> = [];
  let i = 0;
  const varint = (): number | null => {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      if (i >= bytes.length) return null;
      const b = bytes[i++]!;
      value += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return value;
    }
    return null;
  };
  while (i < bytes.length) {
    const tag = varint();
    if (tag === null) return null;
    const wire = tag & 7;
    if (wire === 2) {
      const len = varint();
      if (len === null || i + len > bytes.length) return null;
      fields.push([tag >>> 3, bytes.subarray(i, i + len)]);
      i += len;
    } else if (wire === 0) {
      if (varint() === null) return null;
    } else if (wire === 5) {
      i += 4;
    } else if (wire === 1) {
      i += 8;
    } else {
      return null;
    }
  }
  return i === bytes.length ? fields : null;
}

/** `xtags` as a plain map: `{ acont: 'original', lang: 'en-US', ... }`. */
export function parseXtags(xtags: string): Record<string, string> {
  const out: Record<string, string> = {};
  const bytes = decodeBase64Url(xtags);
  if (!bytes) return out;
  const text = new TextDecoder();
  for (const [field, entry] of readMessage(bytes) ?? []) {
    if (field !== 1) continue;
    let key: string | undefined;
    let value: string | undefined;
    for (const [f, data] of readMessage(entry) ?? []) {
      if (f === 1) key = text.decode(data);
      else if (f === 2) value = text.decode(data);
    }
    if (key !== undefined && value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * The language of the video's original audio, when the video has more than
 * one audio track and says which is the original. Null otherwise — a video with
 * a single audio track has no audio-track data at all.
 */
export function originalAudioLanguage(formats: unknown): string | null {
  if (!Array.isArray(formats)) return null;
  for (const format of formats as AdaptiveFormat[]) {
    if (!format?.audioTrack || typeof format.xtags !== 'string') continue;
    const tags = parseXtags(format.xtags);
    if (tags.acont === 'original' && tags.lang) return tags.lang;
  }
  return null;
}
