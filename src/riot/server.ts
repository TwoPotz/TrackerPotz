/** Cities that Riot writes without spaces or accents, or by a name few players would recognize. */
const CITIES: Record<string, string> = {
  mexico: 'Mexico City', mexicocity: 'Mexico City', bogota: 'Bogotá', saopaulo: 'São Paulo', buenosaires: 'Buenos Aires',
  ashburn: 'N. Virginia', norcal: 'N. California', hongkong: 'Hong Kong', capetown: 'Cape Town',
};
/** Event servers, named after what they are for and not after a place. */
const NOT_PLACES = ['offline', 'cmob', 'tournament'];

/**
 * City of a game server, from IDs such as `aresriot.aws-mia1-prod.latam-gp-miami-1`.
 * Undefined if the ID doesn't name one, rather than showing something that isn't a place.
 */
export function serverCity(podId: unknown): string | undefined {
  const slug = /-gp-([a-z]{3,})(?:-|$)/.exec(String(podId ?? '').toLowerCase())?.[1];
  if (!slug || NOT_PLACES.includes(slug)) return undefined;
  return CITIES[slug] ?? slug[0].toUpperCase() + slug.slice(1);
}
