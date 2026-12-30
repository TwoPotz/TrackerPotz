import { describe, expect, it } from 'vitest';
import { parseCore, parsePregame } from '../src/riot/live';
import { serverCity } from '../src/riot/server';
import { matchLine } from '../src/ui/format';

describe('match server', () => {
  it('reads the city from every known form of the ID', () => {
    const cities = {
      'aresriot.aws-mia1-prod.latam-gp-miami-1': 'Miami',
      'aresriot.mia1.latam-gp-miami-1': 'Miami',
      'aresriot.mtl-tmx-mex1-1.latam-gp-mexicocity-1': 'Mexico City',
      'aresriot.aws-qro1-prod.latam-gp-mexico-1': 'Mexico City',
      'aresriot.aws-rclusterprod-bog1-1.latam-gp-bogota-1': 'Bogotá',
      'aresriot.mtl-ctl-scl2-2.latam-gp-santiago-1': 'Santiago',
      'aresriot.aws-sae1-prod.br-gp-saopaulo-1': 'São Paulo',
      'aresriot.aws-use1-prod.na-gp-ashburn-1': 'N. Virginia',
      'aresriot.aws-rclusterprod-euw3-1.eu-gp-paris-awsedge-1': 'Paris',
    };
    for (const [id, city] of Object.entries(cities)) expect(serverCity(id), id).toBe(city);
  });
  it('says nothing if the ID names no place', () => {
    for (const id of [undefined, null, '', 'fake', 'aresriot.aws-rclusterprod-euc1-1.ext1-gp-eu1',
      'arestencent.qcloud-tj1.alpha1-gp-2', 'aresriot.aws-usw2-prod.tournament-gp-offline-3']) {
      expect(serverCity(id), String(id)).toBeUndefined();
    }
  });
  it('is known in agent select and in the match, without extra requests', () => {
    const GamePodID = 'aresriot.mia1.latam-gp-miami-1';
    expect(parsePregame({ ID: 'm', GamePodID }, 'me').server).toBe('Miami');
    expect(parseCore({ MatchID: 'm', GamePodID }, 'me').server).toBe('Miami');
  });
  it('goes next to the mode', () => {
    expect(matchLine({ queue: 'competitive', server: 'Miami' }, 'In game')).toBe('Competitive · Miami server');
    expect(matchLine({ queue: '', server: undefined }, 'In game')).toBe('In game');
  });
});
