/** True when the text ends like a finished sentence; speech recognition adds the punctuation. */
export const endsSentence = (text: string): boolean => /[.?!？…।]["')\s]*$/.test(text);
