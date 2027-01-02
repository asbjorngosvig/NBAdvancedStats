const LETTERS: Record<string, string> = { đ: "d", ø: "o", ł: "l", ı: "i" } // these are not a letter with an accent

/** Lower case without accents and punctuation, to compare names: "Dončić" is "doncic". */
export const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[đøłı]/g, (c) => LETTERS[c]).replace(/[^a-z0-9 ]/g, "")
