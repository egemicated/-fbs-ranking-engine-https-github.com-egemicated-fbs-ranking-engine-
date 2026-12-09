import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildWeeklySnapshot } from '../src/weekly.js';
import { UPDATE_SCHEDULE } from '../src/refresh-schedule.js';
import { rankSeason } from '../src/engine.js';
import { normalizeCfbd } from '../src/ingest.js';
import { publicRankings } from '../src/site-publication.js';

const teams = ['a', 'b'].map(id => ({ id, name: id, division: 'fbs', conference: 'X' }));
const config = { ridge: 3, retention: 0.75 };
const prior = rankSeason({ year: 2025, teams, games: [] });
const game = { id: '1', home: 'a', away: 'b', homePoints: 21, awayPoints: 7, completed: true, neutral: true, seasonType: 'regular', week: 10, startDate: '2026-11-08T06:00:00Z' };
const season = { year: 2026, teams, games: [game], source: { provider: 'cfbd' } };

test('Sunday update counts confirmed late Saturday finals without the historical day buffer', () => {
  const snapshot = buildWeeklySnapshot(season, prior, config, new Date('2026-11-08T15:00:00Z'));
  assert.equal(snapshot.gamesUsed, 1);
  assert.equal(snapshot.rankings[0].wins, 1);
  assert.equal(snapshot.update.apiCallsThisUpdate, 2);
});
test('weekly snapshot excludes games in progress and future kickoff results', () => {
  const snapshot = buildWeeklySnapshot({ ...season, games: [game, { ...game, id: '2', completed: false }, { ...game, id: '3', startDate: '2026-11-09T06:00:00Z' }] }, prior, config, new Date('2026-11-08T15:00:00Z'));
  assert.equal(snapshot.gamesUsed, 1);
});
test('weekly CFBD input saves only timed unresolved FCS kickoffs for the refresh guard', () => {
  const raw = (id, homeId, awayId, homeClassification, awayClassification, startDate, extra) => ({
    id, homeId, awayId, homeTeam: homeId, awayTeam: awayId, homeClassification, awayClassification,
    startDate, week: 10, season: 2026, seasonType: 'regular', completed: false, neutralSite: false,
    homePoints: null, awayPoints: null, ...extra,
  });
  const kickoff = '2026-11-08T18:00:00.000Z';
  const laterKickoff = '2026-11-14T18:00:00.000Z';
  const hasFinal = { completed: true, homePoints: 21, awayPoints: 7 };
  const source = normalizeCfbd([
    raw(1, 'a', 'b', 'fbs', 'fbs', '2026-11-07T21:00:00Z', hasFinal),
    raw(2, 'c', 'd', 'fcs', 'fcs', '2026-11-07T21:00:00Z', hasFinal),
    raw(3, 'e', 'f', 'fcs', 'fcs', kickoff, { startTimeTBD: false }),
    raw(4, 'c', 'h', 'fcs', 'ii', kickoff),
    raw(5, 'i', 'j', 'fcs', 'fcs', '2026-11-08T20:00:00Z', { startTimeTBD: true }),
    raw(6, 'a', 'c', 'fbs', 'fcs', laterKickoff),
    raw(7, 'k', 'l', 'ii', 'ii', '2026-11-08T21:00:00Z'),
    raw(8, 'a', 'b', 'fbs', 'fbs', '2026-11-08T23:00:00Z'),
  ], [], 2026, { provider: 'cfbd' });
  assert.equal(source.games.find(game => game.id === '3').startTimeTbd, false);
  assert.equal(source.games.find(game => game.id === '5').startTimeTbd, true);
  const snapshot = buildWeeklySnapshot(source, prior, config, new Date('2026-11-08T15:00:00Z'));
  assert.equal(snapshot.gamesUsed, 2);
  assert.deepEqual(snapshot.pendingFcsKickoffs, [kickoff, laterKickoff]);
  assert.deepEqual(snapshot.futureFixtures.map(game => game.id), ['3', '4', '5', '8', '6']);
  assert.equal(snapshot.futureFixtures.find(game => game.id === '5').startTimeTbd, true);
  assert.equal(Object.hasOwn(snapshot.futureFixtures[0], 'homePoints'), false);
  assert.equal(Object.hasOwn(publicRankings(snapshot, '/teams'), 'pendingFcsKickoffs'), false);
  assert.equal(Object.hasOwn(publicRankings(snapshot, '/teams'), 'futureFixtures'), false);
});
test('the single daily update uses a fixed Mountain Standard Time slot', async () => {
  const cloudWorkflow = await readFile(new URL('../.github/workflows/cloud-refresh.yml', import.meta.url), 'utf8');
  assert.match(cloudWorkflow, /^  schedule:\r?\n    - cron: '30 14 \* \* \*'\r?\n  workflow_dispatch:$/m);
  const localTime = new Intl.DateTimeFormat('en-US', { timeZone: UPDATE_SCHEDULE.timeZone, weekday: 'long',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  assert.equal(localTime.format(new Date('2026-10-25T14:30:00Z')), 'Sunday 07:30');
  assert.equal(localTime.format(new Date('2026-11-09T14:30:00Z')), 'Monday 07:30');
  assert.deepEqual(UPDATE_SCHEDULE, { day: 'Daily', hour: 7, minute: 30, timeZone: 'Etc/GMT+7' });
});
test('each achievement explanation exactly reconciles to its calculated score', () => {
  const snapshot = buildWeeklySnapshot(season, prior, config, new Date('2026-11-08T15:00:00Z'));
  for (const t of snapshot.rankings) {
    const x = t.explanation;
    assert.ok(Math.abs(x.baseline + x.record + x.opponents - t.achievement) < 1e-9);
    assert.ok(Math.abs(x.baseline + t.contributions.reduce((sum, g) => sum + g.achievementContribution, 0) - t.achievement) < 1e-9);
    assert.ok(t.contributions[0].opponentName);
  }
});
test('weekly updates reject a wrong prior season and an empty result feed', () => {
  assert.throws(() => buildWeeklySnapshot(season, { ...prior, season: 2024 }, config), /previous-season/);
  assert.throws(() => buildWeeklySnapshot({ ...season, games: [] }, prior, config), /no completed/);
});
