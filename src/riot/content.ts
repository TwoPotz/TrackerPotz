import { http, HttpError } from './http';

export type Role = { name: string; icon: string };
export type Content = {
  /** Maps are keyed by their ID in lower case. `role` is missing if the catalog doesn't know it yet; nothing may depend on it being there. */
  agents: Record<string, { name: string; icon: string; role?: Role }>;
  maps: Record<string, { name: string; image: string }>;
  tiers: Record<number, { name: string; icon: string; color: string }>;
  /** Seasons that use the rank numbering from before Ascendant. */
  preAscendantSeasons: string[];
};

/**
 * Episodes 1 to 4 and the closed beta. They're over and can't change, so listing them saves downloading every season.
 * Source: valorant-api.com/v1/seasons/competitive, seasons whose rank table has Immortal at tier 21.
 */
const PRE_ASCENDANT_SEASONS = [
  '0df5adb9-4dcb-6899-1306-3e9860661dd3', '3f61c772-4560-cd3f-5d3f-a7ab5abda6b3', '0530b9c4-4980-f2ee-df5d-09864cd00542',
  '46ea6166-4573-1128-9cea-60a15640059b', 'fcf2c8f4-4324-e50b-2e23-718e4a3ab046', '97b6e739-44cc-ffa7-49ad-398ba502ceb0',
  'ab57ef51-4e59-da91-cc8d-51a5a2b9b8ff', '52e9749a-429b-7060-99fe-4595426a0cf7', '71c81c67-4fae-ceb1-844c-aab2bb8710fa',
  '2a27e5d2-4d30-c9e2-b15a-93b8909a442c', '4cb622e1-4244-6da3-7276-8daaf1c01be2', 'a16955a5-4ad0-f761-5e9e-389df1c892fb',
  '97b39124-46ce-8b55-8fd1-7cbf7ffe173f', '573f53ac-41a5-3a7d-d9ce-d6a6298e5704', 'd929bc38-4ab6-7da4-94f0-ee84f8ac141e',
  '3e47230a-463c-a301-eb7d-67bb60357d4f', '808202d6-4f2b-a8ff-1feb-b3a0590ad79f',
];
export const EMPTY_CONTENT: Content = { agents: {}, maps: {}, tiers: {}, preAscendantSeasons: PRE_ASCENDANT_SEASONS };

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

const PARTS: Record<string, (data: any) => Partial<Content>> = {
  'agents?isPlayableCharacter=true&language=en-US': (data) => ({
    agents: Object.fromEntries(data.map((a: any) => [a.uuid, {
      name: a.displayName, icon: a.displayIcon,
      ...(a.role?.displayName ? { role: { name: a.role.displayName, icon: a.role.displayIcon ?? '' } } : null),
    }])),
  }),
  'maps?language=en-US': (data) => ({
    maps: Object.fromEntries(data.map((m: any) => [String(m.mapUrl).toLowerCase(), { name: m.displayName, image: m.listViewIcon ?? '' }])),
  }),
  'competitivetiers?language=en-US': (data) => ({
    tiers: Object.fromEntries(data.at(-1).tiers.map((t: any) =>
      [t.tier, { name: titleCase(t.tierName), icon: t.largeIcon ?? '', color: `#${String(t.color).slice(0, 6)}` }])),
  }),
};

const RETRY_MS = [1_000, 3_000, 10_000, 30_000, 60_000];

async function fetchPart(path: string): Promise<Partial<Content>> {
  for (let attempt = 0; ; attempt++) {
    try {
      return PARTS[path]((await http(`https://valorant-api.com/v1/${path}`)).data);
    } catch (e) {
      const permanent = e instanceof HttpError && e.status >= 400 && e.status < 500 && e.status !== 429;
      if (permanent || attempt >= RETRY_MS.length) throw e;
      await new Promise((done) => setTimeout(done, RETRY_MS[attempt]));
    }
  }
}

/** Parts already downloaded, so renewing the session doesn't download the catalog again. */
const parts = new Map<string, Promise<Partial<Content>>>();

/**
 * Public names and icons; these requests carry no credentials.
 * onUpdate gets the catalog as each part arrives. A part that keeps failing stays empty; it only throws if all fail.
 */
export async function loadContent(onUpdate?: (content: Content) => void): Promise<Content> {
  let content = EMPTY_CONTENT;
  const results = await Promise.allSettled(Object.keys(PARTS).map(async (path) => {
    let part = parts.get(path);
    if (!part) {
      part = fetchPart(path);
      parts.set(path, part);
      part.catch(() => parts.delete(path));
    }
    const loaded = await part;
    content = { ...content, ...loaded };
    onUpdate?.(content);
  }));
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length === results.length) throw failed[0].reason;
  return content;
}
