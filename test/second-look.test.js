import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { decodeWords, parseAddress, parseEmail } from '../src/mime.js';
import { editDistance, lookalikeOf, mainDomain, defang } from '../src/domains.js';
import { claimedHost, decodePunycode, findLinks, htmlToText, unwrapLink } from '../src/links.js';
import { analyse } from '../src/analyse.js';
import { isMsg, parseMsg, rtfToBody, unpackRtf } from '../src/msg.js';
import { disguises, plainWords, randomFiller } from '../src/disguise.js';
import { TRAINING, score, shuffle } from '../web/training.js';
import { batchCsv, batchTicket, campaigns, ranked } from '../src/batch.js';
import { RULES } from '../src/rules.js';
import { actions, helpdeskLink, indicatorsCsv, priority, reply, ticket } from '../src/report.js';

const own = { ownDomains: ['larkfield.example'] };
const sample = (n) => readFileSync(new URL(`../samples/${n}.eml`, import.meta.url));
const mail = (headers, body = 'Hello') => `${headers.trim()}\n\n${body}`;
const ids = async (raw, o = own) => (await analyse(raw, o)).findings.map((f) => f.id);

test('decodes headers in base64, quoted-printable and raw UTF-8', () => {
  assert.equal(decodeWords('=?UTF-8?B?UGF5UGFs?='), 'PayPal');
  assert.equal(decodeWords('=?iso-8859-1?Q?Caf=E9_menu?='), 'Café menu');
  assert.equal(decodeWords('=?UTF-8?Q?one?= =?UTF-8?Q?two?='), 'onetwo');
  const e = parseEmail('Subject: Café\nFrom: a@b.example\n\nx');
  assert.equal(decodeWords(e.headers[0].value), 'Café');
});
test('reads addresses, including awkward names', () => {
  assert.deepEqual(parseAddress('"Marsh, Helen" <H@Larkfield.example>'), { name: 'Marsh, Helen', address: 'h@larkfield.example', domain: 'larkfield.example' });
  assert.equal(parseAddress('a@b.example').domain, 'b.example');
  assert.equal(parseAddress('').domain, '');
});
test('reads nested parts, charsets and attachment names', () => {
  const e = parseEmail([
    'Content-Type: multipart/mixed; boundary=A', '', '--A', 'Content-Type: multipart/alternative; boundary="B"', '',
    '--B', 'Content-Type: text/plain; charset=iso-8859-1', 'Content-Transfer-Encoding: quoted-printable', '', '=A350 =', 'fee', '--B--',
    '--A', "Content-Disposition: attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf", 'Content-Transfer-Encoding: base64', '', 'JVBERg==', '--A--'].join('\r\n'));
  assert.equal(e.text.trim(), '£50 fee');
  assert.equal(e.attachments[0].name, 'résumé.pdf');
  assert.equal(new TextDecoder().decode(e.attachments[0].bytes), '%PDF');
});
test('finds the owner of a domain', () => {
  assert.equal(mainDomain('mail.accounts.example.co.uk'), 'example.co.uk');
  assert.equal(mainDomain('a.b.example'), 'b.example');
  assert.equal(mainDomain('192.0.2.1'), '192.0.2.1');
});
test('spots imitation domains but not real ones', () => {
  assert.equal(lookalikeOf('paypa1.example').name, 'PayPal');
  assert.equal(lookalikeOf('rnicrosoft.example').name, 'Microsoft');
  assert.equal(lookalikeOf('larkfie1d.example', own.ownDomains).name, 'larkfield.example');
  assert.equal(lookalikeOf('netflix-billing.example').name, 'Netflix');
  assert.equal(lookalikeOf('www.paypal.com'), null);
  assert.equal(lookalikeOf('mail.larkfield.example', own.ownDomains), null);
  assert.equal(lookalikeOf('trentvalleycycling.example', own.ownDomains), null);
  assert.equal(editDistance('paypal', 'papyal'), 1);
});
test('decodes punycode the way browsers do', () => {
  for (const host of ['münchen.example', 'пример.example', 'раураӏ.example', '日本語.example']) {
    assert.equal(decodePunycode(new URL(`http://${host}`).hostname), host);
  }
});
test('reads links and the words on top of them', () => {
  const links = findLinks({ html: '<a class=x href="https://a.example/?a=1&amp;b=2"><b>b.example</b></a><!-- <a href="https://hidden.example">x</a> -->', text: 'See https://c.example/x.' });
  assert.deepEqual(links.map((l) => [l.href, l.text]), [['https://a.example/?a=1&b=2', 'b.example'], ['https://c.example/x', 'https://c.example/x']]);
  assert.equal(claimedHost('https://b.example/login'), 'b.example');
  assert.equal(claimedHost('Click here'), '');
  assert.equal(unwrapLink('https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fa.example%2F&data=1'), 'https://a.example/');
  assert.equal(htmlToText('<style>x{}</style><p>One</p><p>Two &pound;5</p>'), 'One\nTwo £5');
});

test('opens a real Outlook .msg file with attachments', async () => {
  const bytes = new Uint8Array(readFileSync(new URL('./fixtures/outlook.msg', import.meta.url)));
  assert.ok(isMsg(bytes));
  const e = parseMsg(bytes);
  assert.equal(e.headers.find((h) => h.key === 'subject').value, 'attachmentFiles');
  assert.ok(e.html.includes('attachmentFiles'));
  assert.ok(e.attachments.length >= 1 && e.attachments.every((a) => a.name !== '(no name)'));
  const r = await analyse(bytes);
  assert.ok(r.looksLikeEmail && r.from.address.includes('@'));
});
test('a damaged .msg stops with an error and never hangs', () => {
  const good = new Uint8Array(readFileSync(new URL('./fixtures/outlook.msg', import.meta.url)));
  const start = performance.now();
  let seed = 7;
  for (let i = 0; i < 300; i++) {
    const bad = good.slice(0, i % 3 ? good.length : 600 + i * 40);
    for (let n = 0; n < 12; n++) { seed = (seed * 1103515245 + 12345) % 2147483648; bad[8 + (seed % (bad.length - 8))] = seed >> 8; }
    try { parseMsg(bad); } catch (e) { assert.ok(e instanceof Error); }
  }
  assert.ok(performance.now() - start < 8000);
});
test('unpacks compressed RTF (example from the Microsoft specification)', () => {
  const hex = '2d0000002b0000004c5a4675f1c5c7a703000a007263706731323542320af32068656c090020627705b06c647d0a800fa0';
  const bytes = Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));
  assert.equal(new TextDecoder().decode(unpackRtf(bytes)), '{\\rtf1\\ansi\\ansicpg1252\\pard hello world}\r\n');
});
test('recovers HTML stored inside RTF', () => {
  const rtf = "{\\rtf1\\ansi\\ansicpg1252\\fromhtml1 {\\fonttbl{\\f0 Arial;}}{\\*\\htmltag64 <p>}\\htmlrtf \\par \\htmlrtf0 Caf\\'e9 \\u8364?5{\\*\\htmltag72 </p>}}";
  assert.equal(rtfToBody(new TextEncoder().encode(rtf)).html, '<p>Café €5</p>');
});
test('sees through disguised words', () => {
  assert.equal(plainWords('𝐕𝐞𝐫𝐢𝐟𝐲 your аccоunt'), 'Verify your account');
  assert.equal(disguises('Verify your password').length, 0);
  assert.equal(disguises('T h e i d e n t i t y of').length, 1);
  assert.equal(disguises('your аccоunt pаsswоrd').length, 1);
  assert.equal(randomFiller('a1B2c3D4e5F6g7H8i9J0k1L2m3N4 '.repeat(3)).length, 3);
  assert.equal(randomFiller('https://x.example/a1B2c3D4e5F6g7H8i9J0k1L2m3N4 '.repeat(5)).length, 0);
});
test('real languages and emoji are not mistaken for disguise', () => {
  for (const text of ['Привет, как дела? Я пишу про Windows.', 'می\u200cخواهم کتاب\u200cها را می\u200cبینم', 'Donau\u00addampf\u00adschiff\u00adfahrt', 'Great news ❤️ 👩\u200d💻 see you ☀️', 'Καλημέρα από Microsoft']) assert.deepEqual(disguises(text), [], text);
});
test('reads phishing wording in five more languages', async () => {
  const cases = [['threat', 'Ihr Konto wurde vorübergehend gesperrt'], ['asks-login', 'Veuillez confirmer votre compte'], ['parcel-fee', 'Su paquete está retenido'], ['threat', 'Seu CPF será bloqueado'], ['asks-login', 'Bevestig uw gegevens'], ['prize', 'Sie wurden ausgewählt']];
  for (const [id, text] of cases) assert.ok((await ids(mail('From: a@b.example\nContent-Type: text/plain; charset=utf-8', text))).includes(id), text);
});
test('a confirmed brand gets no benefit when its email links somewhere bad', async () => {
  const r = await analyse(mail('From: PayPal <service@paypal.com>\nAuthentication-Results: mx; spf=pass; dkim=pass header.d=paypal.com; dmarc=pass\nContent-Type: text/html', '<a href="https://paypal-check.example/">Open</a>'));
  assert.equal(r.proven, '');
  assert.equal(r.level.id, 'medium');
});

test('sample: password expiry is likely phishing', async () => {
  const r = await analyse(sample('password-expiry'), own);
  assert.equal(r.level.id, 'high');
  const found = r.findings.map((f) => f.id);
  for (const id of ['dmarc-fail', 'lookalike-sender', 'link-mismatch', 'link-carries-address', 'asks-login', 'threat', 'reply-elsewhere']) assert.ok(found.includes(id), id);
  assert.equal(r.route.length, 2);
  assert.equal(r.route[1].delay, 8);
});
test('sample: disguised script attachment is likely phishing', async () => {
  const r = await analyse(sample('invoice-attachment'), own);
  assert.equal(r.level.id, 'high');
  assert.match(r.files[0].sha256, /^[0-9a-f]{64}$/);
  const found = r.findings.map((f) => f.id);
  for (const id of ['file-program', 'file-double', 'payment-change', 'quiet-request']) assert.ok(found.includes(id), id);
});
test('sample: manager gift card scam is caught even though SPF, DKIM and DMARC pass', async () => {
  const r = await analyse(sample('manager-favour'), own);
  assert.equal(r.auth.dmarc, 'pass');
  assert.equal(r.level.id, 'high');
});
test('sample: ordinary newsletter raises nothing', async () => {
  const r = await analyse(sample('normal-newsletter'), own);
  assert.deepEqual(r.findings, []);
  assert.equal(r.level.id, 'low');
});

test('wording alone cannot reach "Likely phishing"', async () => {
  const r = await analyse(mail('From: A <a@b.example>\nSubject: Final notice', 'Dear customer, verify your account within 24 hours. Buy 5 gift cards. You have won a prize. Our new bank details are below. Keep this quiet.'), own);
  assert.equal(r.level.id, 'medium');
});
test('a genuine brand email that passes DMARC is not flagged for naming itself', async () => {
  const found = await ids(mail('From: PayPal <service@paypal.com>\nSubject: Your PayPal receipt\nAuthentication-Results: mx; spf=pass; dkim=pass header.d=paypal.com; dmarc=pass'));
  assert.deepEqual(found, []);
});
test('a brand name on a free mailbox is flagged, including its own free mail', async () => {
  assert.ok((await ids(mail('From: Google Security <x9@gmail.com>\nSubject: Hi'))).includes('brand-sender'));
});
test('link tricks', async () => {
  const link = (href, text = 'Open') => ids(mail('From: a@b.example\nContent-Type: text/html', `<a href="${href}">${text}</a>`));
  assert.ok((await link('http://192.0.2.4/login')).includes('link-ip'));
  assert.ok((await link('https://paypal.com@evil.example/')).includes('link-disguised'));
  assert.ok((await link('https://www.paypal.com.evil.example/')).includes('brand-in-link'));
  assert.ok((await link('https://www.google.com/url?q=https://evil.example/')).includes('link-redirect'));
  assert.ok((await link('https://something.web.app/')).includes('link-free-host'));
  assert.deepEqual(await link('https://b.example/x', 'b.example'), []);
});
test('invisible characters are reported and do not hide words from other rules', async () => {
  const found = await ids(mail('From: a@b.example\nContent-Type: text/plain; charset=utf-8', 'Ver\u200bify your acc\u200bount pass\u200bword now'));
  assert.ok(found.includes('disguised-text'));
  assert.ok(found.includes('asks-login'));
});

test('ticket never contains a clickable bad link', async () => {
  for (const name of ['password-expiry', 'invoice-attachment', 'manager-favour']) {
    const r = await analyse(sample(name), own);
    const text = ticket(r, 'clicked');
    assert.doesNotMatch(text, /https?:\/\//);
    assert.ok(!text.includes(r.from.domain), `${name} shows a live sender domain`);
  }
});
test('what the user did changes the priority, the steps and the reply', async () => {
  const r = await analyse(sample('password-expiry'), own);
  assert.equal(priority(r, 'none'), 'Medium');
  assert.equal(priority(r, 'password'), 'Critical');
  assert.match(actions(r, 'password')[0], /Reset the user/);
  assert.match(reply(r, 'opened'), /disconnect your computer/);
});
test('a low result never says the email is safe', async () => {
  const r = await analyse(sample('normal-newsletter'), own);
  assert.doesNotMatch(reply(r), /\b(is|it's) safe\b/i);
  assert.match(reply(r), /not a guarantee/);
});
test('CSV cells cannot run as spreadsheet formulas', () => {
  const r = { from: { address: '=cmd()', domain: 'x.example' }, replyTo: {}, links: [], files: [] };
  assert.match(indicatorsCsv(r), /"'=cmd\(\)"/);
});
test('broken input does not crash', async () => {
  for (const raw of ['', '\n\n', 'nonsense', '\0\xff\xfe', 'Content-Type: multipart/mixed; boundary=x\n\n--x\n--x\n', 'From: =?bad?B?!!!?=\nContent-Transfer-Encoding: base64\n\n%%%']) {
    assert.ok((await analyse(raw)).level);
  }
});
test('long hostile input finishes quickly', async () => {
  const start = performance.now();
  for (const junk of ['<a href="x', '<!--', '<style ', '<input type=', 'verify your ', '=?a?b?', '<a href=https://x.example>']) {
    await analyse(mail('From: a@b.example\nContent-Type: text/html', junk.repeat(30000)));
    await analyse(mail(`From: ${junk.repeat(5000)}\nSubject: ${junk.repeat(5000)}`));
  }
  assert.ok(performance.now() - start < 8000);
});
test('every rule explains itself', () => {
  assert.equal(new Set(RULES.map((r) => r.id)).size, RULES.length);
  for (const r of RULES) { assert.ok(r.title && r.why && r.points > 0, r.id); assert.match(r.technique, /^T\d{4}(\.\d{3})?$/); }
});

test('training: the engine agrees with the hand-written answer for all ten emails', async () => {
  assert.equal(TRAINING.length, 10);
  assert.equal(new Set(TRAINING.map((t) => t.name)).size, 10);
  for (const t of TRAINING) {
    const r = await analyse(sample(t.name), own);
    assert.equal(r.level.id, t.real ? 'low' : 'high', t.name);
  }
});
test('training: the score tells missed scams and false alarms apart', () => {
  const a = (real, said) => ({ real, said });
  assert.deepEqual({ ...score([a(true, true), a(false, false)]), advice: '' }, { right: 2, fooled: 0, tooCareful: 0, advice: '' });
  assert.match(score([a(false, true), a(true, false)]).advice, /trusted 1 scam\./);
  assert.match(score([a(true, false), a(true, false)]).advice, /2 genuine emails.*safer mistake/);
});
test('training: shuffling keeps every email', () => {
  const out = shuffle(TRAINING, () => 0.3);
  assert.notDeepEqual(out, TRAINING);
  assert.deepEqual(new Set(out), new Set(TRAINING));
});
test('offline: every file the page needs is on the saved list', () => {
  const list = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const folder of ['src', 'samples', 'web', 'web/fonts']) {
    for (const f of readdirSync(new URL(`../${folder}/`, import.meta.url))) if (/\.(js|css|svg|woff2|eml|png)$/.test(f)) assert.ok(list.includes(`'${folder}/${f}'`), `${folder}/${f}`);
  }
});

test('helpdesk link carries the ticket after the #, so no server sees it', async () => {
  const r = await analyse(sample('password-expiry'), own);
  const url = new URL(helpdeskLink(r, 'password', 'https://desk.example'));
  assert.equal(url.pathname + url.search, '/tickets/new');
  const given = new URLSearchParams(url.hash.slice('#ticket&'.length));
  assert.equal(given.get('title'), 'Reported email: Action required: your password expires today');
  assert.equal(given.get('urgency'), 'High');
  assert.equal(given.get('impact'), 'High');
  assert.equal(given.get('category'), 'Security');
  assert.equal(given.get('details'), ticket(r, 'password'));
});

const entries = (names) => Promise.all(names.map(async (name) => ({ name, result: await analyse(sample(name), own) })));
const entry = async (name, raw) => ({ name, result: await analyse(raw, own) });

test('several reports: groups one attack through a chain of clues, and leaves others out', async () => {
  const all = await entries(['normal-newsletter', 'password-expiry', 'manager-favour', 'mailbox-full', 'password-expiry-2', 'parcel-fee']);
  const found = campaigns(all, own.ownDomains);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].emails.map((e) => e.name).sort(), ['mailbox-full', 'password-expiry', 'password-expiry-2']);
  assert.deepEqual(found[0].links.map((l) => [l.kind, l.value, l.count])[0], ['link site', 'signin-portal.top', 3]);
  assert.equal(ranked(all).at(-1).name, 'normal-newsletter');
});
test('several reports: a shared service or your own domain never links two emails', async () => {
  const bad = (from, link) => mail(`From: PayPal <${from}>\nSubject: Final notice\nContent-Type: text/html`, `<a href="${link}">Verify your account within 24 hours</a>`);
  const all = [await entry('a', bad('one@gmail.com', 'https://bit.ly/a')), await entry('b', bad('two@gmail.com', 'https://bit.ly/b')), await entry('c', bad('x@larkfield.example', 'https://a.web.app/')), await entry('d', bad('y@larkfield.example', 'https://b.web.app/'))];
  assert.ok(all.every((e) => e.result.level.id !== 'low'));
  assert.deepEqual(campaigns(all, own.ownDomains), []);
});
test('several reports: genuine emails from one sender are not called an attack', async () => {
  assert.deepEqual(campaigns(await entries(['normal-newsletter', 'normal-newsletter', 'genuine-order']), own.ownDomains), []);
});
test('several reports: the ticket is safe to paste and names who received the attack', async () => {
  const all = await entries(['password-expiry', 'password-expiry-2', 'mailbox-full']);
  const text = batchTicket(all, own.ownDomains);
  assert.match(text, /Attack 1: 3 emails/);
  for (const who of ['priya.shah', 'marcus.bell', 'ella.novak']) assert.ok(text.includes(`${who}@larkfield.example`));
  assert.doesNotMatch(text, /https?:\/\/|signin-portal\.top|larkfie1d\.example/);
  assert.match(batchCsv(all), /"link domain","larkfield.example.signin-portal.top",3/);
});
test('several reports: 300 emails are grouped quickly', async () => {
  const one = await analyse(sample('password-expiry'), own);
  const all = Array.from({ length: 300 }, (_, i) => ({ name: String(i), result: one }));
  const start = performance.now();
  assert.equal(campaigns(all)[0].emails.length, 300);
  assert.ok(performance.now() - start < 1500);
});
