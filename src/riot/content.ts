import { http } from './http';

export type Content = {
  agents: Record<string, { name: string; icon: string }>;
  maps: Record<string, { name: string; image: string }>;
  tiers: Record<number, { name: string; icon: string; color: string }>;
  /** Temporadas con la numeración de rangos anterior a Ascendant. */
  preAscendantSeasons: string[];
};
export const EMPTY_CONTENT: Content = { agents: {}, maps: {}, tiers: {}, preAscendantSeasons: [] };

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Nombres e iconos públicos; esta petición no lleva credenciales. */
export async function loadContent(): Promise<Content> {
  const base = 'https://valorant-api.com/v1';
  const [agents, maps, tiers, seasons] = await Promise.all([
    http(`${base}/agents?isPlayableCharacter=true&language=en-US`),
    http(`${base}/maps?language=en-US`),
    http(`${base}/competitivetiers?language=en-US`),
    http(`${base}/seasons/competitive`),
  ]);
  const oldTables = tiers.data
    .filter((t: any) => t.tiers.find((x: any) => x.tier === 21)?.tierName.startsWith('IMMORTAL'))
    .map((t: any) => t.uuid);
  return {
    agents: Object.fromEntries(agents.data.map((a: any) => [a.uuid, { name: a.displayName, icon: a.displayIcon }])),
    maps: Object.fromEntries(maps.data.map((m: any) => [m.mapUrl, { name: m.displayName, image: m.listViewIcon ?? '' }])),
    tiers: Object.fromEntries(tiers.data.at(-1).tiers.map((t: any) =>
      [t.tier, { name: titleCase(t.tierName), icon: t.largeIcon ?? '', color: `#${String(t.color).slice(0, 6)}` }])),
    preAscendantSeasons: seasons.data
      .filter((x: any) => oldTables.includes(x.competitiveTiersUuid))
      .map((x: any) => x.seasonUuid),
  };
}
