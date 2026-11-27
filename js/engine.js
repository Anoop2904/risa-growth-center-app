// Metrics engine: every number in the dashboard and every chatbot answer comes from here.
// Rules follow the dataset's own guidance:
//  - a selected date means end of that day in IST (Asia/Kolkata)
//  - duplicate source IDs (import retries) count once
//  - attendance = distinct EXTERNAL people with an admitted + verified check-in
//  - registration status = latest history version at or before the selected date
//  - reach / impressions / sessions are anonymous platform counts, not unique people

export const IST = '+05:30';
export const endOfDay = d => Date.parse(d + 'T23:59:59.999' + IST);
export const ts = s => (s ? Date.parse(s) : NaN);
export const dateOf = s => (s ? s.slice(0, 10) : null);
const sum = (a, f) => a.reduce((t, x) => t + (+f(x) || 0), 0);
const r1 = x => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
const r0 = x => (x == null || !isFinite(x) ? null : Math.round(x));
const pct = (a, b) => (b ? r1((a / b) * 100) : null);
const div = (a, b) => (b ? a / b : null);

function toObjects(t) {
  if (!t) return [];
  if (Array.isArray(t)) return t;
  return t.rows.map(r => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])));
}
function dedupe(rows, key) {
  const seen = new Set(), out = []; let dup = 0;
  for (const r of rows) { const k = r[key]; if (k != null && seen.has(k)) { dup++; continue; } seen.add(k); out.push(r); }
  return { rows: out, dup };
}

export function prepareBase(raw) {
  const base = {
    meta: raw.meta || {}, field_guide: raw.field_guide || [],
    event: toObjects(raw.event)[0] || {},
    targets: toObjects(raw.targets),
    campaigns: toObjects(raw.campaigns),
    people: toObjects(raw.people),
  };
  const d = dedupe(toObjects(raw.daily), 'activity_id');
  const h = dedupe(toObjects(raw.history), 'history_id');
  const c = dedupe(toObjects(raw.checkins), 'event_id');
  const i = dedupe(toObjects(raw.interactions), 'interaction_id');
  const g = dedupe(toObjects(raw.registrations), 'registration_id');
  Object.assign(base, { daily: d.rows, history: h.rows, checkins: c.rows, interactions: i.rows, registrations: g.rows });
  base.quality = { duplicate_daily_rows: d.dup, duplicate_history_rows: h.dup, duplicate_checkin_rows: c.dup, duplicate_interactions: i.dup, duplicate_registrations: g.dup };
  return base;
}

export const emptyOverlay = () => ({
  version: 1, campaignEdits: {}, newCampaigns: [], dailyEdits: {}, newDaily: [], deletedDaily: [],
  targetEdits: {}, newTargets: [], tasks: [], rules: { scaleCpaRatio: 0.8, stopCpaRatio: 1.5, minShowup: 55, scaleShowup: 75 },
  plan: null, log: [],
});

// Merge the original (or imported) data with the user's saved edits.
export function effective(base, ov) {
  const campaigns = base.campaigns.map(c => ({ status: 'active', planned_budget_inr: null, ...c, ...(ov.campaignEdits[c.campaign_id] || {}) }))
    .concat(ov.newCampaigns.map(c => ({ ...c, ...(ov.campaignEdits[c.campaign_id] || {}) })));
  const del = new Set(ov.deletedDaily);
  const daily = base.daily.filter(r => !del.has(r.activity_id)).map(r => ({ ...r, ...(ov.dailyEdits[r.activity_id] || {}) }))
    .concat(ov.newDaily.filter(r => !del.has(r.activity_id)));
  const targets = base.targets.map((t, i) => ({ ...t, ...(ov.targetEdits[i] || {}) })).concat(ov.newTargets)
    .sort((a, b) => ts(a.effective_at) - ts(b.effective_at));
  const owners = {};
  for (const c of campaigns) if (c.owner_id) owners[c.owner_id] = c.owner_name;
  return { ...base, campaigns, daily, targets, tasks: ov.tasks, rules: ov.rules, owners };
}

export function latestDataDate(E) {
  return E.event.history_end ? dateOf(E.event.history_end) : dateOf(E.daily.reduce((m, r) => (r.activity_date > m ? r.activity_date : m), ''));
}

export function targetAt(E, asOf) {
  const t = endOfDay(asOf); let cur = null;
  for (const x of E.targets) if (ts(x.effective_at) <= t) cur = x;
  return cur;
}

// Core snapshot used everywhere.
export function snapshot(E, asOf) {
  const T = endOfDay(asOf);
  const ext = new Set(E.people.filter(p => p.person_type === 'external').map(p => p.person_id));
  const personType = Object.fromEntries(E.people.map(p => [p.person_id, p.person_type]));
  const camps = E.campaigns;
  const byC = {};
  const blank = () => ({ spend: 0, impressions: 0, clicks: 0, reach: 0, sessions: 0, starts_anon: 0, identified: 0, registered: 0, confirmed: 0, interested: 0, waitlisted: 0, cancelled: 0, attended: 0, attended_registrants: 0, opt_outs: 0, email_sent: 0, email_opened: 0, email_clicked: 0, brochure: 0, questions: 0, starts_identified: 0, days_active: 0 });
  for (const c of camps) byC[c.campaign_id] = blank();
  const U = '(unattributed)';
  const get = id => (byC[id || U] ||= blank());

  // anonymous daily activity
  const daySet = {};
  for (const r of E.daily) {
    if (!r.activity_date || r.activity_date > asOf) continue;
    const b = get(r.campaign_id);
    b.spend += +r.marketing_spend_inr || 0; b.impressions += +r.impressions || 0; b.clicks += +r.clicks || 0;
    b.reach += +r.reported_reach || 0; b.sessions += +r.landing_page_sessions || 0; b.starts_anon += +r.registration_starts || 0;
    (daySet[r.campaign_id] ||= new Set()).add(r.activity_date);
  }
  for (const id in daySet) get(id).days_active = daySet[id].size;

  // identified external people (cumulative distinct)
  let identified = 0, walkInIdentities = 0;
  for (const p of E.people) {
    if (p.person_type !== 'external' || ts(p.first_seen_at) > T) continue;
    identified++; get(p.first_campaign_id).identified++;
    if (p.first_touch_source === 'walk_in') walkInIdentities++;
  }

  // registrations by external people, as of date
  const regs = E.registrations.filter(r => ext.has(r.person_id) && ts(r.registered_at) <= T);
  const regPersons = new Set(regs.map(r => r.person_id));
  const regCampaignByPerson = {};
  for (const r of regs) { get(r.campaign_id).registered++; regCampaignByPerson[r.person_id] = r.campaign_id; }
  // latest status per registration at the date
  const latest = {};
  for (const h of E.history) {
    const t = ts(h.effective_at); if (t > T) continue;
    const cur = latest[h.registration_id];
    if (!cur || t > ts(cur.effective_at) || (t === ts(cur.effective_at) && h.history_id > cur.history_id)) latest[h.registration_id] = h;
  }
  const status = { confirmed: 0, interested: 0, waitlisted: 0, cancelled: 0, no_history_yet: 0 };
  for (const r of regs) {
    const s = latest[r.registration_id]?.status;
    if (!s) { status.no_history_yet++; continue; }
    status[s] = (status[s] || 0) + 1; get(r.campaign_id)[s]++;
  }

  // verified attendance
  const att = new Map(); // person_id -> first verified check-in
  let deniedOrPending = 0, nonExternalAdmits = new Set(), unverified = 0;
  const dayVisitors = {};
  for (const c of E.checkins) {
    if (ts(c.occurred_at) > T) continue;
    const ok = c.result === 'admitted' && c.verification === 'verified';
    if (!ok) { if (c.result !== 'admitted') deniedOrPending++; else unverified++; continue; }
    if (!ext.has(c.person_id)) { nonExternalAdmits.add(c.person_id); continue; }
    (dayVisitors[dateOf(c.occurred_at)] ||= new Set()).add(c.person_id);
    const cur = att.get(c.person_id);
    if (!cur || ts(c.occurred_at) < ts(cur.occurred_at)) att.set(c.person_id, c);
  }
  let walkins = 0;
  for (const [pid, c] of att) {
    const camp = c.campaign_id || regCampaignByPerson[pid] || null;
    get(camp).attended++;
    if (regPersons.has(pid)) get(regCampaignByPerson[pid]).attended_registrants++;
    if (!c.registration_id && !regPersons.has(pid)) walkins++;
  }
  const attendedRegistrants = [...att.keys()].filter(p => regPersons.has(p)).length;

  // identified engagement
  for (const it of E.interactions) {
    if (ts(it.occurred_at) > T || !ext.has(it.person_id)) continue;
    const b = get(it.campaign_id);
    switch (it.event_type) {
      case 'opted_out': b.opt_outs++; break; case 'nurture_email_sent': b.email_sent++; break;
      case 'nurture_email_opened': b.email_opened++; break; case 'nurture_email_clicked': b.email_clicked++; break;
      case 'brochure_download': b.brochure++; break; case 'event_question_submitted': b.questions++; break;
      case 'registration_start': b.starts_identified++; break;
    }
  }

  const tot = blank();
  for (const id in byC) for (const k in tot) tot[k] += byC[id][k];
  const target = targetAt(E, asOf);
  const eventStart = ts(E.event.event_starts_at), eventEnd = ts(E.event.event_ends_at);
  const phase = T < eventStart ? 'pre-event' : T <= eventEnd ? 'during event' : 'post-event';

  const rows = Object.entries(byC).map(([id, b]) => {
    const c = camps.find(x => x.campaign_id === id) || { campaign_id: id, campaign_name: id === U ? 'Unattributed (walk-ins / no campaign)' : id };
    return metricsRow(c, b);
  });
  const total = metricsRow({ campaign_id: 'ALL', campaign_name: 'All campaigns' }, tot);
  total.attended = att.size; total.registered = regPersons.size; total.identified = identified;
  total.cpa = r0(div(tot.spend, att.size)); total.cpr = r0(div(tot.spend, regPersons.size));
  total.showup_pct = pct(attendedRegistrants, regPersons.size);

  return {
    as_of: asOf, phase, event: E.event.event_name, target,
    totals: {
      spend_inr: tot.spend, budget_inr: target?.marketing_budget_inr ?? null, budget_used_pct: pct(tot.spend, target?.marketing_budget_inr),
      impressions: tot.impressions, clicks: tot.clicks, reported_reach_sum: tot.reach, landing_sessions: tot.sessions, registration_starts_anonymous: tot.starts_anon,
      identified_external_people: identified, registered_external_people: regPersons.size, registrations_status: status,
      verified_unique_external_visitors: att.size, attended_registrants: attendedRegistrants, walk_in_visitors: walkins,
      showup_rate_pct: pct(attendedRegistrants, regPersons.size), no_shows: phase === 'post-event' ? regPersons.size - attendedRegistrants : null,
      visitors_by_day: Object.fromEntries(Object.entries(dayVisitors).sort().map(([d, s]) => [d, s.size])),
      cost_per_registration_inr: r0(div(tot.spend, regPersons.size)), cost_per_verified_visitor_inr: r0(div(tot.spend, att.size)),
      excluded: { denied_or_pending_checkins: deniedOrPending, admitted_but_unverified: unverified, admitted_non_external_people: nonExternalAdmits.size, walk_in_identities: walkInIdentities },
    },
    vs_target: target ? {
      target_version: target.target_version,
      identified: { actual: identified, goal: target.identified_external_people_goal, pct: pct(identified, target.identified_external_people_goal) },
      registrations: { actual: regPersons.size, goal: target.registration_goal, pct: pct(regPersons.size, target.registration_goal) },
      visitors: { actual: att.size, goal: target.unique_external_visitors_goal, pct: pct(att.size, target.unique_external_visitors_goal) },
      spend: { actual: tot.spend, budget: target.marketing_budget_inr, pct: pct(tot.spend, target.marketing_budget_inr) },
    } : null,
    campaigns: rows, total,
  };
}

function metricsRow(c, b) {
  return {
    campaign_id: c.campaign_id, campaign_name: c.campaign_name, channel: c.channel || null, owner: c.owner_name || null, status: c.status || null,
    planned_budget_inr: c.planned_budget_inr ?? null,
    spend: b.spend, impressions: b.impressions, clicks: b.clicks, reach_sum: b.reach, sessions: b.sessions, starts_anon: b.starts_anon,
    identified: b.identified, registered: b.registered, confirmed: b.confirmed, interested: b.interested, waitlisted: b.waitlisted, cancelled: b.cancelled,
    attended: b.attended, attended_registrants: b.attended_registrants, opt_outs: b.opt_outs,
    email_open_pct: pct(b.email_opened, b.email_sent), email_click_pct: pct(b.email_clicked, b.email_sent),
    ctr_pct: pct(b.clicks, b.impressions), click_to_session_pct: pct(b.sessions, b.clicks),
    identified_to_registered_pct: pct(b.registered, b.identified), registered_to_confirmed_pct: pct(b.confirmed, b.registered),
    showup_pct: pct(b.attended_registrants, b.registered), cancel_pct: pct(b.cancelled, b.registered), optout_pct: pct(b.opt_outs, b.identified),
    cpr: b.spend ? r0(div(b.spend, b.registered)) : null, cpa: b.spend ? r0(div(b.spend, b.attended)) : null, cost_per_identified: b.spend ? r0(div(b.spend, b.identified)) : null,
    days_active: b.days_active,
  };
}

// Daily / weekly series for charts and the chatbot.
export function series(E, { metric, campaign_id = null, from = null, to, granularity = 'day', cumulative = false }) {
  const ext = new Set(E.people.filter(p => p.person_type === 'external').map(p => p.person_id));
  const T = endOfDay(to);
  const m = {};
  const add = (d, v = 1) => { if (!d || d > to || (from && d < from)) return; m[d] = (m[d] || 0) + v; };
  const okC = id => !campaign_id || id === campaign_id;
  const dailyField = { spend: 'marketing_spend_inr', impressions: 'impressions', clicks: 'clicks', reach: 'reported_reach', sessions: 'landing_page_sessions', registration_starts: 'registration_starts' }[metric];
  if (dailyField) for (const r of E.daily) { if (okC(r.campaign_id)) add(r.activity_date, +r[dailyField] || 0); }
  else if (metric === 'identified') for (const p of E.people) { if (p.person_type === 'external' && okC(p.first_campaign_id) && ts(p.first_seen_at) <= T) add(dateOf(p.first_seen_at)); }
  else if (metric === 'registrations') for (const r of E.registrations) { if (ext.has(r.person_id) && okC(r.campaign_id) && ts(r.registered_at) <= T) add(dateOf(r.registered_at)); }
  else if (metric === 'visitors') {
    const first = new Map();
    for (const c of E.checkins) if (c.result === 'admitted' && c.verification === 'verified' && ext.has(c.person_id) && ts(c.occurred_at) <= T && okC(c.campaign_id)) {
      const d = dateOf(c.occurred_at); if (!first.has(c.person_id) || d < first.get(c.person_id)) first.set(c.person_id, d);
    }
    for (const d of first.values()) add(d);
  } else if (metric === 'opt_outs') for (const it of E.interactions) { if (it.event_type === 'opted_out' && ext.has(it.person_id) && okC(it.campaign_id) && ts(it.occurred_at) <= T) add(dateOf(it.occurred_at)); }
  else throw new Error('Unknown metric ' + metric);
  let keys = Object.keys(m).sort();
  let out = keys.map(k => ({ period: k, value: m[k] }));
  if (granularity === 'week') {
    const w = {};
    for (const p of out) { const d = new Date(p.period + 'T00:00:00Z'); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day); const k = d.toISOString().slice(0, 10); w[k] = (w[k] || 0) + p.value; }
    out = Object.keys(w).sort().map(k => ({ period: 'week of ' + k, value: w[k] }));
  }
  if (cumulative) { let c = 0; out = out.map(p => ({ ...p, value: (c += p.value) })); }
  return out;
}

// Diagnosis: where each campaign leaks vs the blended funnel.
export function diagnose(S) {
  const t = S.total; const stages = [
    ['ctr_pct', 'impression → click'], ['click_to_session_pct', 'click → landing session'],
    ['identified_to_registered_pct', 'identified → registered'], ['registered_to_confirmed_pct', 'registered → confirmed'], ['showup_pct', 'registered → attended'],
  ];
  return S.campaigns.filter(c => c.campaign_id !== '(unattributed)' && (c.spend || c.registered)).map(c => {
    let worst = null;
    for (const [k, label] of stages) {
      if (c[k] == null || t[k] == null || !t[k]) continue;
      const rel = c[k] / t[k];
      if (!worst || rel < worst.rel) worst = { stage: label, field: k, value: c[k], blended: t[k], rel: Math.round(rel * 100) / 100 };
    }
    if (worst && worst.rel >= 0.9) worst = { ...worst, stage: 'none clear (all stages within 10% of blended)', clear: false }; else if (worst) worst.clear = true;
    return { campaign_id: c.campaign_id, campaign_name: c.campaign_name, bottleneck: worst };
  });
}

// Scale / change / stop recommendation with the rules the team set.
export function recommend(S, rules) {
  const t = S.total; const post = S.phase !== 'pre-event';
  const unitKey = post ? 'cpa' : 'cpr'; const blended = t[unitKey];
  return S.campaigns.filter(c => c.campaign_id !== '(unattributed)' && c.spend > 0).map(c => {
    const unit = c[unitKey]; const ratio = unit && blended ? Math.round((unit / blended) * 100) / 100 : null;
    let action = 'keep', why = [];
    if (ratio != null && ratio <= rules.scaleCpaRatio && (!post || (c.showup_pct ?? 0) >= rules.scaleShowup)) { action = 'scale'; why.push(`${unitKey.toUpperCase()} ₹${unit} is ${ratio}× blended ₹${blended}`); if (post) why.push(`show-up ${c.showup_pct}% ≥ ${rules.scaleShowup}%`); }
    else if ((ratio != null && ratio >= rules.stopCpaRatio) || (post && c.showup_pct != null && c.showup_pct < rules.minShowup)) {
      action = (ratio != null && ratio >= rules.stopCpaRatio * 1.3) ? 'stop' : 'change';
      if (ratio != null) why.push(`${unitKey.toUpperCase()} ₹${unit} is ${ratio}× blended ₹${blended}`);
      if (post && c.showup_pct != null && c.showup_pct < rules.minShowup) why.push(`show-up ${c.showup_pct}% < ${rules.minShowup}%`);
    } else if (ratio != null) why.push(`${unitKey.toUpperCase()} ₹${unit} is ${ratio}× blended ₹${blended}`);
    return { campaign_id: c.campaign_id, campaign_name: c.campaign_name, action, unit_cost_type: unitKey, unit_cost: unit, ratio_to_blended: ratio, reasons: why };
  });
}

// What-if: move budget between campaigns. Marginal cost assumption is explicit.
export function simulateShift(S, fromId, toId, amount, marginalPenalty = 1.25) {
  const a = S.campaigns.find(c => c.campaign_id === fromId), b = S.campaigns.find(c => c.campaign_id === toId);
  if (!a || !b) return { error: 'Unknown campaign id. Valid ids: ' + S.campaigns.map(c => c.campaign_id).join(', ') };
  const post = S.phase !== 'pre-event'; const key = post ? 'cpa' : 'cpr'; const unit = post ? 'verified visitors' : 'registrations';
  if (!a[key] || !b[key]) return { error: `Not enough data: ${key} is missing for one of the campaigns (no ${unit} yet).` };
  const lost = amount / a[key]; const gained = amount / (b[key] * marginalPenalty);
  return { from: a.campaign_name, to: b.campaign_name, amount_inr: amount, unit, from_avg_cost: a[key], to_avg_cost: b[key], assumed_marginal_cost_to: Math.round(b[key] * marginalPenalty),
    est_lost: Math.round(lost), est_gained: Math.round(gained), est_net: Math.round(gained - lost),
    assumption: `Average cost from data; the receiving campaign's marginal cost is assumed ${Math.round((marginalPenalty - 1) * 100)}% higher than its average (diminishing returns). This is an assumption, not observed.` };
}

// Simple run-rate projection to event day (pre-event only).
export function projection(E, S, showupAssumption) {
  const eventDay = dateOf(E.event.event_starts_at);
  if (S.phase !== 'pre-event') return { note: 'Event already started or finished; use actuals.', projected_visitors: S.totals.verified_unique_external_visitors };
  const asOf = S.as_of; const start = new Date(asOf + 'T00:00:00Z'); start.setUTCDate(start.getUTCDate() - 13);
  const from = start.toISOString().slice(0, 10);
  const last14 = sum(series(E, { metric: 'registrations', from, to: asOf }), x => x.value);
  const daysLeft = Math.max(0, Math.round((Date.parse(eventDay) - Date.parse(asOf)) / 864e5));
  const projRegs = S.totals.registered_external_people + (last14 / 14) * daysLeft;
  const su = showupAssumption ?? 0.6875;
  return { method: 'last-14-day registration run rate × days left, then × assumed show-up', last_14_day_registrations: last14, days_to_event: daysLeft,
    projected_registrations: Math.round(projRegs), showup_assumption: su, projected_visitors: Math.round(projRegs * su),
    goal_visitors: S.target?.unique_external_visitors_goal ?? null };
}

// Generic, safe aggregation for questions the fixed views don't cover.
export const TABLES = {
  daily: { date: 'activity_date', fields: ['campaign_id', 'owner_id', 'activity_date', 'impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr', 'platform', 'activity_id'] },
  people: { date: 'first_seen_at', fields: ['person_id', 'person_type', 'first_seen_at', 'first_touch_source', 'first_campaign_id', 'owner_id'] },
  interactions: { date: 'occurred_at', fields: ['interaction_id', 'person_id', 'campaign_id', 'owner_id', 'occurred_at', 'event_type'] },
  registrations: { date: 'registered_at', fields: ['registration_id', 'person_id', 'campaign_id', 'owner_id', 'registered_at'] },
  history: { date: 'effective_at', fields: ['history_id', 'registration_id', 'person_id', 'campaign_id', 'effective_at', 'status'] },
  checkins: { date: 'occurred_at', fields: ['event_id', 'person_id', 'registration_id', 'campaign_id', 'occurred_at', 'result', 'verification', 'source'] },
  campaigns: { date: null, fields: ['campaign_id', 'campaign_name', 'channel', 'owner_name', 'status', 'planned_budget_inr', 'planned_start_at', 'planned_end_at'] },
  tasks: { date: null, fields: ['id', 'title', 'campaign_id', 'owner', 'status', 'due_date', 'priority', 'source'] },
};
export function query(E, { table, filters = [], group_by = null, metric = { type: 'count' }, as_of = null, limit = 50, external_only = false }) {
  const def = TABLES[table]; if (!def) return { error: 'Unknown table. Use one of: ' + Object.keys(TABLES).join(', ') };
  let rows = E[table] || [];
  if (as_of && def.date) { const T = endOfDay(as_of); rows = rows.filter(r => { const v = r[def.date]; return v && (v.length === 10 ? v <= as_of : ts(v) <= T); }); }
  if (external_only && table !== 'campaigns' && table !== 'tasks') { const ext = new Set(E.people.filter(p => p.person_type === 'external').map(p => p.person_id)); rows = rows.filter(r => !r.person_id || ext.has(r.person_id)); }
  for (const f of filters) {
    if (!def.fields.includes(f.field) && !(table === 'people' && f.field === 'person_type')) return { error: `Unknown field ${f.field} for ${table}. Fields: ${def.fields.join(', ')}` };
    const v = f.value, num = Number(v), isNum = v !== '' && !isNaN(num);
    rows = rows.filter(r => { const x = r[f.field];
      switch (f.op) { case '=': case '==': return String(x) === String(v); case '!=': return String(x) !== String(v);
        case '>': return isNum ? +x > num : String(x) > String(v); case '>=': return isNum ? +x >= num : String(x) >= String(v);
        case '<': return isNum ? +x < num : String(x) < String(v); case '<=': return isNum ? +x <= num : String(x) <= String(v);
        case 'in': return String(v).split(',').map(s => s.trim()).includes(String(x)); case 'is_empty': return x == null || x === ''; case 'not_empty': return !(x == null || x === '');
        case 'contains': return String(x ?? '').toLowerCase().includes(String(v).toLowerCase()); default: return true; } });
  }
  const agg = list => {
    const t = metric.type || 'count', f = metric.field;
    if (t === 'count') return list.length;
    if (t === 'count_distinct') return new Set(list.map(r => r[f])).size;
    if (t === 'sum') return sum(list, r => r[f]);
    if (t === 'avg') return list.length ? Math.round((sum(list, r => r[f]) / list.length) * 100) / 100 : null;
    if (t === 'min') return list.reduce((m, r) => (m == null || r[f] < m ? r[f] : m), null);
    if (t === 'max') return list.reduce((m, r) => (m == null || r[f] > m ? r[f] : m), null);
    return null;
  };
  if (!group_by) return { table, rows_matched: rows.length, value: agg(rows), metric };
  const g = {};
  for (const r of rows) { let k = r[group_by]; if (group_by === def.date && k) k = dateOf(k); (g[k ?? '(empty)'] ||= []).push(r); }
  const groups = Object.entries(g).map(([k, list]) => ({ group: k, value: agg(list), rows: list.length })).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  return { table, group_by, metric, rows_matched: rows.length, groups: groups.slice(0, limit), truncated: groups.length > limit };
}

// Safe arithmetic for the chatbot.
export function calculate(expr) {
  if (!/^[\d\s+\-*/().,%]+$/.test(expr)) return { error: 'Only numbers and + - * / ( ) % are allowed.' };
  try { const v = Function('"use strict";return (' + expr.replace(/,/g, '').replace(/(\d+(?:\.\d+)?)%/g, '($1/100)') + ')')(); return { expression: expr, result: Math.round(v * 10000) / 10000 }; }
  catch { return { error: 'Could not evaluate ' + expr }; }
}

// Plan model for the 2026 Bengaluru festival (deck slide 1).
export const defaultPlan = () => ({
  city: 'Bengaluru', walkins_base: 150, walkins_stretch: 165, capacity_base: 4000, capacity_stretch: 5000,
  segments: [
    { name: 'Bengaluru students', reach: [590000, 790000], reg_yield_pct: [0.55, 0.54], showup_pct: [80, 82], cost_inr: [255000, 370000] },
    { name: 'Nearby-city students', reach: [205000, 280000], reg_yield_pct: [0.49, 0.48], showup_pct: [70, 75], cost_inr: [75000, 110000] },
    { name: 'Local concert audience', reach: [40000, 50000], reg_yield_pct: [0.63, 0.60], showup_pct: [80, 83], cost_inr: [20000, 30000] },
    { name: 'Other Indian students', reach: [65000, 80000], reg_yield_pct: [0.11, 0.18], showup_pct: [69, 69], cost_inr: [10000, 20000] },
  ],
  shared_reserve_inr: [60000, 70000],
});
export function planModel(plan) {
  const out = { base: { rows: [], reach: 0, regs: 0, att: 0, cost: 0 }, stretch: { rows: [], reach: 0, regs: 0, att: 0, cost: 0 } };
  ['base', 'stretch'].forEach((k, i) => {
    for (const s of plan.segments) {
      const regs = Math.round(s.reach[i] * s.reg_yield_pct[i] / 100); const att = Math.round(regs * s.showup_pct[i] / 100);
      out[k].rows.push({ name: s.name, reach: s.reach[i], regs, att, cost: s.cost_inr[i], yield: s.reg_yield_pct[i], showup: s.showup_pct[i] });
      out[k].reach += s.reach[i]; out[k].regs += regs; out[k].att += att; out[k].cost += s.cost_inr[i];
    }
    out[k].cost += plan.shared_reserve_inr[i];
    out[k].walkins = i ? plan.walkins_stretch : plan.walkins_base;
    out[k].total = out[k].att + out[k].walkins;
    out[k].cpa = Math.round(out[k].cost / out[k].total);
  });
  return out;
}
