/** The card with the average of a player, or with one game. Not in `card.ts`, which holds the credits of all the photos. */
export const cardAddress = (id: number | string, game?: string) => `/players/${id}/card${game ? `?game=${encodeURIComponent(game)}` : ""}`
