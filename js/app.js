import * as G from './engine.js';
import { store } from './store.js';
import { makeChat } from './chat.js';

const app = { base: null, ov: null, E: null, asOf: null, sourceLabel: '', tab: 'overview', charts: [], sel: null, sort: { key: 'spend', dir: -1 }, dailyCampaign: 'C01' };
window.growthApp = app;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => (n == null || !isFinite(n) ? '–' : '₹' + Math.round(n).toLocaleString('en-IN'));
const num = n => (n == null || !isFinite(n) ? '–' : Math.round(n).toLocaleString('en-IN'));
const pc = n => (n == null ? '–' : n + '%');
const today = () => app.asOf;
const COLORS = ['#2457D6', '#14855A', '#B26A00', '#6B46C1', '#C2362F', '#0E8FA3', '#7A8699', '#D9488B', '#5B7C2E'];
if (window.Chart) { Chart.defaults.font.family = 'Inter, system-ui, sans-serif'; Chart.defaults.font.size = 12; Chart.defaults.color = '#5D6B80'; }

function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (el.hidden = true), 2600); }
function recompute() { app.E = G.effective(app.base, app.ov); }
async function save(what) {
  app.ov.log.unshift({ at: new Date().toISOString(), what });
  app.ov.log = app.ov.log.slice(0, 200);
  recompute(); render(); await store.saveOverlay(app.ov); toast('Saved: ' + what);
}
app.save = save;
app.onStoreChange = () => { const p = document.getElementById('persist'); if (p) p.textContent = store.label(); };
app.openChat = () => $('#chat').classList.add('open');

function seedTasks() {
  return [
    { id: 'T1', title: 'Cap Paid Social at current spend; test two new creatives to lift CTR', campaign_id: 'C02', owner: 'Arjun Verma', status: 'doing', due_date: '2025-03-25', priority: 'high', source: 'team' },
    { id: 'T2', title: 'Sign 10 more college clubs for group registrations', campaign_id: 'C04', owner: 'Meera Iyer', status: 'todo', due_date: '2025-03-30', priority: 'high', source: 'team' },
    { id: 'T3', title: 'Day-before reminder to waitlisted and interested registrants', campaign_id: 'C05', owner: 'Dev Malhotra', status: 'done', due_date: '2025-04-11', priority: 'medium', source: 'team' },
    { id: 'T4', title: 'Weekly funnel review with all campaign owners', campaign_id: '', owner: 'Meera Iyer', status: 'todo', due_date: '2025-04-21', priority: 'medium', source: 'team' },
    { id: 'T5', title: 'Survey no-shows to learn why registrants did not attend', campaign_id: '', owner: 'Nisha Rao', status: 'todo', due_date: '2025-04-25', priority: 'medium', source: 'team' },
  ];
}
function nextId(prefix, list, key) { let n = 0; for (const x of list) { const m = String(x[key] || '').match(/(\d+)$/); if (m) n = Math.max(n, +m[1]); } return prefix + String(n + 1).padStart(prefix === 'C' ? 2 : 1, '0'); }

app.applyProposal = (kind, a) => {
  if (kind === 'task') {
    const camp = app.E.campaigns.find(c => c.campaign_id === a.campaign_id);
    const t = { id: nextId('T', app.ov.tasks, 'id'), title: a.title, campaign_id: a.campaign_id || '', owner: a.owner || camp?.owner_name || '', status: 'todo', due_date: a.due_date || '', priority: a.priority || 'medium', source: 'AI analyst', note: a.reason || '' };
    app.ov.tasks.push(t); save('task created from AI analyst: ' + t.title); return `Task ${t.id} created and assigned to ${t.owner || 'unassigned'}.`;
  }
  const edits = {};
  for (const k of ['status', 'planned_budget_inr', 'owner_name', 'planned_end_at']) if (a[k] != null && a[k] !== '') edits[k] = k === 'planned_budget_inr' ? +a[k] : a[k];
  app.ov.campaignEdits[a.campaign_id] = { ...(app.ov.campaignEdits[a.campaign_id] || {}), ...edits };
  save(`campaign ${a.campaign_id} updated from AI analyst (${Object.keys(edits).join(', ')})`); return `Campaign ${a.campaign_id} updated: ${Object.entries(edits).map(([k, v]) => k + ' → ' + v).join(', ')}.`;
};

// ---------------------------------------------------------------- render
const TITLES = { overview: ['Overview', 'Targets vs actuals, full funnel and pace'], campaigns: ['Campaigns', 'Per-campaign funnel and unit economics · click a row to manage it'], diagnose: ['Diagnose', 'Where each campaign leaks and what is driving changes'], decide: ['Decide', 'Scale, change or stop, with the rules and a budget what-if'], tasks: ['Tasks', 'Owners, deadlines and action items'], data: ['Data & targets', 'Edit the underlying data; every chart and the AI analyst update'], plan: ['2026 Bengaluru plan', 'The base / stretch model behind the strategy deck'] };
function render() {
  app.charts.forEach(c => c.destroy()); app.charts = [];
  const [t, s] = TITLES[app.tab]; $('#title').textContent = t; $('#subtitle').textContent = s;
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.tab === app.tab));
  const S = G.snapshot(app.E, app.asOf);
  const edited = app.ov.log.length > 0;
  $('#srcbadge').textContent = app.sourceLabel + (edited ? ' · edited' : '');
  $('#srcbadge').className = 'badge' + (edited || app.sourceLabel !== 'Original RISA dataset' ? ' edit' : '');
  $('#persist').textContent = store.label();
  const open = app.E.tasks.filter(t => t.status !== 'done' && t.due_date && t.due_date < today()).length;
  $('#nav-tasks').textContent = open ? open : '';
  const ph = { 'pre-event': `Pre-event view: ${daysTo(S)} days to the festival. Attendance numbers are projections until check-in starts.`, 'during event': 'Festival in progress: check-ins are arriving.', 'post-event': 'Post-event view: attendance is final (verified check-ins).' }[S.phase];
  $('#phase').innerHTML = `<b>${esc(S.event)}</b> · data as of end of <b>${esc(app.asOf)}</b> IST · ${esc(ph)} · target plan: <b>${esc(S.target?.target_version || 'none yet')}</b>`;
  const v = $('#view'); v.innerHTML = '';
  ({ overview, campaigns, diagnose, decide, tasks, data, plan })[app.tab](v, S);
}
function daysTo(S) { return Math.max(0, Math.round((Date.parse(G.dateOf(app.E.event.event_starts_at)) - Date.parse(app.asOf)) / 864e5)); }
function chart(canvas, cfg) { const c = new Chart(canvas, cfg); app.charts.push(c); return c; }
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

// ---------------------------------------------------------------- overview
function kpi(label, actual, goal, fmt, sub) {
  const p = goal ? Math.min(100, (actual / goal) * 100) : 0; const cls = !goal ? '' : actual >= goal ? 'ok' : p >= 85 ? 'warn' : 'bad';
  return `<div class="card kpi"><div class="lbl">${label}</div><div class="val">${fmt(actual)}</div><div class="bar"><i style="width:${p}%"></i></div><div class="goal">${goal ? `<span class="${cls}">${Math.round((actual / goal) * 1000) / 10}% of ${fmt(goal)} goal</span>` : 'no goal set'}${sub ? ' · ' + sub : ''}</div></div>`;
}
function overview(v, S) {
  const t = S.totals, g = S.target || {};
  v.append(h(`<div class="grid g4">
    ${kpi('Verified unique external visitors', t.verified_unique_external_visitors, g.unique_external_visitors_goal, num, `${num(t.walk_in_visitors)} walk-ins`)}
    ${kpi('Registered external people', t.registered_external_people, g.registration_goal, num, `${pc(t.showup_rate_pct)} showed up`)}
    ${kpi('Identified external people', t.identified_external_people, g.identified_external_people_goal, num)}
    ${kpi('Marketing spend vs budget', t.spend_inr, g.marketing_budget_inr, inr, `${inr(t.cost_per_verified_visitor_inr)} per visitor`)}
  </div>`));
  const funnel = [['Reported reach (platform, not unique)', t.reported_reach_sum], ['Landing-page sessions', t.landing_sessions], ['Identified external people', t.identified_external_people], ['Registered', t.registered_external_people], ['Currently confirmed', t.registrations_status.confirmed], ['Attended (registrants)', t.attended_registrants], ['All verified visitors (+ walk-ins)', t.verified_unique_external_visitors]];
  const row = h(`<div class="grid g2" style="margin-top:14px">
    <div class="card"><h3>Growth funnel</h3><p class="hint">Log scale. Top two stages are anonymous platform counts; the rest are identified people.</p><div class="chartbox"><canvas id="c-funnel"></canvas></div>
      <div class="tablewrap"><table><thead><tr><th>Stage</th><th>Count</th><th>Step conversion</th></tr></thead><tbody>${funnel.map((f, i) => `<tr><td>${f[0]}</td><td>${num(f[1])}</td><td>${i && funnel[i - 1][1] && i !== 6 ? (Math.round((f[1] / funnel[i - 1][1]) * 1000) / 10) + '%' : '–'}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h3>Cumulative progress vs goals</h3><p class="hint">Dashed lines are the goals in force at the selected date.</p><div class="chartbox" style="height:330px"><canvas id="c-cum"></canvas></div></div>
  </div>`);
  v.append(row);
  chart($('#c-funnel'), { type: 'bar', data: { labels: funnel.map(f => f[0]), datasets: [{ data: funnel.map(f => f[1] || 0.5), backgroundColor: COLORS.slice(0, 7) }] }, options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => num(funnel[c.dataIndex][1]) } } }, scales: { x: { type: 'logarithmic' } } } });
  const start = G.dateOf(app.E.event.history_start);
  const days = []; for (let d = new Date(start + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= app.asOf; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const cum = m => { const s = G.series(app.E, { metric: m, to: app.asOf }); const mm = Object.fromEntries(s.map(p => [p.period, p.value])); let c = 0; return days.map(d => (c += mm[d] || 0)); };
  const goal = (v) => days.map(() => v ?? null);
  chart($('#c-cum'), { type: 'line', data: { labels: days, datasets: [
    { label: 'Identified', data: cum('identified'), borderColor: COLORS[3], pointRadius: 0, borderWidth: 2 },
    { label: 'Registered', data: cum('registrations'), borderColor: COLORS[0], pointRadius: 0, borderWidth: 2 },
    { label: 'Verified visitors', data: cum('visitors'), borderColor: COLORS[1], pointRadius: 0, borderWidth: 2.5 },
    { label: 'Registration goal', data: goal(g.registration_goal), borderColor: COLORS[0], borderDash: [6, 4], pointRadius: 0, borderWidth: 1 },
    { label: 'Visitor goal', data: goal(g.unique_external_visitors_goal), borderColor: COLORS[1], borderDash: [6, 4], pointRadius: 0, borderWidth: 1 },
  ] }, options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, scales: { x: { ticks: { maxTicksLimit: 8 } } } } });
  const st = t.registrations_status; const reco = Object.fromEntries(G.recommend(S, app.E.rules).map(r => [r.campaign_id, r]));
  const proj = S.phase === 'pre-event' ? G.projection(app.E, S) : null;
  v.append(h(`<div class="grid g3" style="margin-top:14px">
    <div class="card"><h3>Registration status today</h3><div class="chartbox" style="height:200px"><canvas id="c-status"></canvas></div></div>
    <div class="card"><h3>${proj ? 'Projection to event day' : 'Outcome vs goal'}</h3>${proj ? `<p>At the last-14-day pace (${num(proj.last_14_day_registrations)} registrations) we reach about <b>${num(proj.projected_registrations)}</b> registrations and <b>${num(proj.projected_visitors)}</b> verified visitors, assuming ${Math.round(proj.showup_assumption * 1000) / 10}% show-up.</p><p>Visitor goal: <b>${num(proj.goal_visitors)}</b> · gap ${num((proj.goal_visitors || 0) - proj.projected_visitors)}.</p><p class="note">Assumption: show-up rate. Change the date to see how the projection moved over time.</p>` :
      `<p><b>${num(t.verified_unique_external_visitors)}</b> verified visitors vs goal <b>${num(g.unique_external_visitors_goal)}</b> (${pc(S.vs_target?.visitors.pct)}).</p><p>${num(t.no_shows ?? 0)} registrants did not attend (show-up ${pc(t.showup_rate_pct)}). Peak day: ${Object.entries(t.visitors_by_day).map(([d, n]) => `${d.slice(5)}: ${num(n)}`).join(' · ')}.</p>`}</div>
    <div class="card"><h3>Data quality handled</h3><ul style="margin:0;padding-left:18px;font-size:13px">
      <li>${app.E.quality.duplicate_daily_rows} duplicate daily rows, ${app.E.quality.duplicate_history_rows} status rows and ${app.E.quality.duplicate_checkin_rows} check-ins removed (import retries)</li>
      <li>${num(t.excluded.denied_or_pending_checkins)} denied / pending check-ins and ${num(t.excluded.admitted_non_external_people)} internal/staff/test admissions excluded</li>
      <li>Reach and sessions are platform counts, never treated as people</li></ul></div>
  </div>`));
  chart($('#c-status'), { type: 'doughnut', data: { labels: ['Confirmed', 'Interested', 'Waitlisted', 'Cancelled'], datasets: [{ data: [st.confirmed, st.interested, st.waitlisted, st.cancelled], backgroundColor: [COLORS[1], COLORS[0], COLORS[2], COLORS[4]] }] }, options: { maintainAspectRatio: false, plugins: { legend: { position: 'right' } } } });
  v.append(h(`<div class="card" style="margin-top:14px"><h3>Campaign scoreboard</h3><div class="tablewrap"><table><thead><tr><th>Campaign</th><th>Spend</th><th>Registered</th><th>Attended</th><th>Show-up</th><th>Cost / visitor</th><th>Call</th></tr></thead><tbody>
    ${S.campaigns.filter(c => c.spend || c.registered || c.attended).sort((a, b) => b.attended - a.attended).map(c => `<tr><td>${esc(c.campaign_name)}</td><td>${inr(c.spend)}</td><td>${num(c.registered)}</td><td>${num(c.attended)}</td><td>${pc(c.showup_pct)}</td><td>${inr(c.cpa)}</td><td>${reco[c.campaign_id] ? `<span class="tag ${reco[c.campaign_id].action}">${reco[c.campaign_id].action}</span>` : ''}</td></tr>`).join('')}
    <tr style="font-weight:700"><td>Total</td><td>${inr(S.total.spend)}</td><td>${num(S.total.registered)}</td><td>${num(S.total.attended)}</td><td>${pc(S.total.showup_pct)}</td><td>${inr(S.total.cpa)}</td><td></td></tr></tbody></table></div></div>`));
}

// ---------------------------------------------------------------- campaigns
const CCOLS = [['campaign_name', 'Campaign'], ['owner', 'Owner'], ['status', 'Status'], ['spend', 'Spend'], ['planned_budget_inr', 'Plan budget'], ['ctr_pct', 'CTR'], ['identified', 'Identified'], ['registered', 'Registered'], ['confirmed', 'Confirmed'], ['attended', 'Attended'], ['showup_pct', 'Show-up'], ['cpr', 'Cost/reg'], ['cpa', 'Cost/visitor'], ['action', 'Call']];
function campaigns(v, S) {
  const reco = Object.fromEntries(G.recommend(S, app.E.rules).map(r => [r.campaign_id, r]));
  const rows = S.campaigns.filter(c => c.campaign_id !== '(unattributed)').map(c => ({ ...c, action: reco[c.campaign_id]?.action || '' }));
  const k = app.sort.key, d = app.sort.dir;
  rows.sort((a, b) => { const x = a[k], y = b[k]; if (typeof x === 'string' || typeof y === 'string') return d * String(x ?? '').localeCompare(String(y ?? '')); return d * ((x ?? -1e15) - (y ?? -1e15)); });
  const fmt = (key, c) => ({ spend: inr, planned_budget_inr: inr, cpr: inr, cpa: inr, ctr_pct: pc, showup_pct: pc, status: s => `<span class="tag ${esc(s)}">${esc(s)}</span>`, action: s => (s ? `<span class="tag ${s}">${s}</span>` : '') }[key] || (x => (typeof x === 'number' ? num(x) : esc(x))))(c[key]);
  const card = h(`<div class="card"><div class="tablewrap"><table id="ctable"><thead><tr>${CCOLS.map(([key, l]) => `<th data-k="${key}">${l}${k === key ? (d < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(c => `<tr data-id="${esc(c.campaign_id)}" class="${app.sel === c.campaign_id ? 'sel' : ''}" style="cursor:pointer">${CCOLS.map(([key]) => `<td class="${key === 'campaign_name' || key === 'owner' ? 'l' : ''}">${fmt(key, c)}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div><p class="hint" style="margin-top:8px">Cost/visitor uses verified check-ins attributed to the campaign. ${S.campaigns.find(c => c.campaign_id === '(unattributed)')?.attended || 0} walk-ins have no campaign.</p></div>`);
  v.append(card);
  card.querySelectorAll('th').forEach(th => th.onclick = () => { const key = th.dataset.k; app.sort = { key, dir: app.sort.key === key ? -app.sort.dir : -1 }; render(); });
  card.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => { app.sel = tr.dataset.id; render(); setTimeout(() => $('#cdetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); });

  if (app.sel) {
    const c = app.E.campaigns.find(x => x.campaign_id === app.sel); const m = S.campaigns.find(x => x.campaign_id === app.sel) || {};
    if (c) {
      const det = h(`<div class="grid g2" id="cdetail" style="margin-top:14px">
        <div class="card"><h3>${esc(c.campaign_name)} <span class="tag ${esc(c.status)}">${esc(c.status)}</span></h3><p class="hint">${esc(c.channel || '')} · ${esc(c.target_audience || '')}</p>
          <div class="chartbox" style="height:220px"><canvas id="c-cdaily"></canvas></div>
          <p style="font-size:13px">Funnel: ${num(m.impressions)} impressions → ${num(m.clicks)} clicks (CTR ${pc(m.ctr_pct)}) → ${num(m.sessions)} sessions → ${num(m.identified)} identified → ${num(m.registered)} registered (${pc(m.identified_to_registered_pct)}) → ${num(m.attended)} attended (show-up ${pc(m.showup_pct)}). Opt-outs ${pc(m.optout_pct)}, cancellations ${pc(m.cancel_pct)}.</p></div>
        <div class="card"><h3>Manage campaign</h3>
          <form class="form" id="cform">
            <label>Status<select name="status">${['active', 'paused', 'stopped', 'planned'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
            <label>Owner<input name="owner_name" value="${esc(c.owner_name)}"></label>
            <label>Planned budget (₹)<input name="planned_budget_inr" type="number" min="0" value="${esc(c.planned_budget_inr ?? '')}"></label>
            <label>Planned end<input name="planned_end_at" type="date" value="${esc(G.dateOf(c.planned_end_at) || '')}"></label>
            <label style="grid-column:1/-1">Objective<input name="objective" value="${esc(c.objective || '')}"></label>
            <div class="row"><button class="btn primary">Save changes</button></div>
          </form>
          <h3 style="margin-top:16px">Add a task for this campaign</h3>
          <form class="form" id="ctask"><label style="grid-column:1/-1">Task<input name="title" required placeholder="e.g. Pause low-CTR ad set"></label><label>Owner<input name="owner" value="${esc(c.owner_name)}"></label><label>Due<input name="due_date" type="date"></label><label>Priority<select name="priority"><option>high</option><option selected>medium</option><option>low</option></select></label><div class="row"><button class="btn">Add task</button></div></form>
        </div></div>`);
      v.append(det);
      const sp = G.series(app.E, { metric: 'spend', campaign_id: c.campaign_id, to: app.asOf, granularity: 'week' });
      const rg = G.series(app.E, { metric: 'registrations', campaign_id: c.campaign_id, to: app.asOf, granularity: 'week' });
      const labels = [...new Set([...sp, ...rg].map(p => p.period))].sort();
      const by = s => labels.map(l => s.find(p => p.period === l)?.value || 0);
      chart($('#c-cdaily'), { data: { labels: labels.map(l => l.replace('week of ', '')), datasets: [{ type: 'bar', label: 'Spend (₹/week)', data: by(sp), backgroundColor: '#C9D7FB', yAxisID: 'y' }, { type: 'line', label: 'Registrations / week', data: by(rg), borderColor: COLORS[1], yAxisID: 'y1' }] }, options: { maintainAspectRatio: false, scales: { y: { position: 'left' }, y1: { position: 'right', grid: { display: false } } } } });
      $('#cform').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const ed = { status: f.status, owner_name: f.owner_name, objective: f.objective, planned_budget_inr: f.planned_budget_inr === '' ? null : +f.planned_budget_inr, planned_end_at: f.planned_end_at ? f.planned_end_at + 'T20:00:00+05:30' : c.planned_end_at }; app.ov.campaignEdits[c.campaign_id] = { ...(app.ov.campaignEdits[c.campaign_id] || {}), ...ed }; save(`campaign ${c.campaign_name} edited`); };
      $('#ctask').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); app.ov.tasks.push({ id: nextId('T', app.ov.tasks, 'id'), title: f.title, campaign_id: c.campaign_id, owner: f.owner, status: 'todo', due_date: f.due_date, priority: f.priority, source: 'campaign page' }); save('task added: ' + f.title); };
    }
  }
  const add = h(`<div class="card" style="margin-top:14px"><h3>Add a new campaign</h3><p class="hint">New campaigns appear everywhere at once. Log their daily activity in Data &amp; targets so results flow into the funnel.</p>
    <form class="form" id="newc"><label>Name<input name="campaign_name" required placeholder="e.g. Metro station takeover"></label><label>Channel<input name="channel" placeholder="offline / paid_social / …"></label><label>Owner<input name="owner_name" required></label><label>Planned budget (₹)<input name="planned_budget_inr" type="number" min="0"></label><label>Start<input name="start" type="date"></label><label>End<input name="end" type="date"></label><label style="grid-column:1/-1">Target audience<input name="target_audience"></label><div class="row"><button class="btn primary">Create campaign</button></div></form></div>`);
  v.append(add);
  $('#newc').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const id = nextId('C', app.E.campaigns, 'campaign_id'); const ownerId = Object.entries(app.E.owners).find(([, n]) => n === f.owner_name)?.[0] || 'T' + id;
    app.ov.newCampaigns.push({ campaign_id: id, campaign_name: f.campaign_name, channel: f.channel, owner_name: f.owner_name, owner_id: ownerId, target_audience: f.target_audience, objective: '', status: 'planned', planned_budget_inr: f.planned_budget_inr ? +f.planned_budget_inr : null, created_at: app.asOf + 'T09:00:00+05:30', planned_start_at: f.start ? f.start + 'T09:00:00+05:30' : null, planned_end_at: f.end ? f.end + 'T20:00:00+05:30' : null });
    app.sel = id; save('campaign created: ' + f.campaign_name); };
}

// ---------------------------------------------------------------- diagnose
function diagnose(v, S) {
  const dg = G.diagnose(S); const t = S.total;
  v.append(h(`<div class="card"><h3>Bottleneck by campaign</h3><p class="hint">Each campaign's weakest stage compared with the blended funnel (1.00 = same as average). Stages within 10% of blended are not flagged.</p><div class="tablewrap"><table><thead><tr><th>Campaign</th><th>Weakest stage</th><th>Campaign</th><th>Blended</th><th>Relative</th></tr></thead><tbody>
    ${dg.map(d => `<tr><td>${esc(d.campaign_name)}</td><td class="l ${d.bottleneck?.clear ? 'bad' : 'muted'}">${esc(d.bottleneck?.stage || 'not enough data')}</td><td>${d.bottleneck?.clear ? pc(d.bottleneck.value) : '–'}</td><td>${d.bottleneck?.clear ? pc(d.bottleneck.blended) : '–'}</td><td>${d.bottleneck?.clear ? d.bottleneck.rel.toFixed(2) : '–'}</td></tr>`).join('')}
    </tbody></table></div></div>`));
  const cs = S.campaigns.filter(c => c.campaign_id !== '(unattributed)' && c.spend > 0);
  v.append(h(`<div class="grid g2" style="margin-top:14px"><div class="card"><h3>${S.phase === 'pre-event' ? 'Cost per registration' : 'Cost per verified visitor'} vs blended</h3><div class="chartbox"><canvas id="c-cpa"></canvas></div></div><div class="card"><h3>Show-up, cancellation and opt-out rates</h3><div class="chartbox"><canvas id="c-rates"></canvas></div></div></div>`));
  const key = S.phase === 'pre-event' ? 'cpr' : 'cpa';
  chart($('#c-cpa'), { data: { labels: cs.map(c => c.campaign_name), datasets: [{ type: 'bar', label: key === 'cpa' ? 'Cost / visitor (₹)' : 'Cost / registration (₹)', data: cs.map(c => c[key]), backgroundColor: cs.map(c => (c[key] > t[key] * 1.5 ? '#E8A39E' : c[key] < t[key] * 0.8 ? '#9BD6BB' : '#C9D7FB')) }, { type: 'line', label: 'Blended ₹' + t[key], data: cs.map(() => t[key]), borderColor: '#0E1B2E', borderDash: [6, 4], pointRadius: 0 }] }, options: { maintainAspectRatio: false } });
  chart($('#c-rates'), { type: 'bar', data: { labels: cs.map(c => c.campaign_name), datasets: [{ label: 'Show-up %', data: cs.map(c => c.showup_pct), backgroundColor: COLORS[1] }, { label: 'Cancel %', data: cs.map(c => c.cancel_pct), backgroundColor: COLORS[4] }, { label: 'Opt-out %', data: cs.map(c => c.optout_pct), backgroundColor: COLORS[2] }] }, options: { maintainAspectRatio: false } });
  v.append(h(`<div class="card" style="margin-top:14px"><h3>Weekly registrations by campaign</h3><p class="hint">What is driving changes week to week.</p><div class="chartbox" style="height:300px"><canvas id="c-weekly"></canvas></div></div>`));
  const series = cs.map(c => ({ c, s: G.series(app.E, { metric: 'registrations', campaign_id: c.campaign_id, to: app.asOf, granularity: 'week' }) }));
  const labels = [...new Set(series.flatMap(x => x.s.map(p => p.period)))].sort();
  chart($('#c-weekly'), { type: 'bar', data: { labels: labels.map(l => l.replace('week of ', '')), datasets: series.map((x, i) => ({ label: x.c.campaign_name, data: labels.map(l => x.s.find(p => p.period === l)?.value || 0), backgroundColor: COLORS[i % COLORS.length] })) }, options: { maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } } } });
}

// ---------------------------------------------------------------- decide
function decide(v, S) {
  const rec = G.recommend(S, app.E.rules); const r = app.E.rules;
  v.append(h(`<div class="grid g3">${rec.map(x => `<div class="card reco ${x.action}"><div class="row" style="justify-content:space-between"><b>${esc(x.campaign_name)}</b><span class="tag ${x.action}">${x.action}</span></div><p style="font-size:13px;margin:6px 0">${esc(x.reasons.join(' · ') || 'Not enough data')}</p><button class="btn small" data-rt="${esc(x.campaign_id)}" data-ra="${x.action}">Turn into a task</button></div>`).join('')}</div>`));
  v.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { const c = app.E.campaigns.find(x => x.campaign_id === b.dataset.rt); const verb = { scale: 'Scale', change: 'Fix the weakest stage of', stop: 'Stop new spend on', keep: 'Keep and monitor' }[b.dataset.ra];
    app.ov.tasks.push({ id: nextId('T', app.ov.tasks, 'id'), title: `${verb} ${c.campaign_name}`, campaign_id: c.campaign_id, owner: c.owner_name, status: 'todo', due_date: '', priority: b.dataset.ra === 'keep' ? 'low' : 'high', source: 'recommendation' }); save('task from recommendation: ' + c.campaign_name); });
  const opts = S.campaigns.filter(c => c.campaign_id !== '(unattributed)').map(c => `<option value="${esc(c.campaign_id)}">${esc(c.campaign_name)}</option>`).join('');
  const row = h(`<div class="grid g2" style="margin-top:14px">
    <div class="card"><h3>Decision rules</h3><p class="hint">Unit cost = cost per verified visitor after the event, cost per registration before it. Edits are saved and used by the AI analyst.</p>
      <form class="form" id="rules"><label>Scale if cost ≤ × blended<input name="scaleCpaRatio" type="number" step="0.05" value="${r.scaleCpaRatio}"></label><label>…and show-up ≥ %<input name="scaleShowup" type="number" value="${r.scaleShowup}"></label><label>Change if cost ≥ × blended<input name="stopCpaRatio" type="number" step="0.05" value="${r.stopCpaRatio}"></label><label>…or show-up &lt; %<input name="minShowup" type="number" value="${r.minShowup}"></label><div class="row"><button class="btn primary">Save rules</button></div></form>
      <p class="note">Stop = cost at least 1.3× the "change" line. These are policy thresholds, not facts; tune them with the team.</p></div>
    <div class="card"><h3>Budget what-if</h3><p class="hint">Move money between campaigns and see the estimated effect.</p>
      <form class="form" id="sim"><label>From<select name="from">${opts}</select></label><label>To<select name="to">${opts}</select></label><label>Amount (₹)<input name="amt" type="number" value="20000" min="1000" step="1000"></label><label>Marginal cost penalty<input name="pen" type="number" step="0.05" value="1.25"></label><div class="row"><button class="btn primary">Simulate</button></div></form>
      <div id="simout" style="margin-top:10px"></div></div></div>`);
  v.append(row);
  row.querySelector('[name=from]').value = 'C03'; row.querySelector('[name=to]').value = 'C04';
  $('#rules').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); for (const k in f) f[k] = +f[k]; app.ov.rules = { ...app.ov.rules, ...f }; save('decision rules updated'); };
  $('#sim').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const s = G.simulateShift(S, f.from, f.to, +f.amt, +f.pen);
    $('#simout').innerHTML = s.error ? `<p class="bad">${esc(s.error)}</p>` : `<p>Moving <b>${inr(s.amount_inr)}</b> from ${esc(s.from)} (₹${s.from_avg_cost} each) to ${esc(s.to)} (₹${s.to_avg_cost} average, ₹${s.assumed_marginal_cost_to} assumed at the margin): lose ~${s.est_lost}, gain ~${s.est_gained}, <b>net ${s.est_net >= 0 ? '+' : ''}${s.est_net} ${esc(s.unit)}</b>.</p><p class="note">${esc(s.assumption)}</p>`; };
}

// ---------------------------------------------------------------- tasks
function tasks(v) {
  const T = app.E.tasks; const camps = app.E.campaigns; const cname = id => camps.find(c => c.campaign_id === id)?.campaign_name || '';
  const f = app.taskFilter || {}; const owners = [...new Set(T.map(t => t.owner).filter(Boolean).concat(Object.values(app.E.owners)))].sort();
  const flt = t => (!f.owner || t.owner === f.owner) && (!f.campaign || t.campaign_id === f.campaign);
  v.append(h(`<div class="card"><h3>New task</h3><form class="form" id="tnew"><label style="grid-column:span 2">Task<input name="title" required></label><label>Campaign<select name="campaign_id"><option value="">–</option>${camps.map(c => `<option value="${esc(c.campaign_id)}">${esc(c.campaign_name)}</option>`).join('')}</select></label><label>Owner<input name="owner" list="owners"></label><datalist id="owners">${owners.map(o => `<option>${esc(o)}</option>`).join('')}</datalist><label>Due<input name="due_date" type="date"></label><label>Priority<select name="priority"><option>high</option><option selected>medium</option><option>low</option></select></label><div class="row"><button class="btn primary">Add</button></div></form>
    <div class="row" style="margin-top:10px"><span class="muted">Filter:</span><select id="fo"><option value="">All owners</option>${owners.map(o => `<option ${f.owner === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select><select id="fc"><option value="">All campaigns</option>${camps.map(c => `<option value="${esc(c.campaign_id)}" ${f.campaign === c.campaign_id ? 'selected' : ''}>${esc(c.campaign_name)}</option>`).join('')}</select><span class="muted">Overdue is judged against the dashboard date (${esc(app.asOf)}).</span></div></div>`));
  const k = h(`<div class="kanban" style="margin-top:14px">${['todo', 'doing', 'done'].map(s => `<div class="col"><h4>${{ todo: 'To do', doing: 'In progress', done: 'Done' }[s]} · ${T.filter(t => t.status === s && flt(t)).length}</h4>${T.filter(t => t.status === s && flt(t)).sort((a, b) => String(a.due_date || '9').localeCompare(String(b.due_date || '9'))).map(t => {
    const over = t.status !== 'done' && t.due_date && t.due_date < app.asOf;
    return `<div class="task ${over ? 'over' : ''}" data-id="${esc(t.id)}"><div class="t">${esc(t.title)}</div><div class="m">${esc(t.id)} · ${esc(t.owner || 'unassigned')}${t.campaign_id ? ' · ' + esc(cname(t.campaign_id)) : ''} · <span class="${t.priority === 'high' ? 'bad' : ''}">${esc(t.priority || '')}</span></div>${t.note ? `<div class="m">${esc(t.note)}</div>` : ''}<div class="row"><select data-f="status">${['todo', 'doing', 'done'].map(x => `<option ${t.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select><input type="date" data-f="due_date" value="${esc(t.due_date || '')}"><button class="btn small danger" data-del>Delete</button></div>${over ? '<div class="m bad">Overdue</div>' : ''}${t.source && t.source !== 'team' ? `<div class="src">from ${esc(t.source)}</div>` : ''}</div>`; }).join('')}</div>`).join('')}</div>`);
  v.append(k);
  $('#tnew').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); app.ov.tasks.push({ id: nextId('T', app.ov.tasks, 'id'), ...f, status: 'todo', source: 'team' }); save('task added: ' + f.title); };
  $('#fo').onchange = e => { app.taskFilter = { ...f, owner: e.target.value }; render(); };
  $('#fc').onchange = e => { app.taskFilter = { ...f, campaign: e.target.value }; render(); };
  k.querySelectorAll('.task').forEach(el => { const t = app.ov.tasks.find(x => x.id === el.dataset.id); if (!t) return;
    el.querySelectorAll('[data-f]').forEach(inp => inp.onchange = () => { t[inp.dataset.f] = inp.value; save(`task ${t.id} ${inp.dataset.f} → ${inp.value}`); });
    el.querySelector('[data-del]').onclick = () => { app.ov.tasks = app.ov.tasks.filter(x => x.id !== t.id); save('task deleted: ' + t.title); }; });
}

// ---------------------------------------------------------------- data
function data(v) {
  const E = app.E; const baseN = app.base.targets.length;
  v.append(h(`<div class="card"><h3>Targets and budget</h3><p class="hint">Each version applies from its effective date. Editing a target changes every "% of goal", recommendation and AI answer.</p><div class="tablewrap"><table id="tt"><thead><tr><th>Version</th><th>Effective from</th><th>Identified goal</th><th>Registration goal</th><th>Visitor goal</th><th>Budget (₹)</th><th></th></tr></thead><tbody>
    ${E.targets.map((t, i) => `<tr data-i="${i}"><td class="l"><input data-k="target_version" value="${esc(t.target_version)}"></td><td><input type="date" data-k="effective_at" value="${esc(G.dateOf(t.effective_at))}"></td><td><input type="number" data-k="identified_external_people_goal" value="${esc(t.identified_external_people_goal)}"></td><td><input type="number" data-k="registration_goal" value="${esc(t.registration_goal)}"></td><td><input type="number" data-k="unique_external_visitors_goal" value="${esc(t.unique_external_visitors_goal)}"></td><td><input type="number" data-k="marketing_budget_inr" value="${esc(t.marketing_budget_inr)}"></td><td><button class="btn small" data-save>Save</button></td></tr>`).join('')}
    </tbody></table></div><button class="btn" id="addt" style="margin-top:8px">Add target version</button></div>`));
  v.querySelectorAll('#tt tr[data-i]').forEach(tr => tr.querySelector('[data-save]').onclick = () => {
    const i = +tr.dataset.i; const t = E.targets[i]; const ed = {};
    tr.querySelectorAll('input').forEach(inp => { const k = inp.dataset.k; ed[k] = k === 'effective_at' ? inp.value + 'T09:00:00+05:30' : k === 'target_version' ? inp.value : +inp.value; });
    const bi = app.base.targets.findIndex(b => b.target_version === t.target_version && b.effective_at === (app.base.targets.find(x => x.target_version === t.target_version)?.effective_at));
    const nIdx = app.ov.newTargets.findIndex(x => x.target_version === t.target_version && x.effective_at === t.effective_at);
    if (nIdx >= 0) app.ov.newTargets[nIdx] = { ...app.ov.newTargets[nIdx], ...ed };
    else if (bi >= 0) app.ov.targetEdits[bi] = { ...(app.ov.targetEdits[bi] || {}), ...ed };
    save('target "' + ed.target_version + '" edited'); });
  $('#addt').onclick = () => { const last = E.targets[E.targets.length - 1] || {}; app.ov.newTargets.push({ ...last, target_version: 'New plan ' + (app.ov.newTargets.length + 1), effective_at: app.asOf + 'T09:00:00+05:30' }); save('target version added'); };

  const cid = app.dailyCampaign; const rows = E.daily.filter(r => r.campaign_id === cid).sort((a, b) => a.activity_date.localeCompare(b.activity_date));
  const F = [['impressions', 'Impressions'], ['clicks', 'Clicks'], ['reported_reach', 'Reach'], ['landing_page_sessions', 'Sessions'], ['registration_starts', 'Form starts'], ['marketing_spend_inr', 'Spend ₹']];
  const dc = h(`<div class="card" style="margin-top:14px"><h3>Daily campaign activity</h3><p class="hint">Change spend or traffic for any day (e.g. a late vendor invoice) and the funnel, CPA and AI answers update.</p>
    <div class="row"><select id="dcamp">${E.campaigns.map(c => `<option value="${esc(c.campaign_id)}" ${c.campaign_id === cid ? 'selected' : ''}>${esc(c.campaign_name)}</option>`).join('')}</select><span class="muted">${rows.length} days · spend ${inr(rows.reduce((t, r) => t + (+r.marketing_spend_inr || 0), 0))}</span></div>
    <form class="form" id="dadd" style="margin-top:10px"><label>Date<input type="date" name="activity_date" required value="${esc(app.asOf)}"></label>${F.map(([k, l]) => `<label>${l}<input type="number" name="${k}" value="0"></label>`).join('')}<div class="row"><button class="btn primary">Add day</button></div></form>
    <div class="tablewrap" style="max-height:420px;overflow:auto;margin-top:10px"><table id="dt"><thead><tr><th>Date</th>${F.map(([, l]) => `<th>${l}</th>`).join('')}<th></th></tr></thead><tbody>
    ${rows.map(r => `<tr data-id="${esc(r.activity_id)}"><td>${esc(r.activity_date)}${app.ov.dailyEdits[r.activity_id] || String(r.activity_id).startsWith('NEW') ? ' <span class="tag change">edited</span>' : ''}</td>${F.map(([k]) => `<td><input type="number" data-k="${k}" value="${esc(r[k])}" style="width:96px"></td>`).join('')}<td><button class="btn small" data-save>Save</button> <button class="btn small danger" data-del>✕</button></td></tr>`).join('')}
    </tbody></table></div></div>`);
  v.append(dc);
  $('#dcamp').onchange = e => { app.dailyCampaign = e.target.value; render(); };
  $('#dadd').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const c = E.campaigns.find(x => x.campaign_id === cid); const row = { campaign_name: c.campaign_name, owner_name: c.owner_name, activity_date: f.activity_date, platform: 'manual entry', activity_id: 'NEW-' + cid + '-' + Date.now().toString(36), campaign_id: cid, owner_id: c.owner_id }; for (const [k] of F) row[k] = +f[k] || 0; app.ov.newDaily.push(row); save(`daily activity added for ${c.campaign_name} on ${f.activity_date}`); };
  dc.querySelectorAll('#dt tr[data-id]').forEach(tr => { const id = tr.dataset.id;
    tr.querySelector('[data-save]').onclick = () => { const ed = {}; tr.querySelectorAll('input').forEach(i => (ed[i.dataset.k] = +i.value)); const n = app.ov.newDaily.find(x => x.activity_id === id); if (n) Object.assign(n, ed); else app.ov.dailyEdits[id] = { ...(app.ov.dailyEdits[id] || {}), ...ed }; save(`daily row ${id} edited`); };
    tr.querySelector('[data-del]').onclick = () => { app.ov.deletedDaily.push(id); save(`daily row ${id} removed`); }; });

  const io = h(`<div class="grid g2" style="margin-top:14px"><div class="card"><h3>Swap the dataset</h3><p class="hint">Upload a workbook with the same sheets as the RISA file (e.g. a changed copy) to test the dashboard and the AI analyst on new data. It stays in this browser.</p>
      <div class="row"><input type="file" id="imp" accept=".xlsx,.xls"><button class="btn" id="unimp">Back to original dataset</button></div><p id="impmsg" class="muted"></p></div>
    <div class="card"><h3>Saved changes</h3><div class="row"><button class="btn" id="exp">Export changes (JSON)</button><button class="btn danger" id="rst">Reset all changes</button></div>
      <ul style="font-size:12.5px;max-height:180px;overflow:auto;padding-left:18px">${app.ov.log.slice(0, 40).map(l => `<li>${esc(l.at.slice(0, 16).replace('T', ' '))} · ${esc(l.what)}</li>`).join('') || '<li class="muted">No changes yet</li>'}</ul></div></div>`);
  v.append(io);
  $('#exp').onclick = async () => { const json = JSON.stringify(app.ov, null, 2);
    if (window.claude && typeof window.claude.use === 'function') { try { const dl = await window.claude.use('downloads'); if (dl) { await dl.save({ filename: 'campusfest-growth-changes.json', data: json }); toast('Export offered for download'); return; } } catch (e) { if (e && e.code === 'declined') return; } toast('Download is not available in this view'); return; }
    const b = new Blob([json], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'campusfest-growth-changes.json'; a.click(); };
  $('#rst').onclick = async () => { if (!$('#rst').dataset.armed) { $('#rst').dataset.armed = 1; $('#rst').textContent = 'Click again to confirm reset'; return; } await store.resetOverlay(); app.ov = G.emptyOverlay(); app.ov.tasks = seedTasks(); app.ov.seeded = true; await store.saveOverlay(app.ov); recompute(); render(); toast('All changes reset'); };
  $('#unimp').onclick = async () => { await store.clearImported(); location.reload(); };
  $('#imp').onchange = async e => { const file = e.target.files[0]; if (!file) return; $('#impmsg').textContent = 'Reading ' + file.name + '…'; try { const raw = await importWorkbook(file); await store.saveImported(raw); $('#impmsg').textContent = 'Imported. Reloading…'; setTimeout(() => location.reload(), 400); } catch (err) { $('#impmsg').textContent = 'Import failed: ' + err.message; } };
}

const SHEETS = { Event: ['event', ['history_start', 'history_end', 'event_starts_at', 'event_ends_at'], []], Targets: ['targets', ['effective_at'], []], Campaigns: ['campaigns', ['created_at', 'planned_start_at', 'planned_end_at'], []], 'Daily Marketing': ['daily', [], ['activity_date']], People: ['people', ['first_seen_at'], []], 'Interest and Engagement': ['interactions', ['occurred_at'], []], Registrations: ['registrations', ['registered_at'], []], 'Registration History': ['history', ['effective_at'], []], 'Check-ins': ['checkins', ['occurred_at'], []] };
async function importWorkbook(file) {
  if (!window.XLSX) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = res; s.onerror = () => rej(new Error('could not load the spreadsheet reader')); document.head.appendChild(s); });
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const pad = n => String(n).padStart(2, '0');
  const conv = (v, dateOnly) => {
    if (v == null || v === '') return null;
    if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 864e5)); const s = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; return dateOnly ? s : `${s}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+05:30`; }
    const s = String(v).trim(); if (dateOnly) return s.slice(0, 10); return /[+-]\d\d:\d\d$|Z$/.test(s) ? s : (s.length === 10 ? s + 'T00:00:00+05:30' : s.replace(' ', 'T') + '+05:30');
  };
  const raw = { meta: { name: 'Imported workbook', imported_name: file.name, readme: [] }, field_guide: app.base.field_guide };
  const missing = [];
  for (const [sheet, [key, dt, donly]] of Object.entries(SHEETS)) {
    const ws = wb.Sheets[sheet]; if (!ws) { missing.push(sheet); continue; }
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, blankrows: false }); const cols = (aoa[0] || []).map(String);
    raw[key] = { cols, rows: aoa.slice(1).filter(r => r.some(x => x != null && x !== '')).map(r => cols.map((c, i) => (dt.includes(c) ? conv(r[i], false) : donly.includes(c) ? conv(r[i], true) : (r[i] ?? null)))) };
  }
  if (missing.length) throw new Error('missing sheets: ' + missing.join(', '));
  return raw;
}

// ---------------------------------------------------------------- 2026 plan
function plan(v, S) {
  const P = app.ov.plan || G.defaultPlan(); const M = G.planModel(P);
  const hist = G.snapshot(app.E, G.latestDataDate(app.E)).totals; const peakShare = Math.max(...Object.values(hist.visitors_by_day || { x: 0 })) / (hist.verified_unique_external_visitors || 1);
  const seg = (i, s) => `<tr data-i="${i}"><td class="l">${esc(s.name)}</td>${[0, 1].map(k => `<td><input type="number" data-f="reach" data-k="${k}" value="${s.reach[k]}" style="width:100px"></td><td><input type="number" step="0.01" data-f="reg_yield_pct" data-k="${k}" value="${s.reg_yield_pct[k]}" style="width:70px"></td><td><input type="number" data-f="showup_pct" data-k="${k}" value="${s.showup_pct[k]}" style="width:60px"></td><td><input type="number" data-f="cost_inr" data-k="${k}" value="${s.cost_inr[k]}" style="width:90px"></td>`).join('')}</tr>`;
  v.append(h(`<div class="grid g4">
    <div class="card kpi"><div class="lbl">2025 actual (data)</div><div class="val">${num(hist.verified_unique_external_visitors)}</div><div class="goal">${inr(hist.spend_inr)} · ${inr(hist.cost_per_verified_visitor_inr)} per visitor</div></div>
    <div class="card kpi"><div class="lbl">2026 base · ${esc(P.city)}</div><div class="val">${num(M.base.total)}</div><div class="goal">${inr(M.base.cost)} · ${inr(M.base.cpa)} per visitor · +${Math.round((M.base.total / hist.verified_unique_external_visitors - 1) * 100)}%</div></div>
    <div class="card kpi"><div class="lbl">2026 stretch</div><div class="val">${num(M.stretch.total)}</div><div class="goal">${inr(M.stretch.cost)} · ${inr(M.stretch.cpa)} per visitor · +${Math.round((M.stretch.total / hist.verified_unique_external_visitors - 1) * 100)}%</div></div>
    <div class="card kpi"><div class="lbl">Busiest-day check</div><div class="val">${num(M.stretch.total * peakShare)}</div><div class="goal">stretch busiest day on a ${num(P.capacity_stretch || 5000)} venue (${Math.round(M.stretch.total * peakShare / (P.capacity_stretch || 5000) * 100)}%) · base ${num(M.base.total * peakShare)} on ${num(P.capacity_base || 4000)} (${Math.round(M.base.total * peakShare / (P.capacity_base || 4000) * 100)}%) · ${Math.round(peakShare * 1000) / 10}% of 2025 visitors came on the busiest day</div></div></div>`));
  const t = h(`<div class="card" style="margin-top:14px"><h3>Audience funnel: reach → registrations → attendees</h3><p class="hint">Inputs are assumptions (editable). Yield = registrations ÷ reported reach. 2025 benchmark: 0.42% yield, 68.75% show-up.</p><div class="tablewrap"><table id="pt"><thead><tr><th>Segment</th><th>Reach (base)</th><th>Yield %</th><th>Show-up %</th><th>Cost ₹</th><th>Reach (stretch)</th><th>Yield %</th><th>Show-up %</th><th>Cost ₹</th></tr></thead><tbody>${P.segments.map((s, i) => seg(i, s)).join('')}</tbody></table></div>
    <div class="tablewrap" style="margin-top:12px"><table><thead><tr><th>Result</th><th>Reach</th><th>Registrations</th><th>Attendees</th><th>Walk-ins</th><th>Total</th><th>Marketing ₹</th><th>₹ / visitor</th></tr></thead><tbody>${['base', 'stretch'].map(k => `<tr><td>${k}</td><td>${num(M[k].reach)}</td><td>${num(M[k].regs)}</td><td>${num(M[k].att)}</td><td>${num(M[k].walkins)}</td><td><b>${num(M[k].total)}</b></td><td>${inr(M[k].cost)}</td><td>${inr(M[k].cpa)}</td></tr>`).join('')}</tbody></table></div>
    <div class="row" style="margin-top:10px"><button class="btn primary" id="psave">Save plan</button><button class="btn" id="preset">Restore deck numbers</button></div></div>`);
  v.append(t);
  $('#psave').onclick = () => { const p = JSON.parse(JSON.stringify(P)); t.querySelectorAll('#pt tr[data-i]').forEach(tr => tr.querySelectorAll('input').forEach(inp => (p.segments[+tr.dataset.i][inp.dataset.f][+inp.dataset.k] = +inp.value))); app.ov.plan = p; save('2026 plan assumptions updated'); };
  $('#preset').onclick = () => { app.ov.plan = null; save('2026 plan reset to deck numbers'); };
}

// ---------------------------------------------------------------- boot
(async function boot() {
  await store.init();
  const imported = await store.loadImported();
  const raw = imported || (await import('../data/campusfest2025.js')).default;
  app.sourceLabel = imported ? `Imported: ${imported.meta?.imported_name || 'workbook'}` : 'Original RISA dataset';
  app.base = G.prepareBase(raw);
  app.ov = await store.loadOverlay();
  if (!app.ov.seeded) { app.ov.tasks = seedTasks(); app.ov.seeded = true; await store.saveOverlay(app.ov); }
  recompute();
  app.asOf = G.latestDataDate(app.E);
  const inp = $('#asof'); inp.value = app.asOf; inp.min = G.dateOf(app.E.event.history_start); inp.max = app.asOf;
  inp.onchange = () => { if (inp.value) { app.asOf = inp.value; render(); } };
  document.querySelectorAll('#nav a').forEach(a => a.onclick = () => { app.tab = a.dataset.tab; render(); window.scrollTo(0, 0); });
  $('#open-chat').onclick = app.openChat; $('#chat-close').onclick = () => $('#chat').classList.remove('open');
  $('#chat-gear').onclick = () => ($('#chat-settings').hidden = !$('#chat-settings').hidden);
  app.chat = makeChat(app);
  const q = new URLSearchParams(location.search); if (q.get('tab') && TITLES[q.get('tab')]) app.tab = q.get('tab'); if (q.get('asof')) { app.asOf = q.get('asof'); inp.value = app.asOf; }
  if (q.get('campaign')) app.sel = q.get('campaign');
  render();
  if (q.get('selftest')) {
    const r = app.chat.run; const out = {
      overview: r('get_overview', {}).totals.verified_unique_external_visitors,
      table_top_cpa: r('get_campaign_table', { sort_by: 'cpa' }).campaigns.slice(0, 2).map(c => [c.campaign_name, c.cpa]),
      series_week: r('get_series', { metric: 'registrations', campaign_id: 'C02', granularity: 'week' }).points.slice(0, 3),
      diag: r('diagnose_bottlenecks', {}).campaigns.find(c => c.campaign_id === 'C02').bottleneck,
      reco: r('get_recommendations', {}).recommendations.map(x => x.campaign_id + ':' + x.action).join(' '),
      sim: r('simulate_budget_shift', { from_campaign_id: 'C03', to_campaign_id: 'C04', amount_inr: 20000 }).est_net,
      proj: r('get_projection', { as_of: '2025-03-20' }).projected_visitors,
      query: r('query_data', { table: 'checkins', filters: [{ field: 'source', op: '=', value: 'manual' }], metric_type: 'count_distinct', metric_field: 'person_id', external_only: true }).value,
      calc: r('calculate', { expression: '93000/340' }).result,
      tasks: r('get_tasks', {}).tasks.length,
      notes: r('get_data_notes', {}).cannot_answer.length,
      bad_tool: r('nope', {}), bad_campaign: r('propose_campaign_update', { campaign_id: 'C99', reason: 'x' }),
      schema_ok: (await import('./chat.js')).TOOLS.length };
    const pre = document.createElement('pre'); pre.id = 'selftest'; pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
  }
})().catch(e => { document.getElementById('view').innerHTML = '<div class="card bad">Could not load the data: ' + String(e.message || e) + '</div>'; });
