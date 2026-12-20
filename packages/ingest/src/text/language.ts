/**
 * Cheap "is this English?" heuristic. No language-detection library: v1 only needs to
 * drop clearly non-English READMEs, and these signals are transparent and testable.
 *
 * 1. Latin-script share: ASCII letters / all letters. Catches Chinese, Russian, etc.
 * 2. Stopword contest: the share of words that are common function words, for English
 *    and for the Latin-script languages most often seen in the corpus (Spanish,
 *    Portuguese, French, German, Italian, Indonesian). The text is English if English
 *    stopwords clear a low floor AND beat every other language.
 *
 * Why a contest rather than a single English threshold: technical READMEs are mostly
 * lists ("FastAPI backend", "Redis cache"), so even pure English can have few function
 * words. A fixed threshold high enough to reject Spanish also rejected those. Comparing
 * against other languages separates them without needing a high floor.
 *
 * Known gaps: very short READMEs skip check 2; a bilingual README is labelled by
 * whichever language has more function words.
 */
export const MIN_LATIN_SHARE = 0.9;
/** English stopwords must be at least this share of words (on top of winning the contest). */
export const MIN_ENGLISH_STOPWORD_SHARE = 0.02;
/** Below this many words the stopword signal is too noisy, so only check 1 applies. */
export const MIN_WORDS_FOR_STOPWORD_CHECK = 40;

// Function words that are frequent in their language and rare in the others.
// Words shared across these languages (a, de, la, en...) are left out of English.
const STOPWORDS = {
  en: [
    'the',
    'and',
    'to',
    'of',
    'in',
    'is',
    'for',
    'with',
    'this',
    'that',
    'it',
    'on',
    'you',
    'are',
    'be',
    'as',
    'can',
    'your',
    'an',
    'by',
    'from',
    'or',
    'will',
    'using',
    'which',
    "it's",
    'we',
    'our',
    'has',
    'have',
    'all',
    'not',
    'into',
    'how',
    'also',
  ],
  es: [
    'el',
    'la',
    'los',
    'las',
    'de',
    'del',
    'que',
    'y',
    'en',
    'un',
    'una',
    'para',
    'con',
    'por',
    'es',
    'se',
    'su',
    'al',
    'lo',
    'como',
    'más',
    'este',
    'esta',
  ],
  pt: [
    'o',
    'os',
    'da',
    'do',
    'das',
    'dos',
    'de',
    'que',
    'e',
    'em',
    'um',
    'uma',
    'para',
    'com',
    'por',
    'não',
    'se',
    'na',
    'no',
    'é',
    'ao',
    'seu',
    'sua',
  ],
  fr: [
    'le',
    'la',
    'les',
    'de',
    'des',
    'du',
    'et',
    'en',
    'un',
    'une',
    'pour',
    'avec',
    'est',
    'dans',
    'sur',
    'que',
    'qui',
    'pas',
    'ce',
  ],
  de: [
    'der',
    'die',
    'das',
    'und',
    'ist',
    'mit',
    'für',
    'ein',
    'eine',
    'zu',
    'den',
    'von',
    'auf',
    'nicht',
    'sich',
    'des',
    'dem',
    'im',
  ],
  it: [
    'il',
    'di',
    'che',
    'e',
    'la',
    'per',
    'un',
    'una',
    'con',
    'del',
    'della',
    'non',
    'sono',
    'è',
    'gli',
  ],
  id: [
    'yang',
    'dan',
    'di',
    'ini',
    'untuk',
    'dengan',
    'dari',
    'ke',
    'dalam',
    'adalah',
    'akan',
    'pada',
    'tidak',
    'itu',
  ],
} as const;

export type StopwordLanguage = keyof typeof STOPWORDS;

const STOPWORD_SETS = Object.fromEntries(
  Object.entries(STOPWORDS).map(([lang, words]) => [lang, new Set<string>(words)]),
) as Record<StopwordLanguage, Set<string>>;

export interface LanguageSignals {
  latinShare: number;
  /** Share of words that are English stopwords. */
  stopwordShare: number;
  /** Highest stopword share among the non-English languages, and which one. */
  otherStopwordShare: number;
  otherLanguage: StopwordLanguage | null;
  wordCount: number;
}

export function languageSignals(text: string): LanguageSignals {
  const letters = text.match(/\p{L}/gu) ?? [];
  const asciiLetters = letters.filter((ch) => /[A-Za-z]/.test(ch)).length;
  const words = text.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  const share = (lang: StopwordLanguage) =>
    words.length === 0 ? 0 : words.filter((w) => STOPWORD_SETS[lang].has(w)).length / words.length;

  let otherStopwordShare = 0;
  let otherLanguage: StopwordLanguage | null = null;
  for (const lang of Object.keys(STOPWORDS) as StopwordLanguage[]) {
    if (lang === 'en') continue;
    const s = share(lang);
    if (s > otherStopwordShare) {
      otherStopwordShare = s;
      otherLanguage = lang;
    }
  }
  
  return {
    latinShare: letters.length === 0 ? 0 : asciiLetters / letters.length,
    stopwordShare: share('en'),
    otherStopwordShare,
    otherLanguage,
    wordCount: words.length,
  };
}

export function looksEnglish(text: string): boolean {
  const s = languageSignals(text);
  if (s.latinShare < MIN_LATIN_SHARE) return false;
  if (s.wordCount < MIN_WORDS_FOR_STOPWORD_CHECK) return true;
  return s.stopwordShare >= MIN_ENGLISH_STOPWORD_SHARE && s.stopwordShare >= s.otherStopwordShare;
}
