import { appendFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export async function waitForWorkflowRun({ repository, runId, token, football = false,
  fetcher = fetch, now = Date.now, pause = delay, timeoutMs = 15 * 60_000, pollMs = 5_000 }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^\d+$/.test(runId) || !token) {
    throw new Error('A repository, dispatched run ID and GitHub token are required.');
  }
  const runUrl = `https://api.github.com/repos/${repository}/actions/runs/${runId}`;
  const deadline = now() + timeoutMs;
  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2026-03-10' };

  async function poll(url, ready, label) {
    let last = 'no response';
    while (now() < deadline) {
      let response;
      try {
        response = await fetcher(url, { method: 'GET', headers, redirect: 'error',
          signal: AbortSignal.timeout(Math.min(10_000, Math.max(1, deadline - now()))) });
      } catch {
        // A read timeout or disconnect cannot create another child run.
        last = 'request failed';
      }
      if (response?.ok) {
        const value = await response.json();
        if (ready(value)) return value;
        last = 'awaiting completed data';
      } else if (response) {
        last = `HTTP ${response.status}`;
        if (![404, 408, 429].includes(response.status) && response.status < 500) {
          throw new Error(`GitHub refused ${label} for child run ${runId} (${last}).`);
        }
      }
      if (now() < deadline) await pause(Math.min(pollMs, deadline - now()));
    }
    throw new Error(`Timed out waiting for ${label} from child run ${runId} (${last}). Follow that run before dispatching again.`);
  }

  const run = await poll(runUrl, value => String(value.id) === String(runId) &&
    value.status === 'completed' && /^[a-z_]+$/.test(value.conclusion ?? ''), 'the terminal conclusion');
  if (!football || run.conclusion !== 'success') return { conclusion: run.conclusion };

  if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
    throw new Error(`GitHub did not report the completed attempt for child run ${runId}.`);
  }
  const sourceSteps = ['Fetch CFBD and calculate rankings', 'Save the weekly snapshot'];
  const { jobs } = await poll(`${runUrl}/attempts/${run.run_attempt}/jobs?per_page=100`, value => {
    if (!Array.isArray(value.jobs) || value.jobs.length !== value.total_count ||
      !value.jobs.every(job => job.status === 'completed' && Array.isArray(job.steps))) return false;
    const steps = value.jobs.flatMap(job => job.steps);
    return sourceSteps.every(name => steps.some(step => step.name === name && step.status === 'completed'));
  }, 'completed football job steps');
  const succeeded = new Set(jobs.flatMap(job => job.steps)
    .filter(step => step.conclusion === 'success').map(step => step.name));
  return { conclusion: run.conclusion, refreshed: sourceSteps.every(name => succeeded.has(name)) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [runId, mode] = process.argv.slice(2);
  const { GITHUB_REPOSITORY: repository, GH_TOKEN: token, GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: summary } = process.env;
  try {
    console.log(`Waiting for GitHub child run ${runId}.`);
    const result = await waitForWorkflowRun({ repository, runId, token, football: mode === '--football' });
    const message = `Child run ${runId} completed with ${result.conclusion}.`;
    console.log(message);
    if (summary) await appendFile(summary, `[${message}](https://github.com/${repository}/actions/runs/${runId})\n`);
    if (result.conclusion !== 'success') process.exitCode = 1;
    if (output && result.refreshed !== undefined) await appendFile(output, `refreshed=${result.refreshed}\n`);
  } catch (error) {
    console.error(error.message);
    if (summary) await appendFile(summary, `${error.message}\n`);
    process.exitCode = 1;
  }
}
