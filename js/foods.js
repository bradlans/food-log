// Saved foods: nutrition kept in foods.json in the data repo, so a food that was
// logged before is filled in right away instead of waiting for a review.
//
// The review writes them (the data repo's tools/review.mjs has a copy of foodKey
// and savable: keep them the same), and so does correcting an entry by hand.

import { complete } from './nutrition.js';

/** "1 Orange", "an orange" and "Orange!" are the same food; "2 oranges" isn't. */
export function foodKey(text) {
  return String(text || '')
    .replace(/[\u00bc-\u00be\u2150-\u215e]/g, (c) => ' ' + c.normalize('NFKD').replace('\u2044', '/'))
    .normalize('NFKD').replace(/[\u0300-\u036f'\u2018\u2019]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/(\d)([./])(?=\d)/g, (m, d, c) => d + (c === '.' ? '\u0001' : '\u0002'))
    .replace(/[^\p{L}\p{N}\u0001\u0002]+/gu, ' ')
    .replace(/\u0001/g, '.').replace(/\u0002/g, '/')
    .trim()
    .replace(/^(?:1|one|an?) (?!\d)/, '')
    .slice(0, 160);
}

// A note like "half portion" or "restaurant" makes the numbers about that one
// meal, not about the food in general.
const ONE_OFF = /\d|\b(half|third|quarter|portions?|servings?|shared?|large|small|big|double|extra|no|without|restaurant|homemade)\b/i;
export const savable = (note) => !ONE_OFF.test(note || '');

/**
 * What we already know about a typed food: your favorite by that name, else the
 * saved one. One without a number for something in focus (saved before sugar was
 * tracked, say) doesn't count, so it's reviewed once more and saved complete.
 */
export function findFood(text, foods, favs) {
  const key = foodKey(text);
  if (!key) return null;
  const fav = favs.find((f) => complete(f.nutrition) && foodKey(f.name) === key);
  if (fav) return { key, name: fav.name, emoji: fav.emoji, nutrition: fav.nutrition, note: null };
  const food = Object.hasOwn(foods, key) ? foods[key] : null;
  return food && complete(food.nutrition) ? { key, ...food } : null;
}
