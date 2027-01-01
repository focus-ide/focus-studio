/** A reference to board items in a message: [board: <what> #id #id] - "board" as the language of the chat had it then
 *  (board.refWord: both words are here), <what> for the person (kind and text), the ids for the agents and for the chip. */
export const REF = /\[(?:board|доска): ([^[\]#\n]*?)((?:[\s,]*#[\w-]+)+)\s*\]/gi; // i18n-ignore: the word in both languages
/** Words with what their references say in the place of these: картинка «cat.png». */ // i18n-ignore: as a Russian chat has it
export const refsRead = (text: string) => text.replace(REF, (all, what: string) => what.trim() || all);
