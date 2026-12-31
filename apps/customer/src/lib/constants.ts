import type { Point } from './geo';

/** Campus reference points (used for the location picker and as a distance fallback). */
export const campuses = [
  { id: 'atc', name: 'Arusha Technical College', lat: -3.3818, lng: 36.7237 },
  { id: 'nm-aist', name: 'NM-AIST', lat: -3.3727, lng: 36.7972 },
  { id: 'iaa', name: 'Institute of Accountancy Arusha', lat: -3.3925, lng: 36.7287 },
  { id: 'mmu', name: 'Mount Meru University', lat: -3.3720, lng: 36.7167 },
] as const;
export type CampusId = (typeof campuses)[number]['id'];

export const categories = [
  { name: 'Vyote', icon: 'grid' },
  { name: 'Wali', icon: 'rice' },
  { name: 'Kuku', icon: 'chicken' },
  { name: 'Chips', icon: 'fries' },
  { name: 'Mishkaki', icon: 'skewer' },
  { name: 'Chai', icon: 'tea' },
  { name: 'Soda', icon: 'soda' },
] as const;
export type Category = (typeof categories)[number]['name'];

export const homeCategories = ['Chakula', 'Chips & Kuku', 'Vinywaji', 'Viungo'] as const;
export type HomeCategory = (typeof homeCategories)[number];

/** Restaurant as shown in the UI, derived from the public vendors API. */
export type Restaurant = {
  id: string; slug: string; name: string; cuisine: string; rating: string; ratings: number;
  fee: number; image: string; description: string; zoneId: string; zoneName: string;
  point: Point | null; area: 'Vyuo' | 'Mtaani'; isOpen: boolean;
};
/** Menu item as shown in the UI, derived from the public vendors API. */
export type Item = {
  id: string; restaurant: string; name: string; description: string; price: number;
  group: string; image: string; unavailable: boolean; discount: number;
};

const has = (text: string, words: string[]) => words.some(word => text.includes(word));
export const matchesHomeCategory = (item: Item, category: HomeCategory | null) => {
  if (!category) return true;
  const text = `${item.group} ${item.name}`.toLocaleLowerCase('sw');
  const drinks = ['vinywaji', 'drink', 'beverage', 'soda', 'chai', 'juice', 'juisi', 'maji'];
  const spices = ['viungo', 'spice', 'sauce', 'pilipili'];
  if (category === 'Chips & Kuku') return has(text, ['chips', 'kuku', 'chicken']);
  if (category === 'Vinywaji') return has(item.group.toLocaleLowerCase('sw'), drinks);
  if (category === 'Viungo') return has(item.group.toLocaleLowerCase('sw'), spices);
  return !has(item.group.toLocaleLowerCase('sw'), [...drinks, ...spices]);
};

export const priceOf = (item: { price: number; discount: number }) =>
  item.discount > 0 ? Math.round((item.price * (100 - item.discount)) / 100) : item.price;

/** Rough kitchen preparation time (minutes) used only for distance-based ETA windows. */
export const prepMinutes = 20;

export const timeline = [
  { title: 'Inasubiri', label: 'Oda imepokelewa' },
  { title: 'Imekubaliwa', label: 'Mgahawa umethibitisha oda' },
  { title: 'Inaandaliwa', label: 'Chakula chako kinapikwa' },
  { title: 'Iko tayari', label: 'Inasubiri kuchukuliwa' },
  { title: 'Imechukuliwa', label: 'Msafirishaji amechukua oda' },
  { title: 'Iko njiani', label: 'Msafirishaji anakuja ulipo' },
  { title: 'Imewasili', label: 'Chakula kimefikishwa' },
] as const;
export type PaymentMethod = 'cash' | 'mobile';
export const paymentOptions = [
  { id: 'cash', name: 'Cash on Delivery', detail: 'Lipa pesa taslimu unapopokea' },
  { id: 'mobile', name: 'M-Pesa', detail: 'Mobile Money · hakuna malipo halisi' },
] as const;
export type CartLine = { itemId: string; qty: number };
