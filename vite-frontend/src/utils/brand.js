/*
 * Business branding. Only the two brand colours are set here; hover, tint and text shades
 * are derived from them in styles/tokens.css.
 */

const HEX = /^#([\da-f]{3}|[\da-f]{6})$/i;
const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#15151f';

/** WCAG relative luminance of a hex colour, or null when it is not one. */
export function luminance(hex) {
  if (!HEX.test(hex || '')) return null;
  const digits = hex.length === 4 ? [...hex.slice(1)].map((digit) => digit + digit).join('') : hex.slice(1);
  const [red, green, blue] = [0, 2, 4].map((start) => {
    const channel = parseInt(digits.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio (1–21) between two hex colours; anything else counts as black. */
export function contrast(first, second) {
  const [dark, light] = [luminance(first) ?? 0, luminance(second) ?? 0].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

/** Text colour that stays readable on `background`; white is preferred when both work. */
export function readableOn(background) {
  if (luminance(background) === null) return LIGHT_TEXT;
  const white = contrast(background, LIGHT_TEXT);
  return white >= 4.5 || white >= contrast(background, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
}

/** CSS variables for a business's colours, or undefined to keep the Veylora palette. */
export function brandVars(appearance) {
  if (!appearance?.primaryColor) return undefined;
  return {
    '--brand': appearance.primaryColor,
    '--brand-contrast': readableOn(appearance.primaryColor),
    ...(appearance.accentColor ? { '--accent': appearance.accentColor } : {})
  };
}
