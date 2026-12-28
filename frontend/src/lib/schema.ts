/** The vocabulary of the data for search engines. Only a name, nothing is loaded from there. */
export const schemaContext = "https://schema.org"

/** Data as the text of a script, which a name in it cannot end. */
export const schemaText = (data: object) => JSON.stringify(data).replace(/[<>&]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`)
