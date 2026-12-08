/**
 * The language rule every model call carries (UX_PRINCIPLES, Language): American English until there is a locale setting.
 * The owner's own words, and words copied from their site, keep their spelling.
 */
export const LANGUAGE_RULE =
  "Write in American English (color, center, gray, organize, favorite, catalog, traveling). Keep the owner's own words, and words copied from their site, exactly as they wrote them.";

/** The system prompt with the language rule added once at the end. */
export const withLanguage = (system: string) => (system.includes(LANGUAGE_RULE) ? system : `${system}\n\n${LANGUAGE_RULE}`);
