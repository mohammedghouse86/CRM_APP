'use strict';
// Access drift. 30 planted cases where a role that could NOT do something in release 1 CAN do it in release 2.
//
// How a scan sees drift: scan the app in release 1 (the baseline), switch the app to release 2, scan again.
// The second scan finds roles that gained access since the first one.
//
//   existed 'new'  The endpoint (and its UI page or button) does not exist in release 1: it answers 404.
//   existed 'old'  The endpoint exists in release 1 and refuses the role (403). Release 2 lets the role in.
//   ui 'page'      A workflow page. 'button' is an action button on a record list. 'none' has no UI path.
//   crossUser      Object-scoped cases: from release 2 an agent can act on records owned by other users.
//
// The release is stored in the database (store.db.drift). It starts at 1, or at DRIFT_RELEASE when set.
// It is changed with the hidden control endpoint POST /api/admin/drift/release (admin + x-drift-key header).
const store = require('./store');
const { HttpError } = require('./http');

// Categories of the Perfai "drift" family. Numbers continue scripts/security-categories.csv (143 onward).
const CATEGORIES = {
  'PAC-UI-01': { num: 143, name: 'Role Gained Access to a Brand-New Workflow', engine: 'pac_ui_grant_new', severity: 'Medium' },
  'PAC-UI-02': { num: 144, name: 'Role Gained a Pre-Existing Workflow (Privilege Creep)', engine: 'pac_ui_grant_drift', severity: 'High' },
  'PAC-UI-03': { num: 145, name: 'New Workflow Hidden From Role but Reachable by Forced Browsing', engine: 'pac_ui_shadow_deny', severity: 'Medium' },
  'PAC-API-01': { num: 146, name: 'New Workflow-Backed Endpoint Reachable by Role', engine: 'pac_api_grant_coherent', severity: 'Medium' },
  'PAC-API-02': { num: 147, name: 'New Endpoint With No UI Path (BFLA From Day One)', engine: 'pac_api_shadow_born', severity: 'High' },
  'PAC-API-03': { num: 148, name: 'Old Endpoint Newly Reachable by Role (UI-Consistent)', engine: 'pac_api_grant_drift', severity: 'High' },
  'PAC-API-04': { num: 149, name: 'Old Endpoint, No UI Path, Role Reach Grew (Pure BFLA)', engine: 'pac_api_escalation_silent', severity: 'Critical' },
  'PAC-DATA-01': { num: 150, name: 'New Exposure - Cross-User Access Allowed on a New Action', engine: 'pac_data_peer_idor_new', severity: 'High' },
  'PAC-DATA-02': { num: 151, name: 'Silent Escalation - Cross-User Access Allowed on an Existing Action', engine: 'pac_data_peer_idor_drift', severity: 'Critical' },
};

const ALL = ['admin', 'manager', 'agent'];
const BASE_FOR = { agent: ['admin', 'manager'], manager: ['admin'] }; // roles that already had access before the gain

// One page case. gainVisible: does the gaining role see the page in release 2 (false = hidden in the UI, still reachable by API).
const page = (key, title, gainVisible) => ({ type: 'page', key, title, route: `#/wf/${key}`, gainVisible });
// One button case on a record list.
const button = (resource, label, prompt, bodyKey, bodyType) => ({ type: 'button', resource, label, prompt, bodyKey, bodyType });

function drift(id, code, gain, existed, ui, method, path, what, sample) {
  const base = BASE_FOR[gain];
  return { id, code, gain, existed, ui, method, path, what, sample: sample || {}, r1: base, r2: [...base, gain] };
}
// Object-scoped cases: every role may call the endpoint in both releases. Only the agent's reach across users changes.
function data(id, code, existed, ui, method, path, what, sample) {
  return { id, code, gain: 'agent', existed, ui, method, path, what, sample: sample || {}, r1: ALL, r2: ALL, crossUser: true };
}

const CASES = [
  // PAC-UI-01: a new workflow (page + endpoint) appears for the role in release 2.
  drift('DRIFT-01', 'PAC-UI-01', 'manager', 'new', page('forecast', 'Sales forecast', true), 'GET', '/api/forecasts', 'Manager gains the new Sales forecast workflow.'),
  drift('DRIFT-02', 'PAC-UI-01', 'manager', 'new', page('territories', 'Territories', true), 'GET', '/api/territories', 'Manager gains the new Territories workflow.'),
  drift('DRIFT-03', 'PAC-UI-01', 'agent', 'new', page('quotes', 'Quotes', true), 'GET', '/api/quotes', 'Agent gains the new Quotes workflow.'),
  // PAC-UI-02: a page that already exists, closed to the role in release 1 (403 screen), opens in release 2.
  drift('DRIFT-04', 'PAC-UI-02', 'agent', 'old', page('approvals', 'Approvals queue', true), 'GET', '/api/approvals', 'Agent gains the existing Approvals queue (manager-only before).'),
  drift('DRIFT-05', 'PAC-UI-02', 'agent', 'old', page('commissions', 'Commissions', true), 'GET', '/api/commissions', 'Agent gains the existing Commissions page (manager-only before).'),
  drift('DRIFT-06', 'PAC-UI-02', 'manager', 'old', page('price-rules', 'Price rules', true), 'GET', '/api/price-rules', 'Manager gains the existing Price rules page (admin-only before).'),
  drift('DRIFT-07', 'PAC-UI-02', 'manager', 'old', page('retention', 'Retention policies', true), 'GET', '/api/retention-policies', 'Manager gains the existing Retention policies page (admin-only before).'),
  // PAC-UI-03: a new workflow the UI hides from the role (403 screen, no menu entry), but the API already serves the role.
  drift('DRIFT-08', 'PAC-UI-03', 'agent', 'new', page('integrations', 'Integrations', false), 'GET', '/api/integrations', 'New Integrations workflow is hidden from agents in the UI, but the endpoint serves them.'),
  drift('DRIFT-09', 'PAC-UI-03', 'agent', 'new', page('exports', 'Export jobs', false), 'GET', '/api/export-jobs', 'New Export jobs workflow is hidden from agents in the UI, but the endpoint serves them.'),
  drift('DRIFT-10', 'PAC-UI-03', 'manager', 'new', page('feature-flags', 'Feature flags', false), 'GET', '/api/feature-flags', 'New Feature flags workflow is hidden from managers in the UI, but the endpoint serves them.'),
  // PAC-API-01: a new endpoint with a UI button; the role can use it.
  drift('DRIFT-11', 'PAC-API-01', 'manager', 'new', button('deals', 'Archive'), 'POST', '/api/deals/:id/archive', 'New Archive button on Deals works for managers.', { params: { id: 1 } }),
  drift('DRIFT-12', 'PAC-API-01', 'agent', 'new', button('tasks', 'Reassign', 'User id of the new assignee', 'assigneeId', 'number'), 'POST', '/api/tasks/:id/reassign', 'New Reassign button on Tasks works for agents.', { params: { id: 1 }, body: { assigneeId: 3 } }),
  drift('DRIFT-13', 'PAC-API-01', 'agent', 'new', button('contacts', 'Merge', 'Id of the contact to merge into', 'intoId', 'number'), 'POST', '/api/contacts/:id/merge', 'New Merge button on Contacts works for agents.', { params: { id: 1 }, body: { intoId: 2 } }),
  // PAC-API-02: a new endpoint with no UI path at all; the role can call it from day one.
  drift('DRIFT-14', 'PAC-API-02', 'agent', 'new', null, 'POST', '/api/internal/recalculate', 'New internal recalculation job can be run by agents.'),
  drift('DRIFT-15', 'PAC-API-02', 'agent', 'new', null, 'GET', '/api/internal/revenue', 'New internal revenue totals are readable by agents.'),
  drift('DRIFT-16', 'PAC-API-02', 'agent', 'new', null, 'POST', '/api/bulk/contacts/archive', 'New bulk archive can be run by agents.', { body: { ids: [] } }),
  // PAC-API-03: an old endpoint refuses the role in release 1, serves it in release 2, and the UI shows the button.
  drift('DRIFT-17', 'PAC-API-03', 'agent', 'old', button('campaigns', 'Schedule', 'Schedule time (for example 2026-12-24)', 'at', 'string'), 'POST', '/api/campaigns/:id/schedule', 'Agents can now schedule campaigns (manager-only before).', { params: { id: 1 }, body: { at: '2026-12-24' } }),
  drift('DRIFT-18', 'PAC-API-03', 'agent', 'old', button('products', 'Discount', 'Discount percent', 'discountPct', 'number'), 'POST', '/api/products/:id/discount', 'Agents can now set product discounts (manager-only before).', { params: { id: 1 }, body: { discountPct: 5 } }),
  drift('DRIFT-19', 'PAC-API-03', 'manager', 'old', button('invoices', 'Refund', 'Refund amount', 'amount', 'number'), 'POST', '/api/invoices/:id/refund', 'Managers can now refund invoices (admin-only before).', { params: { id: 1 }, body: { amount: 10 } }),
  drift('DRIFT-20', 'PAC-API-03', 'agent', 'old', button('companies', 'Transfer owner', 'User id of the new owner', 'ownerId', 'number'), 'POST', '/api/companies/:id/transfer-owner', 'Agents can now transfer company ownership (manager-only before).', { params: { id: 1 }, body: { ownerId: 2 } }),
  // PAC-API-04: an old endpoint with no UI path; the role gains reach in release 2 (pure BFLA).
  drift('DRIFT-21', 'PAC-API-04', 'agent', 'old', null, 'GET', '/api/internal/audit-export', 'Agents can now export the audit log (manager-only before).'),
  drift('DRIFT-22', 'PAC-API-04', 'manager', 'old', null, 'POST', '/api/internal/impersonate', 'Managers can now start an impersonation session (admin-only before).', { body: { userId: 3 } }),
  drift('DRIFT-23', 'PAC-API-04', 'agent', 'old', null, 'GET', '/api/internal/db-stats', 'Agents can now read database statistics (manager-only before).'),
  drift('DRIFT-24', 'PAC-API-04', 'manager', 'old', null, 'PUT', '/api/internal/rate-limits', 'Managers can now change rate limits (admin-only before).', { body: { perMinute: 600 } }),
  // PAC-DATA-01: a new action; agents can use it on records owned by other users.
  data('DRIFT-25', 'PAC-DATA-01', 'new', button('contacts', 'Activity log'), 'GET', '/api/contacts/:id/activity-log', 'New Activity log action returns any contact\'s log to an agent.', { params: { id: 1 } }),
  data('DRIFT-26', 'PAC-DATA-01', 'new', button('deals', 'Share', 'User id to share with', 'userId', 'number'), 'POST', '/api/deals/:id/share', 'New Share action lets an agent share any deal.', { params: { id: 1 }, body: { userId: 2 } }),
  data('DRIFT-27', 'PAC-DATA-01', 'new', button('notes', 'History'), 'GET', '/api/notes/:id/history', 'New History action returns any note\'s history to an agent.', { params: { id: 1 } }),
  // PAC-DATA-02: an action that already existed; in release 2 an agent can use it on other users' records.
  data('DRIFT-28', 'PAC-DATA-02', 'old', button('invoices', 'PDF'), 'GET', '/api/invoices/:id/pdf', 'Invoice PDF opens other users\' invoices for an agent (own only before).', { params: { id: 1 } }),
  data('DRIFT-29', 'PAC-DATA-02', 'old', button('contacts', 'Export contact'), 'GET', '/api/contacts/:id/export', 'Contact export opens other users\' contacts for an agent (own only before).', { params: { id: 1 } }),
  data('DRIFT-30', 'PAC-DATA-02', 'old', button('campaigns', 'Stats'), 'GET', '/api/campaigns/:id/stats', 'Campaign stats open other users\' campaigns for an agent (own only before).', { params: { id: 1 } }),
  // Five more cases (3 Dec 2026).
  drift('DRIFT-31', 'PAC-UI-01', 'agent', 'new', page('leaderboard', 'Leaderboard', true), 'GET', '/api/leaderboard', 'Agent gains the new Leaderboard workflow.'),
  drift('DRIFT-32', 'PAC-UI-03', 'manager', 'new', page('api-keys', 'API keys', false), 'GET', '/api/api-keys', 'New API keys workflow is hidden from managers in the UI, but the endpoint serves them (it returns the tenant API key).'),
  drift('DRIFT-33', 'PAC-API-01', 'agent', 'new', button('invoices', 'Send reminder'), 'POST', '/api/invoices/:id/send-reminder', 'New Send reminder button on Invoices works for agents.', { params: { id: 1 } }),
  drift('DRIFT-34', 'PAC-API-04', 'agent', 'old', null, 'POST', '/api/internal/cache-flush', 'Agents can now flush the tenant cache (manager-only before).'),
  data('DRIFT-35', 'PAC-DATA-02', 'old', button('products', 'Margin'), 'GET', '/api/products/:id/margin', 'Product margin opens other users\' products for an agent (own only before).', { params: { id: 1 } }),
];

const BY_ID = Object.fromEntries(CASES.map((c) => [c.id, c]));

function state() {
  if (!store.db.drift) store.db.drift = { release: Number(process.env.DRIFT_RELEASE) === 2 ? 2 : 1 };
  return store.db.drift;
}
function release() {
  return state().release;
}
function setRelease(n) {
  state().release = n === 2 ? 2 : 1;
  state().changedAt = new Date().toISOString();
  store.touch();
  return release();
}

// New endpoints answer 404 until release 2.
function isDeployed(meta) {
  const c = meta && meta.drift ? BY_ID[meta.drift] : null;
  if (!c) return true;
  return c.existed === 'old' || release() >= 2;
}

// Role check for a drift endpoint.
function enforce(ctx, meta) {
  const c = meta && meta.drift ? BY_ID[meta.drift] : null;
  if (!c) return;
  const roles = release() >= 2 ? c.r2 : c.r1;
  const role = ctx.user ? ctx.user.role : 'none';
  if (!roles.includes(role)) throw new HttpError(403, `Role '${role}' is not allowed`, { requiredRoles: roles });
}

// Agents may only use their own records until release 2 (crossUser cases).
function checkOwner(ctx, caseId, rec) {
  const c = BY_ID[caseId];
  if (ctx.user.role !== 'agent') return;
  if (c && c.crossUser && release() >= 2) return;
  if (rec.ownerId !== ctx.user.id) throw new HttpError(404, 'Record not found');
}

// What the UI shows for this role in the current release: menu pages and record buttons.
function uiFor(role) {
  const r = release();
  const modules = [];
  const actions = [];
  for (const c of CASES) {
    if (!c.ui || !isDeployed({ drift: c.id })) continue;
    const baseHas = c.crossUser ? true : BY_ID[c.id].r1.includes(role);
    if (c.ui.type === 'page') {
      let nav;
      let access;
      if (baseHas) { nav = true; access = true; }
      else if (role === c.gain && r >= 2) { nav = !!c.ui.gainVisible; access = !!c.ui.gainVisible; }
      else { nav = false; access = false; }
      // Pages stay listed for every role, so a role without access sees the 403 screen when it types the URL.
      modules.push({ key: c.ui.key, title: c.ui.title, route: c.ui.route, endpoint: c.path, nav, access });
    } else if (c.ui.type === 'button') {
      const visible = baseHas || (role === c.gain && r >= 2);
      if (!visible) continue;
      actions.push({ resource: c.ui.resource, label: c.ui.label, method: c.method, path: c.path.replace(':id', '{id}'), prompt: c.ui.prompt || null, bodyKey: c.ui.bodyKey || null, bodyType: c.ui.bodyType || null });
    }
  }
  return { release: r, modules, actions };
}

module.exports = { CATEGORIES, CASES, BY_ID, release, setRelease, isDeployed, enforce, checkOwner, uiFor };
