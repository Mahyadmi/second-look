#!/usr/bin/env node
// second-look message.eml or message.msg [--own larkfield.example] [--event clicked] [--json | --csv | --reply]
import { readFileSync } from 'node:fs';
import { analyse } from './src/analyse.js';
import { EVENTS, indicatorsCsv, reply, ticket } from './src/report.js';

const args = process.argv.slice(2);
const value = (flag) => { const i = args.indexOf(flag); return i < 0 ? '' : args.splice(i, 2)[1] ?? ''; };
const own = value('--own');
const event = value('--event') || 'none';
const file = args.find((a) => !a.startsWith('--'));

if (!file || !(event in EVENTS)) {
  console.error(`Usage: second-look <message.eml or .msg> [--own yourcompany.com] [--event ${Object.keys(EVENTS).join('|')}] [--json | --csv | --reply]`);
  process.exit(64);
}
let bytes;
try { bytes = readFileSync(file); } catch { console.error(`Could not read ${file}. Check the path and try again.`); process.exit(66); }
let result = null;
try { result = await analyse(bytes, { ownDomains: own.split(',') }); } catch { /* damaged file */ }
if (!result?.looksLikeEmail) { console.error(`${file} could not be read as an email. Save the message as .eml or .msg and try again.`); process.exit(65); }

if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
else if (args.includes('--csv')) console.log(indicatorsCsv(result));
else if (args.includes('--reply')) console.log(reply(result, event));
else console.log(ticket(result, event));
// Exit code lets a script react: 0 no strong signs, 1 suspicious, 2 likely phishing.
process.exitCode = { low: 0, medium: 1, high: 2 }[result.level.id];
