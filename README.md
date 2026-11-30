# Balter, What's Up — Daily 9am Meeting

Password-gated via a Cloudflare Worker. See the walkthrough in chat for full
setup steps. Quick reference:

- `src/worker.js` — checks a signed session cookie on every request, serves
  `/login`, `/logout`, and falls through to the static site in `public/`
  once authenticated.
- `public/index.html` — the dashboard itself (syncs from the 9am Google Sheet).
- `public/weekly.html` — **Weekly Ops** page (linked from the "Weekly Executive Summary"
  button on the daily page). Reads the chosen day plus the 6 days before it from the
  sheet, groups the ticked Executive Summary points by section, shows an AI summary per
  section above the original points, and builds the weekly email (same format as the
  daily one). Each tile can redo its own AI summary, summaries can be edited by hand,
  and individual points can be removed (and restored); edits and removals are saved in
  that browser per week and are reflected in the email. Days without a tab (e.g. weekends) are skipped and shown as "no tab".
- The daily page's Executive Summary card is an AI summary (redo / edit) written from the Key Points and the Wins, saved per day in the browser and included in the handover email. The ticked sheet rows are listed in the Key Points card below it.
- `POST /api/summarize` — password-gated Worker route that writes the AI summaries.
  By default it uses Workers AI via the `AI` binding in `wrangler.jsonc` (no key needed).
  To use Claude instead, add a Worker Secret `ANTHROPIC_API_KEY` (optionally a Text
  variable `ANTHROPIC_MODEL`); it is used automatically when present. Keys never reach
  the browser. If AI fails, the page still shows the original points.
- Secrets required in the Worker (Settings → Variables and Secrets, type
  **Secret**): `SITE_PASSWORD`, `SESSION_SECRET`.

## Local dev

```
npm install
npm run dev
```

Note: the session cookie is marked `Secure`, so login won't persist under
plain `http://localhost` — test the real login flow after deploying, or
temporarily view the rendered `/login` page locally without submitting it.

## Deploy

Connected via Cloudflare Workers Builds (Git integration) — push to the
connected branch and Cloudflare builds and deploys automatically. No
drag-and-drop; Workers Builds is required since this runs a Worker script,
not just static assets.

AI summaries are written only from the text typed into each point (plus its section name and day); the sheet's field/prompt names are never sent to the AI.

Weekly Ops also has an annual production gauge (fermenter graphic, default target 14,000,000 L, editable on the page; shown in the weekly email as a PNG image of the fermenter). The packaged-to-date litres are typed into the field and saved in that browser.

## Newsletter page (`public/newsletter.html`)

Linked from the "Newsletter" button on the 9AM page. It reads every day's tab for a calendar month (default: the previous month), combines the Key Points and Wins (repeats merged), and uses the AI route `POST /api/newsletter` for: Balter Legend of the Month shortlist, a summary for the chosen person, a month-in-review summary, topic ideas for "Around the Brewery", and an item per chosen topic. All AI output can be redone or edited, and is saved per month in the browser.

"Export to Slides" builds a `.pptx` in the browser (self-hosted `public/vendor/pptxgen.bundle.js`, Lexend font, assets in `public/assets/`) laid out like the "Around the brewery" slides in the September deck: black slide, three coloured cards per slide, photo placeholder, label, headline, ~70 words. Upload it to Google Drive and open it with Google Slides.

## Weekly Ops: annual target and end-of-year projections

- The Weekly Ops page shows the annual production target (read-only; the packaged total is entered on the Daily 9AM page).
- Drop the Live Brewery Board `.xlsx` onto the box on that page. It is read in the browser (nothing is uploaded) using the vendored SheetJS reader in `public/vendor/xlsx.mini.min.js`. Per day it sums the Cartons (rows 36-39) and Kegs (rows 40-43) quantities, and keeps only the board's latest year in this browser's localStorage (`balter_lbb_v1`).
- Two projections: packaged total + the board's plan to its last day (+ remaining days at the year's average), and packaged total + the year's average weekly volume x weeks left. Litres per carton (6 = 16 x 375 mL) and per keg (49.5) are editable under "Conversion assumptions".
- Both projections are included in the weekly email once a board has been loaded.

## Look & feel (16 Nov 2026)
All three pages share `public/theme.css` (loaded after each page's own styles), matching the Daily Packaging Handover site: Lexend (`public/fonts/`), white canvas, rising mint bubbles (`public/bubbles.js`), sticky four-colour top bar, top-accent-bar cards, `.btn` styling, favicons + `manifest.json`. The login page uses the same style; only the font and favicon are served before login. To tweak the look site-wide, edit `theme.css`.

## Monthly KPI page (`public/kpi.html`)
Linked from the "Monthly KPI" button on every page. Reads every day's tab for a month (default: the previous month; use the month picker for any earlier one, or `?month=YYYY-MM`) and pulls out every handover entry that may have affected a KPI: anything marked red/amber, anything written in the problem-flagging rows (Critical repairs - Stop Production, Current Blocked Stock, equipment downtime, delays, complaints, incidents…), and any entry mentioning losses, shutdowns, stop work, bad/dumped batches, breakdowns, delays and similar. "Nil", "No incidents" and the LTI-days line are ignored. Entries are tagged by category, repeats across days are merged ("5–6 Oct (2 days)") and listed in date order; each can be removed. `POST /api/kpi` (Cloudflare Workers AI, or Anthropic if `ANTHROPIC_API_KEY` is set) writes an editable summary and a dated key-points list (also editable). Edits are saved per month in the browser; "Copy all" copies everything as text. The keyword rules are at the top of the "Monthly KPI" section of `kpi.html` (`CATEGORIES`, `FLAG_LABELS`).
The Monthly KPI page focuses on QC, Brew, Pack, Maintenance and Engineering; other teams only appear for serious events (stop work, bad batch, shutdown, loss, breakdown, safety incident) or a red flag. Staffing rows, people away/sick/covering shifts, busy days and drivers out on the road are ignored (rules: `STAFFING_LABEL`, `PEOPLE_TEXT`, `BUSY_TEXT`, `ON_ROAD_TEXT`, `FOCUS_TEAMS`). The events list has a By date / By area toggle.
"All good" / "running well" / "looking good" / "no issues" style entries are ignored (`POSITIVE`, `NEG_PROBLEM` in `kpi.html`) unless the same entry also reports a problem. The AI summary is a single factual paragraph of 50–80 words. Key points can be edited, removed, added and reordered (▲▼); "Redo summary from this list" calls `POST /api/kpi` with `mode: "summary"` and rewrites the summary to follow that list, most important first.
Routine QC/release entries ("plates all clear", "beer released", "passed micro", "in spec") are ignored too, unless the entry says something is not released/pending or failed.
An entry now needs context to appear: a problem keyword (or, for a red/amber row, a proper sentence). Bare tags such as "BBT 2 HAZY" are left out.
Vague comments with no detail ("few to get through", "lots on", "business as usual") are ignored (`VAGUE`).
The AI summary (70–120 words) must name each actual incident (date, area, equipment/tank/batch, duration or volume as stated) and may not use generic category statements; see `SPECIFIC` in `src/worker.js`.
QC - MONTHLY KPI tile now shows only Micro % and PhysChem % (edit `KPI_SECTIONS` in each page to change).

## Plan Attainment tab (`public/attainment.html`, merged 30 Nov 2026)
Merged in from the standalone *Production Plan Attainment* site; the "Plan Attainment" button sits in the top bar of every page. Same login and cookie as the rest of the site.
- **Data:** `GET /api/sheet` (Worker, behind the login) downloads the Weekly Production Plan Attainment workbook from Google as .xlsx and the page parses it in the browser. `SHEET_ID` is a plain variable in `wrangler.jsonc` (`vars`). If the sheet is shared "Anyone with the link" (Viewer) nothing else is needed. If it is ever made private, add an optional Worker **Secret** `GOOGLE_SERVICE_ACCOUNT_JSON` (service account shared on the sheet as Viewer). The Worker keeps a 60 s cache; the page re-reads every 5 minutes while visible and when you return to the tab; the refresh icon forces a re-read; an .xlsx upload fallback opens automatically if the sheet can't be reached.
- **Isolation:** the dashboard lives in a shadow root, so its styles and element ids can't clash with the other pages.
- **Parsing rules (unchanged):** tab pairs `Plan for WC ######` / `Attainment of WC ######`; day dates in row 2 (cols B,E,H,K,N,Q,T); labels `DME Brew`, `KRONES Brew`, `Cartons`, `Kegs` in column A; brews written `SKUX#`; carton/keg quantity = 3rd column of the day block; carton and keg totals are summed from the SKU rows (the board's weekly total cells are ignored). Colours: below = red, met = mint, exceeded = purple.
- **Email:** "Copy snapshot for email" (in the snapshot card) copies the four tiles as rich HTML + plain text, unchanged from the standalone site.
- **Security fix:** `wrangler.jsonc` now sets `assets.run_worker_first: true` so the login check runs for static files too (before, Cloudflare could serve page files without invoking the Worker). Only the Lexend font and the favicon are public (login page).

## Daily 9AM email switches

The Daily 9AM top bar has **Plan attainment** and **Annual target** switches (same as Weekly Ops). **On Mondays, Plan attainment turns itself on**; turn it off and it stays off for that day. On other days it follows the saved switch. It always reports the week prior to the current one (falling back to the latest week with data if that week isn't in the workbook). If the sheet can't be read the email still copies, without the tiles, and a message says so. **Annual target** (on by default) includes or leaves out the fermenter gauge. The tile code is `public/attainment-core.js` (a copy of the logic in `attainment.html`; update both if the sheet layout changes).

### Weekly Ops email switches

The Weekly Ops top bar has two switches, remembered per browser: **Plan attainment** (off by default) adds the Plan Attainment tiles to the weekly email, using the attainment week that contains the week-ending date (else the latest week with data); **Annual target** (on by default) includes or leaves out the annual production target gauge. Turning Annual target off also removes the End-of-year projection tile. Both apply to the HTML and plain-text email.

### The switches also change the page

On both Daily 9AM and Weekly Ops, **Plan attainment** shows or hides the attainment tiles (week prior) on the page itself, and **Annual target** shows or hides the production gauge (and, on Weekly Ops, the End-of-year projection card). What you see on the page is what goes in the email. Note: the packaged-litres entry box lives in the Daily gauge card, so switch Annual target back on to update it.
