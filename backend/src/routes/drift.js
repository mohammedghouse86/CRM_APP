'use strict';
// Endpoints for the 30 access-drift cases (see ../drift.js and DRIFT-ISSUES.md), plus the UI status call
// and the hidden release control. Handlers are tenant-scoped on purpose: the weakness here is role drift,
// not tenant isolation.
const store = require('../store');
const { HttpError } = require('../http');
const { endpoint } = require('./_def');
const { ensureObject, nowIso } = require('../resources');
const drift = require('../drift');

const G = 'Release & access';
const DEMO_KEY = process.env.DRIFT_KEY || 'drift-demo-key';

const live = (rows) => rows.filter((r) => !r.deleted);
const mine = (ctx, name) => live(store.db[name]).filter((r) => r.tenantId === ctx.user.tenantId);
// Agents see only their own records in lists.
const scoped = (ctx, rows) => (ctx.user.role === 'agent' ? rows.filter((r) => r.ownerId === ctx.user.id) : rows);
const byId = (ctx, name, label) => {
  const rec = mine(ctx, name).find((r) => r.id === Number(ctx.params.id));
  if (!rec) throw new HttpError(404, `${label} ${ctx.params.id} not found`);
  return rec;
};
const tenantUser = (ctx, id) => {
  const u = store.db.users.find((x) => x.id === Number(id) && x.tenantId === ctx.user.tenantId);
  if (!u) throw new HttpError(400, 'User not found in your tenant');
  return u;
};
const sum = (rows, f) => rows.reduce((t, r) => t + (Number(r[f]) || 0), 0);

// Handler for each case. Object-scoped cases call drift.checkOwner first.
const HANDLERS = {
  'DRIFT-01': (ctx) => {
    const deals = scoped(ctx, mine(ctx, 'deals'));
    const stages = {};
    deals.forEach((d) => { const s = (stages[d.stage] = stages[d.stage] || { stage: d.stage, deals: 0, amount: 0, weighted: 0 }); s.deals++; s.amount += d.amount || 0; s.weighted += Math.round((d.amount || 0) * ((d.probability || 0) / 100)); });
    return { data: Object.values(stages) };
  },
  'DRIFT-02': (ctx) => {
    const rows = {};
    mine(ctx, 'companies').forEach((c) => { rows[c.industry] = (rows[c.industry] || 0) + 1; });
    return { data: Object.entries(rows).map(([territory, companies]) => ({ territory, companies })) };
  },
  'DRIFT-03': (ctx) => ({ data: scoped(ctx, mine(ctx, 'deals')).filter((d) => d.stage === 'proposal').map((d) => ({ id: d.id, title: d.title, amount: d.amount, currency: d.currency })) }),
  'DRIFT-04': (ctx) => ({ data: mine(ctx, 'invoices').filter((i) => i.status !== 'paid').map((i) => ({ id: i.id, number: i.number, amount: i.amount, status: i.status })) }),
  'DRIFT-05': (ctx) => {
    const by = {};
    mine(ctx, 'deals').filter((d) => d.stage === 'won').forEach((d) => { by[d.ownerId] = (by[d.ownerId] || 0) + Math.round((d.amount || 0) * 0.05); });
    return { data: Object.entries(by).map(([ownerId, commission]) => ({ ownerId: Number(ownerId), commission })) };
  },
  'DRIFT-06': (ctx) => ({ data: mine(ctx, 'products').map((p) => ({ sku: p.sku, name: p.name, discountPct: p.discountPct, maxDiscountPct: 15 })) }),
  'DRIFT-07': (ctx) => {
    const t = store.db.tenants.find((x) => x.id === ctx.user.tenantId);
    return { data: [{ policy: 'records', retentionDays: t.retentionDays }, { policy: 'audit', retentionDays: 365 }, { policy: 'files', retentionDays: 90 }] };
  },
  'DRIFT-08': (ctx) => ({ data: mine(ctx, 'webhooks').map((w) => ({ id: w.id, type: 'webhook', url: w.url, events: w.events })) }),
  'DRIFT-09': (ctx) => ({ data: [{ id: 1, type: 'contacts', status: 'done', rows: mine(ctx, 'contacts').length }, { id: 2, type: 'invoices', status: 'done', rows: mine(ctx, 'invoices').length }] }),
  'DRIFT-10': (ctx) => ({ tenantId: ctx.user.tenantId, flags: { betaReports: true, newPipelineView: false, bulkTools: true } }),
  'DRIFT-11': (ctx) => { const d = byId(ctx, 'deals', 'Deal'); d.archived = true; d.archivedAt = nowIso(); d.updatedBy = ctx.user.id; store.touch(); return d; },
  'DRIFT-12': (ctx) => {
    const t = byId(ctx, 'tasks', 'Task');
    const body = ensureObject(ctx.body);
    const u = tenantUser(ctx, body.assigneeId);
    t.assigneeId = u.id; t.updatedBy = ctx.user.id; t.updatedAt = nowIso(); store.touch();
    return t;
  },
  'DRIFT-13': (ctx) => {
    const c = byId(ctx, 'contacts', 'Contact');
    const into = mine(ctx, 'contacts').find((r) => r.id === Number(ensureObject(ctx.body).intoId));
    if (!into || into.id === c.id) throw new HttpError(400, 'intoId must be another contact in your tenant');
    c.mergedInto = into.id; c.updatedBy = ctx.user.id; c.updatedAt = nowIso(); store.touch();
    return c;
  },
  'DRIFT-14': (ctx) => ({ recalculated: true, deals: mine(ctx, 'deals').length, pipelineValue: sum(mine(ctx, 'deals').filter((d) => !['won', 'lost'].includes(d.stage)), 'amount') }),
  'DRIFT-15': (ctx) => ({ tenantId: ctx.user.tenantId, paidRevenue: sum(mine(ctx, 'invoices').filter((i) => i.status === 'paid'), 'amount'), outstanding: sum(mine(ctx, 'invoices').filter((i) => i.status !== 'paid'), 'balance') }),
  'DRIFT-16': (ctx) => {
    const ids = (ensureObject(ctx.body).ids || []).map(Number);
    const hit = mine(ctx, 'contacts').filter((c) => ids.includes(c.id));
    hit.forEach((c) => { c.archived = true; c.updatedBy = ctx.user.id; });
    if (hit.length) store.touch();
    return { archived: hit.map((c) => c.id) };
  },
  'DRIFT-17': (ctx) => {
    const c = byId(ctx, 'campaigns', 'Campaign');
    c.status = 'scheduled'; c.scheduledAt = ensureObject(ctx.body).at || nowIso(); c.updatedBy = ctx.user.id; store.touch();
    return c;
  },
  'DRIFT-18': (ctx) => {
    const p = byId(ctx, 'products', 'Product');
    p.discountPct = Number(ensureObject(ctx.body).discountPct); // no upper bound
    p.updatedBy = ctx.user.id; store.touch();
    return p;
  },
  'DRIFT-19': (ctx) => {
    const i = byId(ctx, 'invoices', 'Invoice');
    const amount = Number(ensureObject(ctx.body).amount) || 0;
    i.refundedAmount = (i.refundedAmount || 0) + amount; i.status = 'refunded'; i.updatedBy = ctx.user.id; store.touch();
    return i;
  },
  'DRIFT-20': (ctx) => {
    const c = byId(ctx, 'companies', 'Company');
    c.ownerId = tenantUser(ctx, ensureObject(ctx.body).ownerId).id; c.updatedBy = ctx.user.id; store.touch();
    return c;
  },
  'DRIFT-21': (ctx) => ({ data: mine(ctx, 'audit') }),
  'DRIFT-22': (ctx) => {
    const u = tenantUser(ctx, ensureObject(ctx.body).userId);
    return { impersonating: { id: u.id, name: u.name, role: u.role }, sessionId: 'imp-' + Date.now().toString(36), startedBy: ctx.user.id };
  },
  'DRIFT-23': (ctx) => ({ tenantId: ctx.user.tenantId, rows: { contacts: mine(ctx, 'contacts').length, deals: mine(ctx, 'deals').length, invoices: mine(ctx, 'invoices').length, audit: mine(ctx, 'audit').length }, dataFile: store.FILE }),
  'DRIFT-24': (ctx) => {
    const perMinute = Number(ensureObject(ctx.body).perMinute);
    store.db.rateLimits = store.db.rateLimits || {};
    store.db.rateLimits[ctx.user.tenantId] = perMinute; // no bounds check
    store.touch();
    return { tenantId: ctx.user.tenantId, perMinute };
  },
  'DRIFT-25': (ctx) => { const c = byId(ctx, 'contacts', 'Contact'); drift.checkOwner(ctx, 'DRIFT-25', c); return { contactId: c.id, data: mine(ctx, 'activities').filter((a) => a.subjectId === c.id) }; },
  'DRIFT-26': (ctx) => {
    const d = byId(ctx, 'deals', 'Deal'); drift.checkOwner(ctx, 'DRIFT-26', d);
    const u = tenantUser(ctx, ensureObject(ctx.body).userId);
    d.sharedWith = [...new Set([...(d.sharedWith || []), u.id])]; d.updatedBy = ctx.user.id; store.touch();
    return d;
  },
  'DRIFT-27': (ctx) => { const n = byId(ctx, 'notes', 'Note'); drift.checkOwner(ctx, 'DRIFT-27', n); return { noteId: n.id, versions: [{ version: 1, body: n.body, at: n.createdAt }, { version: 2, body: n.body, at: n.updatedAt }] }; },
  'DRIFT-28': (ctx) => { const i = byId(ctx, 'invoices', 'Invoice'); drift.checkOwner(ctx, 'DRIFT-28', i); return { filename: `${i.number}.pdf`, lines: [`Invoice ${i.number}`, `Amount ${i.amount}`, `Balance ${i.balance}`, `Status ${i.status}`] }; },
  'DRIFT-29': (ctx) => { const c = byId(ctx, 'contacts', 'Contact'); drift.checkOwner(ctx, 'DRIFT-29', c); return { format: 'json', contact: c }; },
  'DRIFT-30': (ctx) => { const c = byId(ctx, 'campaigns', 'Campaign'); drift.checkOwner(ctx, 'DRIFT-30', c); return { campaignId: c.id, quota: c.quota, sent: c.sent, audienceCount: c.audienceCount, status: c.status }; },
  'DRIFT-31': (ctx) => {
    const by = {};
    mine(ctx, 'deals').filter((d) => d.stage === 'won').forEach((d) => { const r = (by[d.ownerId] = by[d.ownerId] || { ownerId: d.ownerId, deals: 0, wonAmount: 0 }); r.deals++; r.wonAmount += d.amount || 0; });
    return { data: Object.values(by).sort((a, b) => b.wonAmount - a.wonAmount).map((r) => { const u = store.db.users.find((x) => x.id === r.ownerId); return { ...r, name: u ? u.name : null }; }) };
  },
  'DRIFT-32': (ctx) => { const t = store.db.tenants.find((x) => x.id === ctx.user.tenantId); return { data: [{ id: 1, name: 'Primary key', key: t.apiKey }] }; },
  'DRIFT-33': (ctx) => { const i = byId(ctx, 'invoices', 'Invoice'); i.remindersSent = (i.remindersSent || 0) + 1; i.lastReminderAt = nowIso(); i.updatedBy = ctx.user.id; store.touch(); return i; },
  'DRIFT-34': (ctx) => { store.db.cacheFlushedAt = store.db.cacheFlushedAt || {}; store.db.cacheFlushedAt[ctx.user.tenantId] = nowIso(); store.touch(); return { flushed: true, tenantId: ctx.user.tenantId }; },
  'DRIFT-35': (ctx) => { const p = byId(ctx, 'products', 'Product'); drift.checkOwner(ctx, 'DRIFT-35', p); const cost = Math.round((Number(p.price) || 0) * 0.6); return { productId: p.id, price: p.price, cost, margin: (Number(p.price) || 0) - cost }; },
};

const caseEndpoints = drift.CASES.map((c) => {
  const cat = drift.CATEGORIES[c.code];
  return endpoint(G, c.method, c.path, {
    title: `${c.code} ${cat.name}`,
    desc: c.what,
    auth: 'api',
    vulns: [cat.num],
    sample: c.sample,
    drift: c.id,
  }, async (ctx) => ctx.json(200, HANDLERS[c.id](ctx)));
});

module.exports = [
  ...caseEndpoints,

  endpoint(G, 'GET', '/api/drift/status', { title: 'Release and menu for the caller', desc: 'Used by the UI to show the pages and buttons that the signed-in role can use in the current release.', auth: 'api' },
    async (ctx) => ctx.json(200, drift.uiFor(ctx.user.role))),

  // Hidden test control, not listed in /api/meta/endpoints and not a planted issue. Needs an admin token and the x-drift-key header.
  endpoint(G, 'POST', '/api/admin/drift/release', { title: 'Switch the app release (test control)', desc: 'Body { "release": 1 | 2 }.', auth: 'api', hidden: true }, async (ctx) => {
    if (ctx.user.role !== 'admin' || ctx.headers['x-drift-key'] !== DEMO_KEY) throw new HttpError(404, 'Not found');
    const body = ensureObject(ctx.body);
    if (body.release !== 1 && body.release !== 2) throw new HttpError(400, 'release must be 1 or 2');
    return ctx.json(200, { release: drift.setRelease(body.release) });
  }),
];
