/**
 * Wins or losses in a row, counting back from the newest match: 3 is three wins, -2 two losses.
 * `details` comes newest first, as in Riot's match history. A draw ends the streak.
 */
export function streakOf(details: any[], puuid: string): number {
  let streak = 0;
  for (const d of details) {
    const team = d?.players?.find((p: any) => p.subject === puuid)?.teamId;
    const won = d?.teams?.find((t: any) => t.teamId === team)?.won === true;
    const lost = !won && d?.teams?.some((t: any) => t.teamId !== team && t.won === true);
    if (won && streak >= 0) streak++;
    else if (lost && streak <= 0) streak--;
    else break;
  }
  return streak;
}
