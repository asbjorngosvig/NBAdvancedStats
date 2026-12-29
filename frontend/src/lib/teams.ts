// One colour per team, picked to be visible on both the dark and the light background.
const COLORS: Record<string, string> = {
  ATL: "#e03a3e", BOS: "#0b9a4a", BKN: "#8b9096", CHA: "#1d8ca0", CHI: "#ce1141", CLE: "#a8325a", DAL: "#2a78c8",
  DEN: "#e0a526", DET: "#d3344b", GSW: "#d9a400", HOU: "#d62f4b", IND: "#e6b01e", LAC: "#c8102e", LAL: "#8a4fc0",
  MEM: "#5d8ac0", MIA: "#b8234b", MIL: "#2f8f4e", MIN: "#3f7fb5", NOP: "#b4975a", NYK: "#f58426", OKC: "#1f8fd6",
  ORL: "#1587d0", PHI: "#2f77c9", PHX: "#e5622b", POR: "#e03a3e", SAC: "#7a50a8", SAS: "#9aa3aa", TOR: "#ce1141",
  UTA: "#7b5ca8", WAS: "#d5394f",
}
/** Whether there is a drawing in `public/logos/`, which is so for every team of today. */
export const hasLogo = (team: string | null | undefined): team is string => !!team && Object.hasOwn(COLORS, team)
// Change the version when replacing artwork so returning visitors get the updated badges immediately.
export const logoUrl = (team: string) => `/logos/${team}.svg?v=2`
export const teamColor = (team: string | null | undefined) => COLORS[team ?? ""] ?? "var(--bar)"

/** "Portland Trail Blazers" as its city and its nickname. */
export const teamName = (name: string | null | undefined): [city: string, nickname: string] => {
  const [, city, nickname] = name?.match(/^(.+?) (Trail Blazers|\S+)$/) ?? ["", "", name ?? ""]
  return [city, nickname]
}
