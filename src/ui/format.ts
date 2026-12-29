export const QUEUES: Record<string, string> = {
  competitive: 'Competitive', unrated: 'Unrated', swiftplay: 'Swiftplay',
  spikerush: 'Spike Rush', deathmatch: 'Deathmatch', hurm: 'Team Deathmatch', ggteam: 'Escalation',
};
export const fmt = (n: number | null, digits: number, suffix = '') => (n === null ? '—' : n.toFixed(digits) + suffix);
