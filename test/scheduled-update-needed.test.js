import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { scheduledUpdateNeeded } from '../scripts/scheduled-update-needed.mjs';

const now = new Date('2026-11-20T09:45:00Z');
const resultRun = {
  id: 1, event: 'schedule', head_branch: 'main', path: '.github/workflows/weekly.yml',
  display_title: 'Scheduled update (45 2 * * *)', created_at: '2026-11-20T07:46:00Z',
  status: 'completed', conclusion: 'success',
};
const availabilityRun = {
  ...resultRun, path: '.github/workflows/player-availability.yml',
  display_title: 'Scheduled update (45 2 * 8-12,1 *)',
};
const history = runs => async () => ({
  ok: true, json: async () => ({ workflow_runs: runs, total_count: runs.length }),
});
const check = (kind, runs, clock = now) => scheduledUpdateNeeded(kind, {
  now: clock, runId: 2, token: 'test-only', fetcher: history(runs),
});

test('either workflow skips the 4:45 pull after its own successful 2:45 check', async () => {
  assert.equal(await check('results', [resultRun]), false);
  assert.equal(await check('availability', [availabilityRun]), false);
  assert.equal(await check('results', [availabilityRun]), true);
  assert.equal(await check('availability', [resultRun]), true);
});

test('the backup can recover a missing or unsuccessful check, and a late primary cannot duplicate its success', async () => {
  assert.equal(await check('results', []), true);
  assert.equal(await check('availability', [{ ...availabilityRun, conclusion: 'failure' }]), true);
  for (const conclusion of ['failure', 'cancelled', 'timed_out', 'skipped']) {
    assert.equal(await check('results', [{ ...resultRun, conclusion }]), true);
  }
  assert.equal(await check('results', [{ ...resultRun, status: 'queued', conclusion: null }]), true);
  assert.equal(await check('results', [{
    ...resultRun, display_title: 'Scheduled update (45 4 * * *)', created_at: '2026-11-20T09:47:00Z',
  }], new Date('2026-11-20T10:00:00Z')), false);
});

test('another day, a manual run, or a run with an old schedule does not suppress a pull', async () => {
  const ignored = [
    { ...resultRun, created_at: '2026-11-20T04:59:59Z' },
    { ...resultRun, id: 3, event: 'workflow_dispatch' },
    { ...resultRun, id: 4, display_title: 'Weekly CFBD rankings' },
    { ...resultRun, id: 2 },
  ];
  assert.equal(await check('results', ignored), true);
  assert.equal(await check('results', [{ ...resultRun, created_at: '2026-07-01T06:45:00Z' }],
    new Date('2026-07-01T08:45:00Z')), true);
  assert.equal(await check('results', [{ ...resultRun, created_at: '2026-07-01T07:00:00Z' }],
    new Date('2026-07-01T08:45:00Z')), false);
  assert.equal(await check('results', [{ ...resultRun, created_at: '2026-03-08T07:01:00Z' }],
    new Date('2026-03-08T08:45:00Z')), false);
});

test('the hosted fallback shares the overnight guard with the native schedule', async () => {
  const fallback = { ...resultRun, event: 'workflow_dispatch', display_title: 'Forge overnight fallback' };
  assert.equal(await check('results', [fallback]), false);
  assert.equal(await check('availability', [fallback]), true);
  assert.equal(await check('results', [{ ...fallback, status: 'in_progress', conclusion: null }]), true);
  assert.equal(await check('results', [{ ...fallback, conclusion: 'failure' }]), true);
  assert.equal(await check('results', [{ ...fallback, id: 2 }]), true);
  assert.equal(await check('availability', [{ ...fallback, path: availabilityRun.path }]), false);
});

test('the guard queries the correct GitHub page and stops provider pulls if history cannot be verified', async () => {
  const checkWith = fetcher => scheduledUpdateNeeded('results', { now, runId: 2, token: 'test-only', fetcher });
  assert.equal(await checkWith(async (url, options) => {
    assert.equal(url.hostname, 'api.github.com');
    assert.match(url.pathname, /\/actions\/workflows\/weekly\.yml\/runs$/);
    assert.equal(url.searchParams.get('branch'), 'main');
    assert.equal(url.searchParams.has('event'), false);
    assert.match(url.searchParams.get('created'), /^>=2026-11-18/);
    assert.equal(options.redirect, 'error');
    return history([])();
  }), true);
  await assert.rejects(checkWith(async () => ({ ok: false })), /could not confirm/);
  await assert.rejects(checkWith(async () => ({
    ok: true, json: async () => ({ workflow_runs: [], total_count: 1 }),
  })), /incomplete/);
});

test('the daily dispatch retains provider guards and stats require a completed football source refresh', async () => {
  const [weekly, availability, stats, bracket] = await Promise.all(['weekly', 'player-availability', 'player-stats', 'cfp-bracket'].map(name =>
    readFile(new URL(`../.github/workflows/${name}.yml`, import.meta.url), 'utf8')));
  for (const workflow of [weekly, availability, stats, bracket]) {
    assert.doesNotMatch(workflow, /^  (?:schedule|workflow_run):/m);
    assert.match(workflow, /^  workflow_dispatch:/m);
  }
  for (const workflow of [weekly, availability]) {
    assert.match(workflow, /'Forge overnight fallback'/);
    assert.match(workflow, /concurrency:\s+group: [\w-]+\s+cancel-in-progress: false/);
    assert.match(workflow, /SCHEDULED_FALLBACK:/);
  }
  assert.match(weekly, /scheduled_fallback:\s+description: Apply the scheduled freshness and duplicate checks/);
  assert.match(availability, /options: \[bootstrap, nightly, game-day, overnight\]/);
  assert.match(weekly, /needed=\$\(node scripts\/weekly-refresh-needed\.js\)/);
  assert.match(weekly, /name: Retry configured support-request notifications\s+if:[^\n]+steps.schedule.outputs.needed == 'true'/);
  assert.match(stats, /football_run_id:/);
  assert.match(stats, /index\("Fetch CFBD and calculate rankings"\) != null and index\("Save the weekly snapshot"\) != null/);
  assert.match(stats, /node scripts\/refresh-team-players\.js --daily/);
  assert.match(bracket, /\bpush\) mode=selection/);
  assert.match(weekly, /node scripts\/sync-cfp-bracket\.js/);
});

test('CFP grading retries from a committed slate without acquiring new provider data', async () => {
  const workflow = await readFile(new URL('../.github/workflows/weekly.yml', import.meta.url), 'utf8');
  const grading = workflow.split(/\n      - /).find(step => step.startsWith('name: Grade playoff brackets'));
  assert.ok(grading);
  assert.match(grading, /!cancelled\(\) && \(\(steps\.saved-snapshot\.outcome == 'success' &&\s+\(steps\.weekly-picks\.outcome == 'success' \|\| steps\.kickoff-check\.outputs\.updated == 'true'\)\)/);
  assert.match(grading, /inputs\.scheduled_fallback && steps\.kickoff-check\.outcome == 'success' &&\s+steps\.kickoff-check\.outputs\.updated == 'false'/);
  assert.match(grading, /node scripts\/sync-cfp-bracket\.js --weekly\b/);
  assert.doesNotMatch(grading, /CFBD_API_KEY|--game-night/);
  assert.match(grading, /continue-on-error: true[\s\S]+::warning::CFP grading failed\.[\s\S]+GITHUB_STEP_SUMMARY/);
});
