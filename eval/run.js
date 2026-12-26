// Measures Second Look on real emails.
//   node eval/run.js <folder of phishing .eml> <folder of normal emails> [tune|test]
// Files are split in half by a hash of their name, so the halves never change.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { analyse } from '../src/analyse.js';

const [phishDir, hamDir, half = 'tune', listErrors] = process.argv.slice(2);
if (!hamDir) { console.error('Usage: node eval/run.js <phishing folder> <normal folder> [tune|test]'); process.exit(1); }

const files = (dir) => readdirSync(dir).flatMap((f) => {
  const path = join(dir, f);
  return statSync(path).isDirectory() ? files(path) : [path];
});
const inHalf = (path) => {
  const even = createHash('sha256').update(path.split('/').slice(-2).join('/')).digest()[0] % 2 === 0;
  return half === 'tune' ? even : !even;
};
// Old emails have no SPF, DKIM or DMARC results, so a second run ignores those rules.
const HEADER_CHECKS = ['dmarc-fail', 'spf-fail', 'no-auth'];

async function measure(dir, skipRules) {
  const counts = { total: 0, high: 0, medium: 0, low: 0, crashed: 0 };
  const rules = {};
  const missed = [];
  for (const path of files(dir).filter(inHalf)) {
    counts.total++;
    try {
      const r = await analyse(readFileSync(path), { skipRules });
      counts[r.level.id]++;
      for (const f of r.findings) rules[f.id] = (rules[f.id] ?? 0) + 1;
      missed.push([r.score, path, r.subject.slice(0, 60), r.findings.map((f) => f.id).join(' ')]);
    } catch (e) { counts.crashed++; if (listErrors) console.error(path, e); }
  }
  return { counts, rules, missed };
}

const pc = (n, d) => `${((100 * n) / d).toFixed(1)}%`;
for (const [name, skip] of [['All rules', []], ['Without sender identity checks', HEADER_CHECKS]]) {
  const phish = await measure(phishDir, skip);
  const ham = await measure(hamDir, skip);
  const p = phish.counts; const h = ham.counts;
  console.log(`\n${name} (${half} half)`);
  console.log(`  Phishing: ${p.total} emails. Likely phishing ${pc(p.high, p.total)}, suspicious or worse ${pc(p.high + p.medium, p.total)}, missed ${pc(p.low, p.total)}, crashed ${p.crashed}`);
  console.log(`  Normal:   ${h.total} emails. Likely phishing ${pc(h.high, h.total)}, suspicious or worse ${pc(h.high + h.medium, h.total)}, crashed ${h.crashed}`);
  if (listErrors && !skip.length) {
    console.log('  rule: phishing% / normal%');
    for (const id of new Set([...Object.keys(phish.rules), ...Object.keys(ham.rules)])) console.log(`   ${id.padEnd(22)} ${pc(phish.rules[id] ?? 0, p.total).padStart(6)} ${pc(ham.rules[id] ?? 0, h.total).padStart(6)}`);
    console.log('  Normal emails scored highest:');
    ham.missed.sort((a, b) => b[0] - a[0]).slice(0, 14).forEach((x) => console.log('   ', x[0], x[1].split('/').slice(-2).join('/').slice(0, 24), '|', x[2], '|', x[3]));
    console.log('  Phishing missed (sample):');
    phish.missed.filter((x) => x[0] < 25).filter((_, i) => i % 60 === 0).slice(0, 25).forEach((x) => console.log('   ', x[0], x[1].split('/').pop(), '|', x[2], '|', x[3]));
  }
}
