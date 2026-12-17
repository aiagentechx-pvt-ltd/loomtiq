import type { TextStyle } from 'react-native';

/** The faces the app loads for every family, as the weight a style asks for and the face's name suffix. */
const FACES = [
  { weight: 400, suffix: '400Regular' },
  { weight: 600, suffix: '600SemiBold' },
  { weight: 700, suffix: '700Bold' },
  { weight: 800, suffix: '800ExtraBold' },
  { weight: 900, suffix: '900Black' },
] as const;

const REGULAR_WEIGHT = 400;
const BOLD_WEIGHT = 700;

const LATIN_FAMILY = 'Nunito';

/** The script each language is written in has its own Noto family; any other language is Latin. */
const SCRIPT_FAMILIES: Partial<Record<string, string>> = {
  bn: 'NotoSansBengali',
  hi: 'NotoSansDevanagari',
  ta: 'NotoSansTamil',
  si: 'NotoSansSinhala',
};

function numericWeight(weight: TextStyle['fontWeight']): number {
  if (weight === undefined || weight === 'normal') {
    return REGULAR_WEIGHT;
  }
  if (weight === 'bold') {
    return BOLD_WEIGHT;
  }
  const parsed = Number(weight);
  return Number.isFinite(parsed) ? parsed : REGULAR_WEIGHT;
}

/**
 * The name of the loaded face for a language and a style weight. A weight with no face of its
 * own takes the next lighter one. The names are the ones the `@expo-google-fonts` packages register.
 */
export function fontFamilyFor(localeCode: string, weight: TextStyle['fontWeight']): string {
  const wanted = numericWeight(weight);
  const lighterFaces = FACES.filter((face) => face.weight <= wanted);
  const face = lighterFaces[lighterFaces.length - 1] ?? FACES[0];
  return `${SCRIPT_FAMILIES[localeCode] ?? LATIN_FAMILY}_${face.suffix}`;
}
