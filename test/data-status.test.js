import test from 'node:test';
import assert from 'node:assert/strict';
import { dataStatusRows, dataStatusMarkup } from '../scripts/data-status.mjs';

test('public data status preserves distinct publication and retrieval dates', () => {
  const rows = dataStatusRows({
    football: {source:{fetchedAt:'2026-12-06T14:36:44.289Z'}},
    schedule: {source:{scheduleAsOf:'2026-12-06T14:36:44.289Z'}},
    editions: {polls:{ap:[{released:'2026-11-29'},{released:'2026-11-22'}],
      coaches:[{released:'2026-11-29'},
        {released:'2026-12-09',releaseDateBasis:'observed',observedAt:'2026-12-09T14:09:30.507Z'}],
      cfp:[{released:'2026-12-01'}]},forge:[{released:'2026-12-06'}]},
    basketball: {snapshot:{asOf:'2026-12-06T14:39:59.049Z'}},
    basketballPolls:{polls:{ap:{pollDate:'2026-11-30'}}},
    bracket:{lockAt:'2026-12-19T01:00:00Z'},
  });
  const map = new Map(rows.map(row => [row.name,row]));
  assert.equal(map.get('Football AP poll').date,'2026-11-29');
  assert.equal(map.get('Football Coaches poll').date,'2026-12-09T14:09:30.507Z');
  assert.equal(map.get('Football Coaches poll').note,'Provider observation time');
  assert.equal(map.get('Basketball results and rankings').date,'2026-12-06T14:39:59.049Z');
  assert.equal(map.get('CFP reviewed field').date,'2026-12-19T01:00:00Z');
  assert.match(map.get('CFP reviewed field').note,/not a synchronization timestamp/);
  const html = dataStatusMarkup(rows);
  assert.match(html,/Automatic refresh and live contest synchronization are not verified/);
  assert.match(html,/2026-11-29/);
});

test('missing or malformed source dates never become fresh timestamps or HTML', () => {
  const rows = dataStatusRows({football:{source:{fetchedAt:'<script>bad</script>'}},
    editions:{polls:{ap:[{released:'2026-02-30'}]}}});
  assert.ok(rows.every(row => row.date === 'Not available'));
  const html = dataStatusMarkup(rows);
  assert.doesNotMatch(html,/<script>/);
  assert.match(html,/Not available/);
});
