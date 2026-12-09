import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const json = path => readFile(path, 'utf8').then(JSON.parse);
const optionalJson = path => json(path).catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
const safeDate = value => {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString().slice(0,10) === value.slice(0,10) ? value : null;
};
const latest = editions => (Array.isArray(editions) ? editions : [])
  .map(edition => safeDate(edition?.released)).filter(Boolean).sort().at(-1);
const displayDate = value => safeDate(value) ?? 'Not available';

function pollStatus(name, editions) {
  const saved = (Array.isArray(editions) ? editions : []).map(edition => {
    const observed = edition?.releaseDateBasis === 'observed';
    const date = (observed ? safeDate(edition.observedAt) : null) ?? safeDate(edition?.released);
    return { date, observed };
  }).filter(edition => edition.date).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  return [name, saved?.date, saved?.observed ? 'Provider observation time' : 'Published poll edition'];
}

export function dataStatusRows({ football, schedule, editions, basketball, basketballPolls, bracket }) {
  const rows = [
    ['Football results and statistical rankings', football?.source?.fetchedAt, 'Provider retrieval cutoff'],
    ['Football schedules and weekly picks', schedule?.source?.scheduleAsOf, 'Saved schedule cutoff'],
    pollStatus('Football AP poll', editions?.polls?.ap),
    pollStatus('Football Coaches poll', editions?.polls?.coaches),
    pollStatus('College Football Playoff rankings', editions?.polls?.cfp),
    ['Forge football ballot', latest(editions?.forge), 'AI-authored edition; separate from provider refresh'],
    ['Basketball results and rankings', basketball?.snapshot?.asOf, 'Model data cutoff'],
    ['Basketball AP poll', basketballPolls?.polls?.ap?.pollDate, 'Published poll edition'],
    ['Basketball Coaches poll', basketballPolls?.polls?.coaches?.pollDate, 'Published poll edition'],
    ['CFP reviewed field', bracket?.lockAt, 'First kickoff, not a synchronization timestamp'],
  ];
  return rows.map(([name, value, note]) => ({name, date: displayDate(value), note}));
}

export function dataStatusMarkup(rows) {
  // Dates are validated again at the HTML boundary. Labels are fixed application text.
  const escape = value => String(value).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Data status · The Games Decide</title><link rel="stylesheet" href="/base.css">' +
    '<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/platform-info.css">' +
    '</head><body><main id="main" class="panel platform-info"><div class="panel-head"><h1>Data status</h1></div>' +
    '<div class="panel-body"><p>Dates below describe the saved public edition. A recent date does not prove that every game or source is complete. Older dates can be normal between releases.</p>' +
    '<p>UTC timestamps end in Z. Poll release dates are shown as published. A missing date is not evidence of a successful check.</p>' +
    rows.map(row => '<section><h2>' + escape(row.name) + '</h2><p><strong>' +
      escape(displayDate(row.date)) + '</strong> · ' + escape(row.note) + '</p></section>').join('') +
    '<p>Automatic refresh and live contest synchronization are not verified by these dates. ' +
    'For missing results, <a href="/support/">report a discrepancy</a>.</p>' +
    '<p><a href="/">Return to The Games Decide</a></p></div></main></body></html>';
}

export async function writeDataStatus({ root, output, basketballDirectory, football, schedule }) {
  const [editions, manifest, basketballPolls, bracket] = await Promise.all([
    json(join(root,'frontend','ranking-editions.json')),
    optionalJson(join(basketballDirectory,'manifest.json')),
    optionalJson(join(root,'published','basketball-polls.json')),
    optionalJson(join(root,'data','cfp-bracket-'+football.season+'.json')),
  ]);
  const basketball = Number.isInteger(manifest?.currentSeason)
    ? await json(join(basketballDirectory,String(manifest.currentSeason),'season.json')) : null;
  const rows = dataStatusRows({football,schedule,editions,basketball,
    basketballPolls: basketballPolls?.season === manifest?.currentSeason ? basketballPolls : null,
    bracket});
  await mkdir(join(output,'data-status'), {recursive:true});
  await writeFile(join(output,'data-status','index.html'), dataStatusMarkup(rows));
}
