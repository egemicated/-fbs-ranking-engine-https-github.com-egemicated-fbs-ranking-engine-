import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { waitForWorkflowRun } from '../scripts/wait-for-workflow-run.mjs';

const repository = 'owner/repo';
const runId = '48319401288';
const runUrl = `https://api.github.com/repos/${repository}/actions/runs/${runId}`;
const jobsUrl = `${runUrl}/attempts/1/jobs?per_page=100`;
const completed = { id: Number(runId), status: 'completed', conclusion: 'success', run_attempt: 1 };
const steps = [
  { name: 'Fetch CFBD and calculate rankings', status: 'completed', conclusion: 'success' },
  { name: 'Save the weekly snapshot', status: 'completed', conclusion: 'success' },
];
const jobs = rows => ({ total_count: 1, jobs: [{ status: 'completed', steps: rows }] });

function waitWith(responses, options = {}) {
  let time = 0;
  return waitForWorkflowRun({ repository, runId, token: 'token', now: () => time,
    pause: async ms => { time += ms; }, timeoutMs: 50, pollMs: 2, ...options,
    fetcher: async (url, request) => {
      assert.equal(request.method, 'GET');
      assert.equal(request.headers.Authorization, 'Bearer token');
      assert.equal(request.redirect, 'error');
      const [expected, result] = responses.shift();
      assert.equal(url, expected);
      return typeof result === 'number' ? new Response(null, { status: result }) : Response.json(result);
    } });
}

test('waits on the returned run ID through the first 404 and delayed child jobs', async () => {
  const responses = [[runUrl, 404], [runUrl, { ...completed, status: 'in_progress', conclusion: null }],
    [runUrl, completed], [jobsUrl, 404], [jobsUrl, { total_count: 0, jobs: [] }],
    [jobsUrl, jobs([steps[0]])], [jobsUrl, jobs(steps)]];
  assert.deepEqual(await waitWith(responses, { football: true }), { conclusion: 'success', refreshed: true });
  assert.equal(responses.length, 0);
});

test('separates a guarded no-fetch success from a successful source refresh', async () => {
  const skipped = steps.map(step => ({ ...step, conclusion: 'skipped' }));
  assert.deepEqual(await waitWith([[runUrl, completed], [jobsUrl, jobs(skipped)]], { football: true }),
    { conclusion: 'success', refreshed: false });
});

test('returns poll and failed football conclusions without fetching jobs', async () => {
  const responses = [[runUrl, 404], [runUrl, completed]];
  assert.deepEqual(await waitWith(responses), { conclusion: 'success' });
  assert.deepEqual(await waitWith([[runUrl, { ...completed, conclusion: 'cancelled' }]], { football: true }),
    { conclusion: 'cancelled' });
});

test('reports the undiscarded run ID when visibility times out or permission is denied', async () => {
  await assert.rejects(waitWith([[runUrl, 404], [runUrl, 404]], { timeoutMs: 4 }),
    /Timed out.*child run 48319401288.*Follow that run before dispatching again/);
  await assert.rejects(waitWith([[runUrl, 403]]), /GitHub refused.*child run 48319401288.*HTTP 403/);
});

test('both orchestrators wait on the dispatched ID and football stats require a proved refresh', async () => {
  const [football, polls] = await Promise.all(['cloud-refresh', 'cloud-polls'].map(name =>
    readFile(new URL(`../.github/workflows/${name}.yml`, import.meta.url), 'utf8')));
  for (const workflow of [football, polls]) {
    assert.equal(workflow.match(/--method POST/g)?.length, 1);
    assert.match(workflow, /node scripts\/wait-for-workflow-run\.mjs "\$run_id"/);
    assert.doesNotMatch(workflow, /gh run watch/);
  }
  assert.match(football, /node scripts\/wait-for-workflow-run\.mjs "\$run_id" --football/);
  assert.match(football, /if: steps\.football\.outputs\.refreshed == 'true'/);
});
