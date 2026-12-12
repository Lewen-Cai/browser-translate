import { backgroundMessages, cardMessages, subtitleMessages } from './catalogs';
import type { Locale } from './localeInfo';

// Keep lookups type-checked against the actual catalog shipped to each script.
export function cardT(key: keyof typeof cardMessages.en, locale: Locale): string {
  return cardMessages[locale][key];
}

export function subtitleT(key: keyof typeof subtitleMessages.en, locale: Locale): string {
  return subtitleMessages[locale][key];
}

export function backgroundT(key: keyof typeof backgroundMessages.en, locale: Locale): string {
  return backgroundMessages[locale][key];
}
