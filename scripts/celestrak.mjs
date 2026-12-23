// What we take from CelesTrak. Used by the refresh Worker, which downloads it, and by fetch-data.mjs.
const GP = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=csv&';
export const CELESTRAK_FILES = {
  'gp-active.csv': GP + 'GROUP=active',
  'gp-deb.csv': GP + 'NAME=DEB',
  'gp-rb.csv': GP + 'NAME=R/B',
  'gp-cosmos.csv': GP + 'NAME=COSMOS',
  'gp-vanguard.csv': GP + 'NAME=VANGUARD',
  'celestrak-satcat.csv': 'https://celestrak.org/pub/satcat.csv',
};
