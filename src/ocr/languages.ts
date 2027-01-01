export interface Language {
  /** Tesseract's code, also the data file's name. */
  code: string;
  name: string;
  nativeName: string;
  /** Size of the data file in MB, shown before the first download. */
  megabytes: number;
  /** Every letter the language needs, used to test that the PDF fonts cover it. */
  sample: string;
}

/** All of these are covered by the fonts in the PDF, which a unit test checks. */
export const LANGUAGES: readonly Language[] = [
  { code: 'eng', name: 'English', nativeName: 'English', megabytes: 2.8, sample: 'The quick brown fox jumps over the lazy dog 0123456789 “ ” ‘ ’ – — • £ $ € % & § © °' },
  { code: 'nep', name: 'Nepali', nativeName: 'नेपाली', megabytes: 1.5, sample: 'अआइईउऊऋएऐओऔअंअः कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह क्षत्रज्ञ ०१२३४५६७८९ ।॥ ॐ ँ ं ः ् ा ि ी ु ू ृ े ै ो ौ रू ₹' },
  { code: 'hin', name: 'Hindi', nativeName: 'हिन्दी', megabytes: 1.3, sample: 'क़ख़ग़ज़ड़ढ़फ़ ऑ ॉ ॅ ऍ ऽ अआइईउऊऋएऐओऔ ०१२३४५६७८९ ।॥ ₹' },
  { code: 'mar', name: 'Marathi', nativeName: 'मराठी', megabytes: 1.9, sample: 'ळ ऱ ऱ्या ॲ ऑ ॉ ॅ अआइईउऊऋएऐओऔ ०१२३४५६७८९' },
  { code: 'spa', name: 'Spanish', nativeName: 'Español', megabytes: 2.0, sample: 'áéíóúüñÁÉÍÓÚÜÑ¿¡ªº«»' },
  { code: 'fra', name: 'French', nativeName: 'Français', megabytes: 0.7, sample: 'àâæçéèêëîïôœùûüÿÀÂÆÇÉÈÊËÎÏÔŒÙÛÜŸ«»’' },
  { code: 'deu', name: 'German', nativeName: 'Deutsch', megabytes: 1.3, sample: 'äöüßÄÖÜẞ„“‚‘' },
  { code: 'por', name: 'Portuguese', nativeName: 'Português', megabytes: 1.3, sample: 'ãõáéíóúâêôàçÃÕÁÉÍÓÚÂÊÔÀÇªº' },
  { code: 'rus', name: 'Russian', nativeName: 'Русский', megabytes: 2.6, sample: 'абвгдеёжзийклмнопрстуфхцчшщъыьэюяАБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ№«»' },
  { code: 'ind', name: 'Indonesian', nativeName: 'Bahasa Indonesia', megabytes: 1.1, sample: 'abcdefghijklmnopqrstuvwxyz éÉ' },
];

export const languageByCode = (code: string): Language | undefined => LANGUAGES.find((l) => l.code === code);
export const languageNames = (codes: readonly string[]): string => codes.map((c) => languageByCode(c)?.name ?? c).join(' + ');
