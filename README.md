# Second Look

**An email safety checker for IT support.** Someone reports an email they are unsure about. Second Look finds the warning signs, explains each one in plain English, and writes the ticket note and the reply to the user.

![Demo: a suspicious email is checked and becomes a helpdesk ticket](docs/demo.gif)

**[Live demo](https://mahyad.uk/second-look/)** · **[How it was built and tested](https://mahyad.uk/second-look/how-it-was-built/)**

## What it does

- Opens Outlook `.msg` files and standard `.eml` files, and reads their headers, text, HTML, links and attachments.
- Runs 42 checks on the sender, links, wording and attachments. Each one shows its evidence, its reason and its MITRE ATT&CK technique.
- Asks what the user did (received, clicked, typed a password, opened a file, paid) and changes the priority and next steps to match.
- Writes a ticket note with every address made unclickable, a reply to the user, and a CSV of indicators.
- Spots imitations of your own company's domain as well as well-known brands.
- Sees through disguised text: invisible characters, look-alike letters, decorative letters and random filler.
- Opens many reports together, ranks them by risk and groups the ones that share a sender, link site or attachment, so one attack becomes one ticket.
- Includes a staff training test: ten emails, some genuine and some scams, with a reason after each answer and a score at the end.
- Opens the ticket ready-filled in [Patchbay](https://github.com/Mahyadmi/patchbay), my helpdesk project. The text stays in the browser until someone raises the ticket.
- Works offline after the first visit, and can be installed like an app.

## Private by design

Reported emails often contain personal data, so there is no server. All the work happens in the browser. A content security policy stops the page sending data to any other site. Email content is only ever shown as text, so nothing inside a message can run or load.

## Results on real emails

| Unseen half of the data | Emails | Likely phishing | Suspicious or worse |
|---|---|---|---|
| Phishing and scams ([Phishing Pot](https://github.com/rf-peixoto/phishing_pot)) | 7,175 | 40.1% | **73.0%** |
| Normal mail ([SpamAssassin corpus](https://spamassassin.apache.org/old/publiccorpus/)) | 2,048 | 0.1% | **2.0%** |

The rules were adjusted on one half of the emails and scored on the other half. The first version caught 64.1%. Studying what it missed in the first half led to the disguise checks and five more languages. Read these numbers with care:

- **It misses about one in four.** Many of those are advertising or dating spam, not password theft.
- **The normal emails are from 2002** and have no SPF, DKIM or DMARC results, so the sender identity checks could not raise a false alarm there. Without those three checks it flags 61.5% of phishing, with the same 2.0% of false alarms.
- **Scammers send in bulk**, so similar messages can appear in both halves, which makes the result look a little better.

For these reasons the lowest result is called "No strong signs", never "Safe".

To repeat the measurement, download both collections and run:

```
node eval/run.js path/to/phishing_pot/email path/to/normal test
```

## Run it

You need Node.js 20 or later. There is nothing to install.

```
npm start        # opens the page at http://localhost:4173
npm test         # runs the tests
node cli.js samples/password-expiry.eml --own larkfield.example --event clicked
```

The command also accepts `--json`, `--csv` and `--reply`. Its exit code is 0 for no strong signs, 1 for suspicious and 2 for likely phishing, so a script can use it.

## How it is built

| File | Job |
|---|---|
| `src/mime.js` | Turns raw bytes into headers, text and attachments |
| `src/msg.js` | Reads Outlook files: the compound file format, compressed RTF and HTML inside RTF |
| `src/disguise.js` | Finds and undoes tricks that hide words |
| `src/words.js` | Phrases in five more languages |
| `src/domains.js` | Finds who owns a domain, and spots imitations |
| `src/links.js` | Finds links and where they really go |
| `src/rules.js` | The 42 checks, one small object each |
| `src/analyse.js` | Runs the checks and works out the score |
| `src/batch.js` | Compares many emails and groups the ones from one attack |
| `src/report.js` | Ticket, reply, next steps and indicators |
| `web/` | The page |
| `web/training.js` | The ten training emails, their answers and the scoring |
| `sw.js` | Keeps a copy of the app for offline use |
| `eval/` | The measurement script |

It is plain JavaScript with no dependencies. The sample emails are invented. The Outlook reader was checked against 57 real `.msg` files: every attachment matched the output of the independent `olefile` library.

## Accessibility

The welcome page, training test and results were checked with axe-core against WCAG 2.2 A and AA rules in light and dark mode, with no problems found. Automatic checks cannot find everything, so this is not a full audit. The typeface, Atkinson Hyperlegible, keeps 1, l, I, 0 and O easy to tell apart, which matters when you read a suspicious address.

## Limits

- It trusts the checks recorded by the receiving mail server. It does not repeat SPF or DKIM itself.
- It does not visit links or look up domains, because that could alert the sender or leak private data.
- Wording checks cover English, German, French, Spanish, Portuguese and Dutch.
- In older `.msg` files that are not Unicode, text in some languages, such as Japanese, may not display correctly.

## About

A portfolio project by [Mahyad Mirzabagheri](https://mahyad.uk/), built with an AI coding assistant.

## Licence

MIT. The Atkinson Hyperlegible fonts are under the SIL Open Font License (`web/fonts/LICENSE`). One test file comes from another project under the Apache License (`test/fixtures/NOTICE.txt`).
