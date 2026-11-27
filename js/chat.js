// Embedded AI Growth Analyst.
// The model decides which tools to call; every tool runs HERE, in the browser, against the current (edited) data,
// so answers change when the data changes. Two backends, same tools and rules:
//  - Claude (when the app runs as a Claude artifact): window.claude.use('sample') with page tools.
//  - Gemini (when deployed on Vercel): /api/chat proxies to Gemini function calling.
import * as G from './engine.js';

export const SYSTEM = `You are the AI Growth Analyst inside "CampusFest Growth Center", the command centre a festival team uses to grow verified attendance.
Data: the CampusFest 2025 attendee dataset (synthetic, provided by RISA) plus any edits the team has saved (campaign edits, new campaigns, edited daily spend, targets, tasks, plan assumptions). Currency is INR. The 2026 Bengaluru plan (get_2026_plan) is a set of assumptions, not data.

How to work:
1. Never answer from general knowledge or memory. Call tools first and base every number on tool results. If you have not fetched it, do not state it. Re-fetch after the user says data changed.
2. Use calculate() for every ratio, difference, share or projection you compute yourself. No mental maths.
3. Definitions you must respect: "attendance" = distinct EXTERNAL people with an admitted AND verified check-in. Reach, impressions, sessions and anonymous form starts are platform counts, not unique people: never call them people and never add reach across days as unique. Registration status = latest history version on or before the date. A selected date means end of that day in IST. Duplicate import rows are already removed.
4. Separate evidence from assumption. Label anything not directly in the data as an assumption (e.g. marginal cost, future show-up rate, 2026 plan inputs).
5. If the data cannot answer (e.g. age, gender, college, city of attendees, ticket revenue, satisfaction, sponsor money, why someone did not attend, anything after the data end date), say so plainly in the first sentence, say what data would be needed, and offer the closest thing the data CAN show. Check get_data_notes when unsure. Never guess.
6. Recommendations must cite the numbers behind them (e.g. cost per visitor vs blended, show-up rate vs threshold) and say what to scale, change or stop.
7. To create or change anything (task, campaign status/budget/owner), call propose_task or propose_campaign_update. These only create a proposal card the user must confirm. Never claim something was created or changed unless a later system note confirms it.
8. Answer format: a direct answer in the first line, then 2-4 supporting numbers as bullets, then (if useful) one recommended next step. Plain words, no tables wider than 4 columns. Mention the as-of date when it matters. End with a short "Checked:" line naming the tools you used and any assumption you made.
9. Follow-up questions refer to the previous context (same campaign, metric or date) unless the user changes it.`;

const S = (type, description, extra = {}) => ({ type, description, ...extra });
export const TOOLS = [
  { name: 'get_overview', description: 'Headline numbers at a date: spend vs budget, identified people, registrations, registration status mix, verified unique external visitors, show-up rate, walk-ins, visitors by day, targets and % of target, data-quality exclusions, phase (pre/during/post event).',
    parameters: { type: 'OBJECT', properties: { as_of: S('STRING', 'YYYY-MM-DD end of day IST. Omit to use the dashboard date.') } } },
  { name: 'get_campaign_table', description: 'Per-campaign funnel and unit economics at a date: spend, planned budget, impressions, CTR, sessions, identified, registered, confirmed, cancelled, attended, show-up %, cancel %, opt-out %, cost per registration (cpr), cost per verified visitor (cpa), status, owner. Includes an "(unattributed)" row for walk-ins and a total row.',
    parameters: { type: 'OBJECT', properties: { as_of: S('STRING', 'YYYY-MM-DD'), sort_by: S('STRING', 'Field to sort by descending, e.g. cpa, spend, attended, showup_pct') } } },
  { name: 'get_series', description: 'Time series by day or week for one metric, optionally for one campaign. Use for trends, peaks, before/after comparisons. Prefer weekly granularity for long ranges.',
    parameters: { type: 'OBJECT', properties: {
      metric: S('STRING', 'One of: spend, impressions, clicks, reach, sessions, registration_starts, identified, registrations, visitors, opt_outs'),
      campaign_id: S('STRING', 'e.g. C02. Omit for all campaigns.'), from: S('STRING', 'YYYY-MM-DD start (optional)'), to: S('STRING', 'YYYY-MM-DD end (optional, defaults to dashboard date)'),
      granularity: S('STRING', 'day or week'), cumulative: S('BOOLEAN', 'Running total') }, required: ['metric'] } },
  { name: 'diagnose_bottlenecks', description: 'For each campaign, the funnel stage that converts worst relative to the blended funnel (impression→click, click→session, identified→registered, registered→confirmed, registered→attended).',
    parameters: { type: 'OBJECT', properties: { as_of: S('STRING', 'YYYY-MM-DD') } } },
  { name: 'get_recommendations', description: 'Scale / change / stop / keep call per campaign using the team decision rules (cost vs blended and show-up thresholds). Returns the rules used and the reasons.',
    parameters: { type: 'OBJECT', properties: { as_of: S('STRING', 'YYYY-MM-DD') } } },
  { name: 'simulate_budget_shift', description: 'What-if: move an amount of INR from one campaign to another and estimate the change in verified visitors (or registrations before the event). Uses average cost from data plus an explicit diminishing-returns assumption.',
    parameters: { type: 'OBJECT', properties: { from_campaign_id: S('STRING', 'e.g. C03'), to_campaign_id: S('STRING', 'e.g. C04'), amount_inr: S('NUMBER', 'Amount to move'), as_of: S('STRING', 'YYYY-MM-DD'), marginal_penalty: S('NUMBER', 'Optional, default 1.25 = receiving campaign 25% less efficient at the margin') }, required: ['from_campaign_id', 'to_campaign_id', 'amount_inr'] } },
  { name: 'get_projection', description: 'Pre-event projection of registrations and verified visitors from the last-14-day registration run rate and an assumed show-up rate.',
    parameters: { type: 'OBJECT', properties: { as_of: S('STRING', 'YYYY-MM-DD'), showup_assumption: S('NUMBER', 'e.g. 0.6875') } } },
  { name: 'query_data', description: 'Flexible count / sum / average over a raw table with filters and optional grouping, for questions the other tools do not cover. Tables: daily, people, interactions, registrations, history, checkins, campaigns, tasks. Call get_data_notes first if unsure of field names.',
    parameters: { type: 'OBJECT', properties: {
      table: S('STRING', 'daily | people | interactions | registrations | history | checkins | campaigns | tasks'),
      filters: { type: 'ARRAY', description: 'Each filter: field, op (=, !=, >, >=, <, <=, in, contains, is_empty, not_empty), value', items: { type: 'OBJECT', properties: { field: S('STRING', 'field name'), op: S('STRING', 'operator'), value: S('STRING', 'value as text; comma list for in') }, required: ['field', 'op'] } },
      group_by: S('STRING', 'Optional field to group by (dates group by day)'),
      metric_type: S('STRING', 'count | count_distinct | sum | avg | min | max'), metric_field: S('STRING', 'Field for count_distinct/sum/avg/min/max'),
      as_of: S('STRING', 'Optional YYYY-MM-DD cut-off on the table date field'), external_only: S('BOOLEAN', 'Keep only rows of external people'), limit: S('NUMBER', 'Max groups, default 25') }, required: ['table'] } },
  { name: 'calculate', description: 'Exact arithmetic. Use for every ratio, difference, share or projection you compute.', parameters: { type: 'OBJECT', properties: { expression: S('STRING', 'e.g. (93000/340)/(274000/2050)') }, required: ['expression'] } },
  { name: 'get_tasks', description: 'Tasks / action items in the management tool, with owner, campaign, status, due date and whether overdue at the dashboard date.',
    parameters: { type: 'OBJECT', properties: { status: S('STRING', 'todo | doing | done (optional)'), campaign_id: S('STRING', 'optional'), owner: S('STRING', 'optional owner name') } } },
  { name: 'get_data_notes', description: 'What each table and field means, data-quality handling, data coverage dates, and known gaps (what the data cannot answer).' },
  { name: 'get_2026_plan', description: 'The 2026 Bengaluru plan from the strategy deck: audience segments with reach / yield / show-up / cost assumptions, base and stretch totals, the five ranked growth bets with budgets, and the week-6 stretch gate. All plan figures are assumptions, not data.' },
  { name: 'propose_task', description: 'Propose a new task. Shows a confirmation card; the task is only created if the user clicks Confirm.',
    parameters: { type: 'OBJECT', properties: { title: S('STRING', 'Short action'), campaign_id: S('STRING', 'Related campaign id, optional'), owner: S('STRING', 'Owner name (use campaign owner if unsure)'), due_date: S('STRING', 'YYYY-MM-DD'), priority: S('STRING', 'high | medium | low'), reason: S('STRING', 'Evidence for doing this, with numbers') }, required: ['title', 'reason'] } },
  { name: 'propose_campaign_update', description: 'Propose changing a campaign (status active/paused/stopped/planned, planned_budget_inr, owner_name, planned_end_at). Shows a confirmation card; nothing changes until the user confirms.',
    parameters: { type: 'OBJECT', properties: { campaign_id: S('STRING', 'e.g. C03'), status: S('STRING', 'active | paused | stopped | planned'), planned_budget_inr: S('NUMBER', 'New planned budget'), owner_name: S('STRING', 'New owner'), reason: S('STRING', 'Evidence, with numbers') }, required: ['campaign_id', 'reason'] } },
];

// The five ranked bets from slide 2 of the deck (assumptions).
const BETS = [
  { rank: 1, bet: 'Attendee journey programme', lever: 'show-up', attendees_base: 400, attendees_stretch: 650, budget_inr: 30000, confidence: 0.7, score_per_1k: 9.3, kpi: 'reconfirmation rate', scale_if: '>= 70% reconfirm', stop_if: '< 50% after two rounds' },
  { rank: 2, bet: 'Inter-college championship', lever: 'conversion', attendees_base: 400, attendees_stretch: 750, budget_inr: 70000, confidence: 0.75, score_per_1k: 4.3, kpi: 'colleges signed', scale_if: '>= 40 colleges by week 3', stop_if: '< 20 by week 6' },
  { rank: 3, bet: 'Ambassador and creator network', lever: 'reach', attendees_base: 450, attendees_stretch: 850, budget_inr: 95000, confidence: 0.65, score_per_1k: 3.1, kpi: 'cost per verified registration', scale_if: '<= ₹80', stop_if: '> ₹110' },
  { rank: 4, bet: 'Open-for-all experiences', lever: 'conversion', attendees_base: 300, attendees_stretch: 550, budget_inr: 60000, confidence: 0.6, score_per_1k: 3.0, kpi: 'public sign-ups', scale_if: '>= 600 by week 6', stop_if: '< 300' },
  { rank: 5, bet: 'City prelims with direct entry', lever: 'reach', attendees_base: 300, attendees_stretch: 600, budget_inr: 75000, confidence: 0.6, score_per_1k: 2.4, kpi: 'registrations per prelim', scale_if: '>= 80 per city', stop_if: '< 40 in both pilot cities' },
];

const toSchema = p => {
  if (!p || typeof p !== 'object') return p;
  if (Array.isArray(p)) return p.map(toSchema);
  const o = {};
  for (const [k, v] of Object.entries(p)) o[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : (v && typeof v === 'object' ? toSchema(v) : v);
  return o;
};
const PRIORITY = ['get_overview', 'get_campaign_table', 'calculate', 'get_data_notes', 'get_recommendations', 'propose_task', 'diagnose_bottlenecks', 'query_data', 'get_series', 'simulate_budget_shift', 'get_tasks', 'propose_campaign_update', 'get_projection', 'get_2026_plan'];

export function makeChat(app) {
  const el = {
    panel: document.getElementById('chat'), log: document.getElementById('chat-log'), form: document.getElementById('chat-form'),
    input: document.getElementById('chat-input'), keyBox: document.getElementById('chat-key'), sendBtn: document.querySelector('#chat-form button'),
    backend: document.getElementById('chat-backend'), sub: document.getElementById('chat-sub'),
  };
  let contents = []; // Gemini history
  let turns = [];    // Claude history: {role, content}
  let notes = [];    // confirmations to pass on with the next message
  let busy = false, ctl = null, sample = null, sampleChecked = !window.claude;

  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('sample').then(s => { sample = s; sampleChecked = true; showBackend(); }).catch(() => { sampleChecked = true; showBackend(); });
  }
  function showBackend() {
    const t = sample ? 'Runs on Claude inside this page. The first question asks you to allow it.' : window.claude ? 'Claude is not available in this view.' : 'Runs on Gemini through this app\'s server (/api/chat).';
    if (el.backend) el.backend.textContent = t;
    if (el.sub) el.sub.textContent = sample ? 'Claude · answers from live app data' : 'Answers from live app data · cites what it checked';
  }
  showBackend();

  const asOfOr = a => (a && /^\d{4}-\d{2}-\d{2}$/.test(a) ? a : app.asOf);
  const snap = a => G.snapshot(app.E, asOfOr(a));

  function run(name, args = {}) {
    const E = app.E;
    try {
      switch (name) {
        case 'get_overview': { const s = snap(args.as_of); return { as_of: s.as_of, phase: s.phase, totals: s.totals, target_in_force: s.target, vs_target: s.vs_target, data_quality_removed: E.quality }; }
        case 'get_campaign_table': { const s = snap(args.as_of); let rows = s.campaigns.concat([s.total]); if (args.sort_by && rows[0] && args.sort_by in rows[0]) rows = rows.sort((a, b) => (b[args.sort_by] ?? -1) - (a[args.sort_by] ?? -1)); return { as_of: s.as_of, phase: s.phase, campaigns: rows }; }
        case 'get_series': return { metric: args.metric, campaign_id: args.campaign_id || 'all', points: G.series(E, { metric: args.metric, campaign_id: args.campaign_id || null, from: args.from || null, to: asOfOr(args.to), granularity: args.granularity === 'week' ? 'week' : 'day', cumulative: !!args.cumulative }) };
        case 'diagnose_bottlenecks': { const s = snap(args.as_of); return { as_of: s.as_of, blended: pick(s.total, ['ctr_pct', 'click_to_session_pct', 'identified_to_registered_pct', 'registered_to_confirmed_pct', 'showup_pct']), campaigns: G.diagnose(s) }; }
        case 'get_recommendations': { const s = snap(args.as_of); return { as_of: s.as_of, phase: s.phase, rules: E.rules, recommendations: G.recommend(s, E.rules) }; }
        case 'simulate_budget_shift': return G.simulateShift(snap(args.as_of), String(args.from_campaign_id || ''), String(args.to_campaign_id || ''), +args.amount_inr, args.marginal_penalty ? +args.marginal_penalty : 1.25);
        case 'get_projection': { const s = snap(args.as_of); return G.projection(E, s, args.showup_assumption ? +args.showup_assumption : undefined); }
        case 'query_data': return G.query(E, { table: String(args.table || ''), filters: Array.isArray(args.filters) ? args.filters.map(f => ({ field: String(f.field || ''), op: String(f.op || '='), value: f.value == null ? '' : String(f.value) })) : [], group_by: args.group_by || null, metric: { type: args.metric_type || 'count', field: args.metric_field }, as_of: args.as_of || null, external_only: !!args.external_only, limit: +args.limit || 25 });
        case 'calculate': return G.calculate(String(args.expression || ''));
        case 'get_tasks': return { as_of: app.asOf, tasks: E.tasks.filter(t => (!args.status || t.status === args.status) && (!args.campaign_id || t.campaign_id === args.campaign_id) && (!args.owner || (t.owner || '').toLowerCase().includes(String(args.owner).toLowerCase()))).map(t => ({ ...t, overdue: t.status !== 'done' && t.due_date && t.due_date < app.asOf })) };
        case 'get_data_notes': return dataNotes(E);
        case 'get_2026_plan': return planInfo(app);
        case 'propose_task': if (!args.title) return { error: 'title is required' }; return proposal('task', args);
        case 'propose_campaign_update': { const c = E.campaigns.find(x => x.campaign_id === args.campaign_id); if (!c) return { error: 'Unknown campaign id ' + args.campaign_id + '. Valid ids: ' + E.campaigns.map(x => x.campaign_id).join(', ') }; return proposal('campaign', args); }
        default: return { error: 'Unknown tool ' + name };
      }
    } catch (e) { return { error: String(e.message || e) }; }
  }

  let pendingCards = [];
  function proposal(kind, args) {
    const id = 'P' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    pendingCards.push({ id, kind, args });
    return { status: 'pending_user_confirmation', proposal_id: id, note: 'Shown to the user as a card with Confirm / Dismiss. Not created yet. Tell the user to confirm it below your answer.' };
  }

  function bubble(role, html, cls = '') {
    const d = document.createElement('div'); d.className = 'msg ' + role + ' ' + cls; d.innerHTML = html; el.log.appendChild(d); el.log.scrollTop = el.log.scrollHeight; return d;
  }
  function md(t) {
    const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    let h = esc(t);
    h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/^#{1,4}\s+(.*)$/gm, '<b>$1</b>');
    const lines = h.split('\n'); let out = '', inList = false, inTable = false;
    for (const l of lines) {
      if (/^\s*\|.*\|\s*$/.test(l)) {
        if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue;
        const cells = l.trim().slice(1, -1).split('|').map(c => c.trim());
        if (!inTable) { if (inList) { out += '</ul>'; inList = false; } out += '<table class="mdt">'; inTable = true; }
        out += '<tr>' + cells.map(c => '<td>' + c + '</td>').join('') + '</tr>'; continue;
      }
      if (inTable) { out += '</table>'; inTable = false; }
      const m = l.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
      if (m) { if (!inList) { out += '<ul>'; inList = true; } out += '<li>' + m[1] + '</li>'; }
      else { if (inList) { out += '</ul>'; inList = false; } if (l.trim()) out += '<p>' + l + '</p>'; }
    }
    if (inList) out += '</ul>'; if (inTable) out += '</table>';
    return out;
  }
  function renderCards() {
    for (const c of pendingCards) {
      const a = c.args; const camp = a.campaign_id ? app.E.campaigns.find(x => x.campaign_id === a.campaign_id) : null;
      const title = c.kind === 'task' ? 'Create task' : 'Update campaign ' + (camp ? camp.campaign_name : a.campaign_id);
      const lines = c.kind === 'task'
        ? [['Task', a.title], ['Campaign', camp ? camp.campaign_name : '–'], ['Owner', a.owner || camp?.owner_name || '–'], ['Due', a.due_date || '–'], ['Priority', a.priority || 'medium']]
        : Object.entries(a).filter(([k]) => !['campaign_id', 'reason'].includes(k)).map(([k, v]) => [k.replace(/_/g, ' '), String(v)]);
      const d = bubble('card', `<div class="pc-title"></div>${lines.map(() => `<div class="pc-row"><span></span><b></b></div>`).join('')}<div class="pc-why"></div><div class="pc-btns"><button class="btn primary" data-a="ok">Confirm</button><button class="btn" data-a="no">Dismiss</button></div>`);
      d.querySelector('.pc-title').textContent = title;
      d.querySelectorAll('.pc-row').forEach((r, i) => { r.querySelector('span').textContent = lines[i][0]; r.querySelector('b').textContent = lines[i][1]; });
      d.querySelector('.pc-why').textContent = 'Why: ' + (a.reason || '');
      d.querySelector('[data-a=ok]').onclick = () => { const msg = app.applyProposal(c.kind, a); const done = document.createElement('span'); done.className = 'ok'; done.textContent = '✓ ' + msg; const b = d.querySelector('.pc-btns'); b.innerHTML = ''; b.appendChild(done); note(`[System note: the user CONFIRMED proposal ${c.id}. ${msg}]`); };
      d.querySelector('[data-a=no]').onclick = () => { d.querySelector('.pc-btns').innerHTML = '<span class="muted">Dismissed</span>'; note(`[System note: the user DISMISSED proposal ${c.id}. Nothing was created or changed.]`); };
    }
    pendingCards = [];
  }
  function note(t) { notes.push(t); contents.push({ role: 'user', parts: [{ text: t }] }); }

  function context() {
    const s = G.snapshot(app.E, app.asOf);
    return `Dashboard date (default as_of): ${app.asOf} (${s.phase}). Data covers ${G.dateOf(app.E.event.history_start)} to ${G.dateOf(app.E.event.history_end)}. Event: ${app.E.event.event_name} on ${G.dateOf(app.E.event.event_starts_at)}–${G.dateOf(app.E.event.event_ends_at)}.
Campaigns: ${app.E.campaigns.map(c => `${c.campaign_id}=${c.campaign_name} (owner ${c.owner_name}, status ${c.status})`).join('; ')}.
Data source: ${app.sourceLabel}. Saved edits so far: ${app.ov.log.length}${app.ov.log.length ? ' (latest: ' + app.ov.log.slice(0, 3).map(l => l.what).join('; ') + ')' : ''}. Today's real date is not relevant; use the dashboard date.`;
  }

  function setBusy(b) { busy = b; el.sendBtn.textContent = b ? 'Stop' : 'Send'; el.sendBtn.classList.toggle('danger', b); }

  async function send(text) {
    if (busy || !text.trim()) return;
    if (!sampleChecked) { const t0 = Date.now(); while (!sampleChecked && Date.now() - t0 < 4000) await new Promise(r => setTimeout(r, 150)); }
    el.input.value = '';
    bubble('user', md(text));
    setBusy(true);
    try { if (sample) await sendClaude(text); else await sendGemini(text); }
    finally { setBusy(false); ctl = null; }
  }

  // ---------------------------------------------------------------- Claude backend
  async function sendClaude(text) {
    const userText = (notes.length ? notes.join('\n') + '\n\n' : '') + text; notes = [];
    turns.push({ role: 'user', content: userText });
    const thinking = bubble('bot', '<span class="dots">Analysing the data</span>', 'pending');
    const used = [];
    const lim = await sample.limits().catch(() => null);
    const max = lim?.tools?.maxCount ?? 0;
    const names = PRIORITY.slice(0, Math.max(0, max));
    const tools = TOOLS.filter(t => names.includes(t.name)).map(t => ({
      name: t.name, description: t.description.slice(0, 1000), ...(t.parameters ? { inputSchema: toSchema(t.parameters) } : {}),
      execute: input => {
        used.push(t.name);
        const dots = thinking.querySelector('.dots'); if (dots) dots.textContent = 'Checking ' + [...new Set(used)].join(', ');
        const r = run(t.name, input || {});
        if (r && r.error && Object.keys(r).length === 1) throw new Error(r.error);
        return clip(r);
      },
    }));
    let intro = SYSTEM + '\n\nCurrent app context:\n' + context();
    if (!tools.length) intro += '\n\nTools are unavailable in this view. Answer ONLY from this snapshot of the live data and say that deeper analysis needs the tools:\n' + JSON.stringify(compactSnapshot()).slice(0, 60000);
    const input = [{ role: 'user', content: intro + '\n\nThe conversation follows. Answer the latest user message.' }, ...trimTurns(turns)];
    ctl = new AbortController();
    let shown = false;
    try {
      const res = await sample(input, { tools: tools.length ? tools : undefined, signal: ctl.signal, modelTier: 'default',
        onText: ({ text }) => { if (!shown) { thinking.classList.remove('pending'); shown = true; } thinking.innerHTML = md(text); el.log.scrollTop = el.log.scrollHeight; } });
      thinking.classList.remove('pending');
      thinking.innerHTML = md(res.text);
      if (res.truncated) thinking.appendChild(Object.assign(document.createElement('div'), { className: 'tools-used', textContent: 'Answer was cut short; ask for less at a time.' }));
      if (used.length) thinking.appendChild(Object.assign(document.createElement('div'), { className: 'tools-used', textContent: 'Tools run: ' + [...new Set(used)].join(', ') }));
      turns.push({ role: 'assistant', content: res.text });
      renderCards();
    } catch (e) {
      const msgs = { cancelled: 'Stopped.', not_granted: 'Claude was not allowed for this page, so the analyst is off. The dashboard still works.', sampling_disabled: 'Claude is not available for this account.', rate_limited: 'Too many requests or usage limit reached. Please try again in a minute.', session_expired: 'Please sign in to Claude again.', refused: 'Claude declined that request. Try rephrasing it.', prompt_too_large: 'That conversation got too long. Start a new one with ↺.', empty_completion: 'No answer came back. Try a more specific question.' };
      if (e && e.text) { thinking.classList.remove('pending'); thinking.innerHTML = md(e.text); turns.push({ role: 'assistant', content: e.text }); }
      else { thinking.remove(); turns.pop(); }
      bubble('bot', md(msgs[e?.code] || ('The AI service had a problem (' + (e?.code || e?.message || 'unknown') + '). Please try again.')), e?.code === 'cancelled' ? '' : 'err');
      renderCards();
    }
  }
  function trimTurns(t) {
    let out = t.slice(-14); while (out.length && out[0].role !== 'user') out = out.slice(1);
    let size = out.reduce((n, x) => n + x.content.length, 0);
    while (size > 120000 && out.length > 1) { size -= out[0].content.length; out = out.slice(1); while (out.length && out[0].role !== 'user') { size -= out[0].content.length; out = out.slice(1); } }
    return out;
  }
  function clip(r) {
    const s = JSON.stringify(r);
    if (s.length <= 30000) return r;
    return { note: 'Result was too large and has been cut. Narrow the question (one campaign, weekly granularity, a date range, or a group_by with limit).', partial_json: s.slice(0, 28000) };
  }
  function compactSnapshot() {
    const s = snap();
    return { overview: { as_of: s.as_of, phase: s.phase, totals: s.totals, vs_target: s.vs_target }, campaigns: s.campaigns.concat([s.total]), recommendations: G.recommend(s, app.E.rules), tasks: app.E.tasks, cannot_answer: dataNotes(app.E).cannot_answer };
  }

  // ---------------------------------------------------------------- Gemini backend (Vercel)
  async function sendGemini(text) {
    contents.push({ role: 'user', parts: [{ text }] });
    const thinking = bubble('bot', '<span class="dots">Analysing the data</span>', 'pending');
    const used = [];
    ctl = new AbortController();
    try {
      for (let step = 0; step < 8; step++) {
        const headers = { 'content-type': 'application/json' };
        let k = null; try { k = localStorage.getItem('gemini_key'); } catch {} if (k) headers['x-user-gemini-key'] = k;
        const r = await fetch('/api/chat', { method: 'POST', headers, signal: ctl.signal, body: JSON.stringify({ contents, tools: TOOLS, context: context(), system: SYSTEM }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { thinking.remove(); const noBackend = [404, 405, 501].includes(r.status) && !j.error; bubble('bot', md(noBackend ? 'The AI backend is not running here (static preview). Open the deployed app to use the analyst. The dashboard itself is fully usable.' : (j.message || ('The AI service returned an error: ' + (j.detail || j.error || r.status)))), 'err'); contents.pop(); return; }
        const content = j.content || { role: 'model', parts: [] }; content.role = 'model';
        contents.push(content);
        const calls = (content.parts || []).filter(p => p.functionCall);
        if (!calls.length) {
          thinking.remove();
          const txt = (content.parts || []).map(p => p.text || '').join('').trim() || '(no answer)';
          const b = bubble('bot', md(txt));
          if (used.length) { const s = document.createElement('div'); s.className = 'tools-used'; s.textContent = 'Tools run: ' + [...new Set(used)].join(', '); b.appendChild(s); }
          renderCards(); return;
        }
        const responses = calls.map(p => { used.push(p.functionCall.name); return { functionResponse: { name: p.functionCall.name, response: { result: clip(run(p.functionCall.name, p.functionCall.args || {})) } } }; });
        const dots = thinking.querySelector('.dots'); if (dots) dots.textContent = 'Checking ' + [...new Set(used)].join(', ');
        contents.push({ role: 'user', parts: responses });
      }
      thinking.remove(); bubble('bot', 'I needed too many steps for that. Try a narrower question.', 'err');
    } catch (e) { thinking.remove(); bubble('bot', e.name === 'AbortError' ? 'Stopped.' : 'Could not reach the AI service (' + e.message + '). The dashboard still works.', e.name === 'AbortError' ? '' : 'err'); }
  }

  el.form.addEventListener('submit', e => { e.preventDefault(); if (busy) { ctl?.abort(); return; } send(el.input.value); });
  document.querySelectorAll('[data-ask]').forEach(b => b.addEventListener('click', () => { app.openChat(); send(b.dataset.ask); }));
  document.getElementById('chat-reset').onclick = () => { if (busy) ctl?.abort(); contents = []; turns = []; notes = []; pendingCards = []; el.log.innerHTML = ''; greet(); };
  document.getElementById('chat-keysave').onclick = () => { const v = el.keyBox.value.trim(); try { if (v) localStorage.setItem('gemini_key', v); else localStorage.removeItem('gemini_key'); } catch {} document.getElementById('chat-settings').hidden = true; bubble('bot', v ? 'Saved. Your key stays in this browser and is only sent to this app\'s server to call Gemini.' : 'Key removed.'); };
  function greet() { bubble('bot', md('Hi, I\'m the growth analyst. I answer from the live campaign data (including your saved edits), run the numbers with tools, say what I checked, and tell you when the data can\'t answer. I can also draft tasks or campaign changes for you to confirm. Try a suggestion below or ask your own question.')); }
  greet();
  return { send, run };
}

function pick(o, keys) { return Object.fromEntries(keys.map(k => [k, o[k]])); }

function planInfo(app) {
  const P = app.ov.plan || G.defaultPlan(); const M = G.planModel(P);
  const strip = k => ({ reach: M[k].reach, registrations: M[k].regs, registrant_attendees: M[k].att, walkins: M[k].walkins, total_verified_attendees: M[k].total, marketing_cost_inr: M[k].cost, cost_per_attendee_inr: M[k].cpa, segments: M[k].rows });
  return {
    note: 'Assumptions from the 2026 strategy deck (editable on the 2026 plan tab). Not historical data.',
    city: P.city, edited: !!app.ov.plan, base: strip('base'), stretch: strip('stretch'),
    bets: BETS, bets_total: { attendees_base_net: 1650, attendees_stretch_net: 2950, overlap_removed_base: 200, overlap_removed_stretch: 450, budget_inr: 330000, always_on_and_reserve_inr: 90000 },
    venue: { base_capacity: P.capacity_base || 4000, stretch_capacity: P.capacity_stretch || 5000, busiest_day_share_2025_pct: 69.8, max_busiest_day_utilisation_pct: 75 },
    week6_gate: { registrations_min: 1920, cost_per_registration_max_inr: 95, venue_capacity: 5000, releases_inr: 180000 },
    ranking_rule: 'score = attendees added × confidence ÷ budget in ₹ thousands (expected verified attendees per ₹1,000)',
  };
}

function dataNotes(E) {
  return {
    coverage: { from: G.dateOf(E.event.history_start), to: G.dateOf(E.event.history_end), event: `${E.event.event_name}, ${G.dateOf(E.event.event_starts_at)} to ${G.dateOf(E.event.event_ends_at)}`, synthetic: true },
    tables: {
      daily: 'Anonymous daily platform counts per campaign (impressions, clicks, reported reach, landing sessions, form starts) and net marketing spend in INR. Not unique people; reach cannot be summed into unique people. Negative spend = vendor credit. Fields: activity_date, campaign_id, impressions, clicks, reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr.',
      people: 'Identified people with person_type (external/internal/staff/test), first_seen_at, first-touch source and first campaign. Only external people count toward targets.',
      interactions: 'Identified engagement: page visits, brochure downloads, registration starts, questions, nurture emails sent/opened/clicked, opt-outs.',
      registrations: 'Registration records with acquisition campaign.', history: 'Status versions per registration (interested, confirmed, cancelled, waitlisted); latest version at a date wins.',
      checkins: 'Admission events. Only admitted + verified records count as attendance; one person can have several events (both days).',
      campaigns: 'Campaign master data: id, name, channel, owner, status, planned budget and dates, target audience, objective.',
      tasks: 'Action items created in this app.',
    },
    handling: { duplicates_removed: E.quality, attendance_rule: 'distinct external person_id with result=admitted and verification=verified', attribution: 'Check-in campaign (recorded acquisition source); walk-ins with no campaign are unattributed' },
    cannot_answer: ['attendee age, gender, college, city or other demographics', 'ticket price, revenue or profit (no ticketing data)', 'sponsorship money', 'satisfaction or NPS', 'why a person did not attend', 'true unique reach across days', 'anything after the data end date', 'cost of walk-ins or organic effort not posted as spend'],
    targets: E.targets,
  };
}
