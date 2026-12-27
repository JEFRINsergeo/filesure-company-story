# FileSure — Company Story

A static, single-page company report built from filing records. It shows an overview, a financial dashboard, SVG
charts, a filing timeline, a plain-language company story, data anomalies and the handling rules behind every number.

Built with HTML5, CSS3, vanilla JavaScript, JSON and inline SVG. There are no frameworks, no paid APIs, no backend
and no external network requests.

> The supplied data file says: **“This company and every figure are made up.”** The app shows this note on the page.

## Features

- **Company overview** — company name, incorporation date, initial directors, reporting period and filing record count.
- **Financial dashboard** — latest revenue, latest profit, profit margin, revenue growth and profit growth, with warnings
  when a growth figure depends on flagged data.
- **Financial charts (SVG)** — revenue and profit by financial year. Profit bars are green above zero and red below zero.
  Missing years are shown as dashed gaps, not zero. Tooltips on hover, tap and keyboard focus explain every value,
  its filing, its unit conversion, revisions and warnings. Long histories scroll horizontally.
- **Company timeline** — every filing in date order: incorporation, share allotment, loan registration, loan repayment,
  director changes, accounts filings, revised accounts (primary and superseded), annual returns, plus a gap marker for
  a missing year and an "Undated records" section for invalid dates.
- **Company story** — a year-by-year narrative for a business owner, generated only from the records.
- **Data anomalies** — duplicate S1081, revised FY 2021-22 accounts (S1166 and S1171), missing FY 2020-21 accounts,
  loan repayment dated before loan registration, unusual revenue movements in FY 2022-23, FY 2023-24 and FY 2024-25,
  the FY 2023-24 unit label that looks like crores, and mixed units. Each card explains what was found and how it is handled.
- **Revenue movement check table** — every year-on-year revenue change with its status.
- **Data quality and methodology** — conversion table, worked examples from the file and handling rules.
- **Error handling** — empty file, invalid JSON, missing properties, wrong types, missing or unsupported units,
  missing financial values, invalid dates, duplicate IDs, malformed records and long histories. The app shows a
  readable message instead of crashing.

## Normalized figures from the supplied file

All amounts are shown in **₹ lakh**:

| Rule | Example |
| --- | --- |
| INR (rupees) ÷ 100,000 | S1014: 1,840,000 rupees → ₹18.4 L |
| Lakhs × 1 | S1042: 96.4 → ₹96.4 L |
| Crores × 100 | S1204: 6.38 → ₹638.0 L |

Key results on the supplied file:

- 19 records in the file, 18 unique (1 duplicate removed), 8 primary accounts years, 1 superseded accounts record.
- Reporting period: FY 2016-17 to FY 2024-25. Accounts are missing for FY 2020-21.
- Latest year FY 2024-25 (S1266): revenue ₹1,124.6 L, profit ₹102.3 L, margin 9.1%.
- FY 2021-22 uses revised filing **S1171** (revenue ₹412.9 L, profit ₹29.8 L). **S1166** is kept in the timeline as superseded.
- FY 2023-24 (S1239) is kept **as reported** (₹8.91 L revenue, ₹0.77 L profit) and flagged: the label says lakhs, but the
  figures fit a filing in crores (₹891 L revenue, ₹77 L profit). Growth figures that use FY 2023-24
  (+12,521.8% revenue, +13,185.7% profit) are shown as reported with a warning. The hypothetical crore reading
  (+26.2% revenue growth) is stated only in the explanation and is not used in any calculation.
- S1190 (loan repaid, 30 June 2019) is dated 204 days before S1102 (loan registered, 20 January 2020). Both dates are kept.
- No figure is invented, silently corrected or filled with zero.

## Project structure

```
filesure-company-story/
    index.html              page shell and static section frames
    styles.css              minimal financial dashboard styling, responsive rules
    app.js                  data logic, story builder, chart geometry, rendering (pure functions exported for tests)
    data/
        filings.json        source of truth (copy of the supplied file, unedited)
    tests/
        run-tests.js        core logic tests (Node built-ins only)
        browser-check.js    real Chrome/Edge check with the DevTools protocol (no npm packages)
        fixtures/           small files for error-state checks
    ai-chats/
        README.md           how to preserve the unedited conversation history
        001-user-brief.md   the original brief, copied verbatim
    README.md
    .gitignore
```

## Run locally

`fetch()` cannot read a local JSON file when a page is opened with `file://`. Use any small static server from the
project folder:

```bash
cd filesure-company-story
python -m http.server 8000
```

Then open <http://127.0.0.1:8000/>. Other options: `npx serve .` or `php -S 127.0.0.1:8000`.

If the page is opened directly from a file, it shows a clear message with these instructions instead of failing silently.

To view another data file without editing the default one, use the `?data=` parameter, for example
`http://127.0.0.1:8000/?data=tests/fixtures/messy.json`.

## Tests

```bash
node tests/run-tests.js        # core logic: conversions, calculations, duplicates, revisions, gaps, charts, errors
node tests/browser-check.js    # real headless Chrome/Edge: rendered page, tooltips, mobile 375px, error states, console errors
```

- `run-tests.js` needs only Node. It covers unit conversion, financial calculations, duplicate detection, revised
  filing selection, missing-year handling, timeline sorting, chart geometry, tooltip data, story text, bad JSON,
  empty JSON, missing properties, unsupported units, invalid dates, conflicting duplicates and a 600-record history.
- `browser-check.js` needs Node 22+ and Chrome or Edge installed (set `CHROME_PATH` if it is not found automatically).
  It starts its own local server, opens the site headless, moves the real mouse over chart bars to read tooltips,
  checks the mobile layout at 375px, checks the empty/invalid/empty-list/messy/missing-file states, and fails on any
  uncaught JavaScript error, console error or failed resource.
  It saves full-page screenshots in the system temp folder (`filesure-shots`).

## GitHub Pages

The site is ready for free GitHub Pages hosting. It uses only relative paths, so it works from a repository root or
a project sub-path such as `https://<user>.github.io/<repo>/`.

1. Create an empty repository on GitHub.
2. In the `filesure-company-story` folder, initialise Git and push the files (commands below are for you to run when
   you are ready — this project was not pushed or deployed):
   ```bash
   git init
   git add .
   git commit -m "Build FileSure Company Story"
   git branch -M main
   git remote add origin https://github.com/<user>/<repo>.git
   git push -u origin main
   ```
3. On GitHub, open the repository → **Settings** → **Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
5. Wait for the workflow to finish. The site is at `https://<user>.github.io/<repo>/`.

No build step and no `.nojekyll` file are needed (there are no folders that start with an underscore).

## Adding or changing data

Keep the same shape as `data/filings.json`:

- Top level: `"company"`, optional `"note"`, `"filings"` array.
- Accounts records: `id`, `form: "Accounts"`, `filed`, `financial_year: "YYYY-YY"`, `unit`
  (`rupees`/`inr`, `lakhs`, `crores`), `revenue`, `profit`. Add `"note": "Revised"` for a revised filing.
- Other records: `form` values such as `Incorporation`, `Annual return`, `Share allotment`, `Loan registered`,
  `Loan repaid`, `Director left`, `Director joined`, with their own fields.
- Dates: `YYYY-MM-DD` or `DD/MM/YYYY`.
- Other amounts: `capital_inr`, `raised_inr`, `amount_inr` are always treated as rupees.

New anomalies are detected by the same rules in `app.js` (duplicate IDs, multiple accounts for one year, gaps between
the first and last financial year, repayment before registration, large revenue movements, a unit label that does not
fit its neighbours, mixed units).

## Known limitations

- The dataset is small and explicitly fictional. The app reports only what the file says.
- The FY 2023-24 unit label cannot be resolved from the file; the app flags it and keeps the reported values.
- Annual returns are on record for only three years (FY 2016-17, FY 2017-18, FY 2022-23). The app does not decide
  whether a missing annual return is a compliance problem.
- Growth is calculated against the immediately previous financial year only. When that year is missing or flagged,
  the card says so instead of guessing.
- The timeline holds gap markers dated at the financial year end (31 March). These are markers, not filings.
- `tests/browser-check.js` needs Chrome or Edge; it is not part of the website.

## AI chat history

`ai-chats/001-user-brief.md` is the original brief, copied verbatim. The assistant conversation was not reconstructed
or edited for this folder. To keep the full history, export the chat from the app and add the unedited export to
`ai-chats/` as described in `ai-chats/README.md`.
