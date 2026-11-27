# CampusFest Growth Center: RISA Growth APM assignment, Challenge A (attendee growth)

**Candidate:** Anoop Kumar Singh · 23CH10005 · IIT Kharagpur
**Challenge:** A, maximise verified attendance · **City:** Bengaluru · **Target:** 3,700 base / 5,000 stretch verified unique external attendees

| Deliverable | Where |
|---|---|
| Strategy deck (cover + 3 slides) | `Anoop_Kumar_Singh_23CH10005_RISA_Growth_APM.pdf` (a 3-slide version without the cover is also provided) |
| Working product (dashboard + campaign/task manager + AI analyst) | live as a Claude Artifact: https://claude.ai/artifact/BEqt1wD2vWTV2h5QuX4Skx (sign in to Claude to use the AI analyst); the same code deploys to Vercel with Gemini (§8) |
| README (this file) | research, assumptions, calculations, data sources, framework, setup, tools, limitations |

---

## 1. What the product does

A command centre the festival team uses every day:

| Tab | Measure | Diagnose | Decide | Execute |
|---|---|---|---|---|
| **Overview** | targets vs actuals (identified, registered, verified visitors, spend vs budget), full funnel, cumulative pace vs goal, registration-status mix | data-quality exclusions shown | pre-event projection | – |
| **Campaigns** | per-campaign funnel and unit economics (spend, CTR, identified, registered, confirmed, attended, show-up, cost per registration, cost per verified visitor) | sortable, per-campaign weekly spend vs registrations | scale/change/stop call per row | edit status, owner, planned budget, end date; add tasks; **create new campaigns** |
| **Diagnose** | – | weakest funnel stage per campaign vs blended; cost vs blended; show-up / cancel / opt-out rates; weekly registrations by campaign | – | – |
| **Decide** | – | – | scale/change/stop recommendations from **editable rules**; budget what-if simulator | turn any recommendation into a task |
| **Tasks** | overdue count | – | – | kanban (to do / doing / done), owners, deadlines, priority, filters; overdue judged against the dashboard date |
| **Data & targets** | – | – | – | edit target versions and budgets; edit, add or delete daily campaign activity; **import a changed workbook**; export or reset changes; change log |
| **2026 Bengaluru plan** | the base / stretch model from slide 1, editable | peak-day capacity check | – | save plan assumptions |
| **AI analyst** (side panel) | answers from live data | finds bottlenecks, compares campaigns | recommends with evidence; runs what-ifs | proposes tasks / campaign changes, **user confirms**, then saved |

**Time travel:** the "Data as of" date recomputes everything as at the end of that day (IST): targets in force, registration status, spend, attendance. This lets you replay the campaign week by week.

**Every change updates the analytics:** editing a day's spend, a target, a campaign status or a task immediately changes the KPIs, charts, recommendations and the chatbot's answers. Changes persist (see §6).

---

## 2. Data handling (the rules the dataset asks for)

Source: `source-data/CampusFest2025_Attendee_Growth_Dataset.xlsx` (the RISA Challenge A dataset, kept unchanged for testing), converted to `data/campusfest2025.json` with `ISO-8601 +05:30` timestamps. All metric logic is in `js/engine.js`.

| Rule from the dataset README | How the engine applies it |
|---|---|
| A selected date = end of that day in IST | `endOfDay(d) = d 23:59:59.999+05:30`; every record is filtered by its own timestamp |
| Exact repeated IDs are import retries | dedupe `activity_id` (2 rows), `history_id` (4), check-in `event_id` (20), plus interactions and registrations |
| Latest eligible status version per registration | for each `registration_id`, the latest `effective_at` ≤ date (tie broken by `history_id`) |
| Only admitted + verified records are attendance | `result = admitted AND verification = verified` |
| Targets apply to distinct external people | joins on `person_type = external` (85 internal / staff / test people excluded) |
| A new registration or status is not a new person | distinct `person_id` everywhere |
| Reach / sessions / opens are not unique people | shown as "platform counts" only; never summed into people |
| Empty check-in campaign = unattributed | 125 walk-ins shown as "(unattributed)" |
| Targets change over time | target version in force at the selected date (launch plan → revised plan on 15 Mar) |

**Verified against an independent pandas calculation** (same numbers at 20 Apr and at 14 Mar):

| Metric (20 Apr 2025) | Value |
|---|---|
| Marketing spend | ₹2,74,000 (91.3% of ₹3,00,000) |
| Identified external people | 3,625 (goal 3,600) |
| Registered external people | 2,800 (goal 3,200) |
| Final status | 2,500 confirmed · 183 cancelled · 88 waitlisted · 29 interested |
| Verified unique external visitors | **2,050** (goal 2,200) = 1,925 registrants + 125 walk-ins |
| Show-up of registrants | 68.75% (875 no-shows) |
| Cost per verified visitor | ₹134 |
| Peak day | 1,430 unique visitors on 12 Apr (69.8% of total) |

Per campaign (cost per verified visitor · show-up): Student Referrals ₹69 · 78.6% · Organic Search ₹72 · 78.0% · College Partnerships ₹81 · 85.6% · Community Groups ₹97 · 82.5% · Campus Ambassadors ₹108 · 75.0% · Paid Social ₹274 · 50.0% · Creator Partners ₹337 · 50.0%.

---

## 3. Research and sources

| Tag | Fact | Source |
|---|---|---|
| R | Bengaluru Urban has **1,106 colleges**, the most of any district in India (Jaipur ~703, Hyderabad 491, Pune 475) | AISHE 2021-22 via [Statista](https://statista.com/statistics/1063133/india-number-of-colleges-by-major-district) and [Deccan Herald](https://deccanherald.com/india/bangalore-urban-district-tops-list-with-highest-number-of-colleges-1186213.html); Karnataka 4,430 colleges ([The South First](https://thesouthfirst.com/pti/karnataka-has-3rd-highest-number-of-colleges-in-india-aishe-report/)) |
| R | Peer Bengaluru fests report ~2,000–2,400 footfall | IIIT-Bangalore fest, 2,400+ ([SME Street](https://smestreet.in/education/iiit-bangalores-annual-techno-cultural-fest-synergy-shined-with-innovation-and-collaboration-10648517)); ABBS Regalia 2026, 2,000+ ([Education21](https://education21.in/abbs-bengalurus-regalia-2026-sees-an-impressive-footfall-attracts-2000-students/)); Mount Carmel's Esplendida ~15,000 (older, [Citizen Matters](https://citizenmatters.in/3208-money-and-technology-jazz-up-college-fests)) |
| H | All historical numbers (2,050 attendees, channel costs, show-up, registration curve) | RISA CampusFest 2025 dataset (synthetic), computed by the engine |
| A | Everything else (pool sizes, yields, show-up targets, costs, confidence weights) | assumptions, listed in §4 |

**Why Bengaluru:** the densest student market in India (1,106 colleges in one district), strong club and society culture that suits the best-performing 2025 channels, and nearby cities (Mysuru, Tumakuru, Hosur…) close enough for group delegations.

---

## 4. Calculations

### 4.1 Funnel model (slide 1). Yield = registrations ÷ reported reach

| Audience | Reach (base / stretch) | Yield | Registrations | Show-up | Attendees |
|---|---|---|---|---|---|
| Bengaluru students | 590,000 / 790,000 | 0.55% / 0.54% | 3,245 / 4,266 | 80% / 82% | 2,596 / 3,498 |
| Nearby-city students | 205,000 / 280,000 | 0.49% / 0.48% | 1,005 / 1,344 | 70% / 75% | 704 / 1,008 |
| Local concert audience | 40,000 / 50,000 | 0.63% / 0.60% | 252 / 300 | 80% / 83% | 202 / 249 |
| Other Indian students (online qualifiers) | 65,000 / 80,000 | 0.11% / 0.18% | 72 / 144 | 69% / 69% | 50 / 99 |
| **Total** | 900,000 / 1,200,000 | 0.51% / 0.50% | **4,574 / 6,054** | 77.7% / 80.2% | **3,552 / 4,854** |

+ walk-ins (2025: 125 [H]; assumed 150 / 165) → **3,702 base · 5,019 stretch**.

Example: 590,000 × 0.55% = 3,245 registrations; × 80% = 2,596 attendees.

**Benchmark [H]:** 666,297 reported reach → 2,800 registrations = 0.42% yield; 1,925 / 2,800 = 68.75% show-up.

**Why yield and show-up improve:** Paid Social + Creators were 55.5% of 2025 spend (₹1.52L of ₹2.74L) but delivered 25.1% of attendees (515 of 2,050) at ₹295 each with 50% show-up. The five efficient channels delivered 1,410 attendees for ₹1.22L (₹87 each) with 75–86% show-up. The plan moves money from the first group to the second and adds a show-up programme.

**Downside cases:** show-up stays at 68.75% → 4,574 × 0.6875 + 150 = 3,295 (+61%). Yield stays at 0.42% → 900K × 0.42% × 77.7% + 150 ≈ 3,090.

**Addressable audience (~2.29 lakh) [A]:** Bengaluru students 1,23,500 (80 colleges × ~1,544) · regional students 72,000 (72 colleges in 10 cities × ~1,000) · **local public (concert & live-music fans) 8,000** = ~40 partner fan clubs, venues and meetups × ~200 active members each · national students 25,000 (70 institutions × ~357). Total 2,28,500. Base 3,700 = 1.6% of the pool; stretch 5,000 = 2.2%. The public pool is kept deliberately small: it is reached only through partner communities selling the night shows.

### 4.2 Budget (consistent across slides 1 and 2 and the app's plan tab)

By audience segment (slide 1):

| Segment | Base | Stretch |
|---|---|---|
| Bengaluru students | ₹2.55L | ₹3.70L |
| Nearby-city students | ₹0.75L | ₹1.10L |
| Local concert audience | ₹0.20L | ₹0.30L |
| Other Indian students | ₹0.10L | ₹0.20L |
| Walk-ins, retargeting and reserve | ₹0.60L | ₹0.70L |
| **Total** | **₹4.20L** | **₹6.00L** |

By growth bet (slide 2, base): attendee journey ₹30K + championship ₹70K + ambassador and creator network ₹95K + open-for-all experiences ₹60K + city prelims ₹75K = **₹3.30L**, plus ₹0.90L always-on marketing and reserve = **₹4.20L**. The two views split the same budget two ways.

| Unit cost | Base | Stretch |
|---|---|---|
| Cost per verified attendee | ₹4,20,000 ÷ 3,702 = **₹113** | ₹6,00,000 ÷ 5,019 = **₹120** |
| Cost per registration (plan) | ₹4,20,000 ÷ 4,574 = **₹92** | ₹6,00,000 ÷ 6,054 = ₹99 |
| Extra attendees bought by the stretch | – | ₹1,80,000 ÷ 1,317 = ₹137 each |

### 4.3 Capacity

Peak-day share in 2025 = 1,430 ÷ 2,050 = 69.8%. Planning rule: peak-day use of the venue stays at or below 75% for safe entry and queues [A].

| Scenario | Unique attendees | Peak day (69.8%) | Venue capacity / day | Peak-day use |
|---|---|---|---|---|
| 2025 actual | 2,050 | 1,430 | – | – |
| Base | 3,700 | 2,583 | 4,000 | 65% |
| Stretch | 5,000 | 3,490 | 5,000 (upgrade, confirmed at the week-6 gate) | 70% |

On a 4,000-person venue the stretch would run at 87% on the peak day, so the larger venue is one of the three week-6 gate conditions.

### 4.4 Week-6 gate

2025 cumulative registrations by week: W4 22.3% · W6 41.9% · W8 57.4% · W10 81.6% [H]. Base plan 4,574 × 41.9% ≈ **1,920 registrations by W6**. The stretch budget (₹1.8L) is released only if registrations ≥ 1,920, blended cost per registration ≤ ₹95, and a 5,000-capacity venue is confirmed.

---

## 5. Prioritisation framework (slide 2)

**Score = incremental attendees × confidence ÷ cost (₹ thousands)**, i.e. expected verified attendees per ₹1,000. Confidence (0.6–0.75) reflects how closely a bet resembles a 2025 channel that worked [A]. Tiers: Double down ≥ 3.5 · Invest 2.5–3.5 · Test first < 2.5.

| Rank | Bet | Lever | +Attendees (base / stretch) | Confidence | Cost | Score | Evidence / rationale |
|---|---|---|---|---|---|---|---|
| 1 | Attendee journey programme (reminders 14/3/1 days out, QR pass, schedule, travel guide) | show-up | 400 / 650 | 0.70 | ₹30K | **9.3** | 875 registrants (31%) did not attend in 2025 [H] |
| 2 | Inter-college championship (rolling trophy, points for wins, entries and verified attendance) | conversion | 400 / 750 | 0.75 | ₹70K | 4.3 | college partnerships: ₹81 per attendee, 85.6% show-up [H] |
| 3 | Ambassador and creator network (120 tiered ambassadors, sponsor internships for top performers; creators paid per verified registration) | reach | 450 / 850 | 0.65 | ₹95K | 3.1 | ambassadors ₹108, creators ₹337 per attendee in 2025 [H]; pay for results |
| 4 | Open-for-all experiences (treasure hunt, speed-friending, gaming, open workshops, indie concert evenings, squad passes) | conversion | 300 / 550 | 0.60 | ₹60K | 3.0 | gives non-competitors a reason to come [A] |
| 5 | City prelims with direct entry (six nearby cities + Bengaluru zones; two pilots first) | reach | 300 / 600 | 0.60 | ₹75K | 2.4 | new audience beyond Bengaluru [A] |

Contributions add to 1,850 (base) / 3,400 (stretch); minus ~200 / 450 people counted by more than one bet = **+1,650 / +2,950** → 3,700 / 5,000. By lever: reach +700 net (slide 1 bridge: +699), conversion +550 net (+546), show-up +400 (+407).

**Deprioritised or rejected:** broad paid social → retargeting only (₹274 per attendee, 50% show-up); the 2025 creator model → pay per registration (₹337 per attendee); a celebrity headliner → rejected (high fixed cost, crowd risk on the busiest day); national outreach → online qualifiers only (0.11% yield in the plan).

**Decision rules (slide 3):** attendee journey: scale at ≥ 70% reconfirmation, stop below 50% after two rounds · championship: scale at ≥ 40 colleges by week 3, stop below 20 by week 6 · network: scale at ≤ ₹80 per verified registration, stop above ₹110 · experiences: scale at ≥ 600 public sign-ups by week 6, cut to one evening below 300 · prelims: scale at ≥ 80 registrations per city, stop below 40 in both pilot cities.

---

## 6. Persistence

- **Claude Artifact (live link):** every change (campaign edits, new campaigns, tasks, targets, daily activity, rules, plan) is saved to the signed-in viewer's private document in the artifact store and also in the browser, so it survives reloads and follows the viewer across devices. Viewers who cannot write to the store (for example outside viewers on a public link) keep their changes in their own browser. The sidebar says which mode is active.
- **Vercel:** changes are saved in the visitor's browser (IndexedDB). Optional shared mode: connect an Upstash Redis / Vercel KV store and `api/state.js` keeps one shared copy for everyone.
- **Swap the dataset:** *Data & targets → Swap the dataset* accepts a workbook with the same sheet names as the RISA file (e.g. a changed copy) and recomputes everything; *Back to original dataset* restores the RISA data. *Reset all changes* clears edits.

---

## 7. The AI growth analyst

**Design:** the model decides which tools to call; **the tools run in the browser against the current data, including saved edits and imported workbooks**, so answers change when the data changes. Two interchangeable backends share the same 14 tools and the same rules (`SYSTEM` in `js/chat.js`):
- **Claude** when the app runs as a Claude Artifact: the page calls Claude through the artifact runtime (`claude.use('sample')`) and passes the tools as page functions. The first question asks the viewer to allow it; usage is the viewer's own.
- **Gemini** when deployed on Vercel: `api/chat.js` holds the API key and forwards function-calling requests; it never sees a cached copy of the data.

| Tool | Purpose |
|---|---|
| `get_overview` | headline numbers, targets, % of target, status mix, exclusions |
| `get_campaign_table` | per-campaign funnel and unit economics, sortable |
| `get_series` | daily / weekly trends, per campaign, cumulative option |
| `diagnose_bottlenecks` | weakest stage per campaign vs blended |
| `get_recommendations` | scale / change / stop with the team's rules |
| `simulate_budget_shift` | budget what-if with a labelled diminishing-returns assumption |
| `get_projection` | pre-event run-rate projection with a labelled show-up assumption |
| `query_data` | flexible count / distinct / sum / avg with filters and group-by over any table (for unfamiliar questions) |
| `calculate` | exact arithmetic (the model is told to use it for every ratio) |
| `get_tasks` | tasks with overdue flags |
| `get_data_notes` | definitions, coverage dates, and a list of what the data **cannot** answer |
| `get_2026_plan` | the slide 1 and 2 plan (segments, base / stretch totals, ranked bets, week-6 gate), labelled as assumptions |
| `propose_task`, `propose_campaign_update` | create a confirmation card; nothing changes until the user clicks **Confirm** |

**Guardrails in the system prompt:** never answer from memory; use tools for every number; use `calculate` for maths; respect the attendance and reach definitions; label assumptions; say plainly when the data cannot answer and what data would be needed; never claim a change happened before the user confirms; keep follow-ups in context.

**Demo workflow (insight → action):**
1. "Which campaign should we stop?" → Creator Partners: ₹337 per attendee (2.51× blended ₹134), 50% show-up.
2. "What if we move ₹20,000 from it to College Partnerships?" → lose ~59, gain ~198, **net ≈ +138 attendees**. The answer states that it assumes the receiving campaign is 25% less efficient at the margin.
3. "Create a task for Nisha to pause new creator spend." → a confirmation card appears → **Confirm** → task saved, visible on the Tasks board, persists after reload.
4. Follow-up: "And its show-up rate?" → stays on Creator Partners.
5. Unanswerable: "What share of attendees were women?" → the dataset has no gender field; it offers what the data can show instead.

---

## 8. Setup and deployment

No build step: static files plus two Vercel serverless functions (Node 18+).

**Live now (Claude Artifact):** https://claude.ai/artifact/BEqt1wD2vWTV2h5QuX4Skx. It is published from `artifact-index.html` (the same app; the page body without the document wrapper, as the artifact host requires) with `styles.css`, `js/*` and `data/campusfest2025.js`. Share it from the artifact's Share menu; reviewers sign in to Claude to use the AI analyst.

```
index.html, styles.css, js/        front end (ES modules, Chart.js from cdnjs)
data/campusfest2025.js(on)         RISA dataset converted to JSON (the .js module is what the app imports)
source-data/*.xlsx                 original RISA workbook (unchanged)
api/chat.js                        Gemini proxy (keeps the key server-side)
api/state.js                       optional shared persistence (Upstash / Vercel KV)
```

**Deploy on Vercel (about 5 minutes):**
1. Push this folder to a GitHub repository (or drag it into a new Vercel project).
2. Vercel → **Add New → Project** → import the repo. Framework preset **Other**; no build command; output directory = root.
3. **Settings → Environment Variables:** `GEMINI_API_KEY` = a free key from [Google AI Studio](https://aistudio.google.com/apikey). Optional: `GEMINI_MODEL` (default tries `gemini-2.5-flash`, then `gemini-flash-latest`).
4. Optional, shared saved changes: **Storage → Upstash for Redis** (or Vercel KV) → connect to the project; this sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` automatically.
5. Redeploy. Anyone with the URL can use it, no login.

**Run locally:** `python3 -m http.server 4173` in this folder → http://localhost:4173. The dashboard works fully; the chatbot needs the Vercel function (or `vercel dev`).

---

## 9. Testing done

- Engine numbers match an independent pandas calculation at two dates (20 Apr and 14 Mar 2025): spend, registrations, status mix, visitors, per-campaign cost and show-up.
- In-browser self-test (`?selftest=1`) runs every chatbot tool on live data: e.g. overview 2,050; top cost per visitor Creator Partners ₹337 and Paid Social ₹274; Paid Social bottleneck impression→click (2.1% vs 3.1%); budget what-if net +138; unknown tool and unknown campaign return clear errors.
- UI tested in Chrome: editing one Paid Social day by +₹50,000 changed total spend to ₹3,24,000 and Paid Social cost per visitor to ₹421; the change survived a reload; reset restored ₹2,74,000.
- **Not tested here:** the live Gemini call needs an API key on Vercel. On the Claude Artifact the analyst needs the owner's one-time permission click, so the full chat workflow in §7 must be run once by a signed-in user.

---

## 10. Tools used

- **Claude (Anthropic)**, used as a coding and analysis assistant for the engine, UI, chatbot design, data verification and deck drafting. All numbers were re-computed and checked against the raw dataset.
- **Claude (artifact runtime)**: the embedded analyst on the live link. **Google Gemini API** (free tier via AI Studio): the analyst on a Vercel deployment.
- **Vercel** (Hobby): hosting + serverless functions. **Upstash Redis** (free, optional): shared persistence.
- **Chart.js 4.4.1** (cdnjs) for charts; **SheetJS 0.18.5** (cdnjs) for workbook import.
- Python (pandas, openpyxl) for dataset conversion and independent verification; headless Chrome for the PDF.

Nothing was copied from templates; all code in this repository was written for this assignment.

---

## 11. Known limitations

- 2026 numbers are a plan built on 2025 synthetic data plus labelled assumptions; pool sizes, yields and costs need validating in the first two weeks of the pilot.
- Attribution follows the dataset (recorded acquisition campaign); multi-touch attribution is not modelled.
- The budget what-if uses average cost plus a fixed diminishing-returns factor; real marginal curves are unknown.
- Without a shared store, changes are per browser. With the shared store, there are no user accounts, so anyone with the link can edit (fine for a demo, not for production).
- An imported workbook stays in the importing browser only (too large for the shared store).
- On the Claude Artifact, the analyst works only for viewers signed in to Claude who allow it; the dashboard works for everyone who can open the link.
- Chatbot quality depends on the model; tools keep numbers grounded, but the wording is model-generated. If the AI service is unavailable, the dashboard still works.
