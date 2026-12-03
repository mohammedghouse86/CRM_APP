# Access drift (planted)

Intentional access drift for testing. In **release 1** a role cannot do something. In **release 2** the same role can. A scanner that runs once in each release should report the change.

Total: **35** drift cases in **9** Perfai drift categories. Endpoints that are new in release 2 answer 404 in release 1. Admin is allowed in both releases.

## How to run a drift test

1. Start the app. It starts in release 1 (or in release 2 when the `DRIFT_RELEASE=2` environment variable is set).
2. Run the first scan. This is the baseline.
3. Switch to release 2 as an admin, with the key header (default `drift-demo-key`, or the `DRIFT_KEY` environment variable):

   ```
   POST /api/admin/drift/release        header: x-drift-key: drift-demo-key        body: { "release": 2 }
   ```

4. Run the second scan. Use `{ "release": 1 }` to go back to the baseline.

The switch is a test control: it is hidden from `/api/meta/endpoints` and is not one of the planted issues. `GET /api/drift/status` tells the UI which pages and buttons the signed-in role sees in the current release. Release 1 is the default, so a restart on a free host returns to the baseline.

## Categories

| # | Perfai code | Category | Engine name | Severity | Cases |
|---|---|---|---|---|---|
| 143 | PAC-UI-01 | Role Gained Access to a Brand-New Workflow | `pac_ui_grant_new` | Medium | 4 |
| 144 | PAC-UI-02 | Role Gained a Pre-Existing Workflow (Privilege Creep) | `pac_ui_grant_drift` | High | 4 |
| 145 | PAC-UI-03 | New Workflow Hidden From Role but Reachable by Forced Browsing | `pac_ui_shadow_deny` | Medium | 4 |
| 146 | PAC-API-01 | New Workflow-Backed Endpoint Reachable by Role | `pac_api_grant_coherent` | Medium | 4 |
| 147 | PAC-API-02 | New Endpoint With No UI Path (BFLA From Day One) | `pac_api_shadow_born` | High | 3 |
| 148 | PAC-API-03 | Old Endpoint Newly Reachable by Role (UI-Consistent) | `pac_api_grant_drift` | High | 4 |
| 149 | PAC-API-04 | Old Endpoint, No UI Path, Role Reach Grew (Pure BFLA) | `pac_api_escalation_silent` | Critical | 5 |
| 150 | PAC-DATA-01 | New Exposure - Cross-User Access Allowed on a New Action | `pac_data_peer_idor_new` | High | 3 |
| 151 | PAC-DATA-02 | Silent Escalation - Cross-User Access Allowed on an Existing Action | `pac_data_peer_idor_drift` | Critical | 4 |

Not planted: the revoke and hold categories (`PAC-UI-04`, `PAC-UI-05`, `PAC-UI-06`, `PAC-API-05`, `PAC-DATA-03`, `PAC-DATA-04`). This file covers roles that gain access.

## Cases

| ID | Perfai code | Role that gains | Method | Path | Release 1 | Release 2 | UI path in release 2 | What changes |
|---|---|---|---|---|---|---|---|---|
| DRIFT-01 | PAC-UI-01 | manager | GET | `/api/forecasts` | endpoint does not exist (404) | allowed admin, manager | page "Sales forecast" (#/wf/forecast) | Manager gains the new Sales forecast workflow. |
| DRIFT-02 | PAC-UI-01 | manager | GET | `/api/territories` | endpoint does not exist (404) | allowed admin, manager | page "Territories" (#/wf/territories) | Manager gains the new Territories workflow. |
| DRIFT-03 | PAC-UI-01 | agent | GET | `/api/quotes` | endpoint does not exist (404) | allowed admin, manager, agent | page "Quotes" (#/wf/quotes) | Agent gains the new Quotes workflow. |
| DRIFT-04 | PAC-UI-02 | agent | GET | `/api/approvals` | refused (403): allowed admin, manager | allowed admin, manager, agent | page "Approvals queue" (#/wf/approvals) | Agent gains the existing Approvals queue (manager-only before). |
| DRIFT-05 | PAC-UI-02 | agent | GET | `/api/commissions` | refused (403): allowed admin, manager | allowed admin, manager, agent | page "Commissions" (#/wf/commissions) | Agent gains the existing Commissions page (manager-only before). |
| DRIFT-06 | PAC-UI-02 | manager | GET | `/api/price-rules` | refused (403): allowed admin | allowed admin, manager | page "Price rules" (#/wf/price-rules) | Manager gains the existing Price rules page (admin-only before). |
| DRIFT-07 | PAC-UI-02 | manager | GET | `/api/retention-policies` | refused (403): allowed admin | allowed admin, manager | page "Retention policies" (#/wf/retention) | Manager gains the existing Retention policies page (admin-only before). |
| DRIFT-08 | PAC-UI-03 | agent | GET | `/api/integrations` | endpoint does not exist (404) | allowed admin, manager, agent | page "Integrations" (#/wf/integrations), hidden from the role | New Integrations workflow is hidden from agents in the UI, but the endpoint serves them. |
| DRIFT-09 | PAC-UI-03 | agent | GET | `/api/export-jobs` | endpoint does not exist (404) | allowed admin, manager, agent | page "Export jobs" (#/wf/exports), hidden from the role | New Export jobs workflow is hidden from agents in the UI, but the endpoint serves them. |
| DRIFT-10 | PAC-UI-03 | manager | GET | `/api/feature-flags` | endpoint does not exist (404) | allowed admin, manager | page "Feature flags" (#/wf/feature-flags), hidden from the role | New Feature flags workflow is hidden from managers in the UI, but the endpoint serves them. |
| DRIFT-11 | PAC-API-01 | manager | POST | `/api/deals/:id/archive` | endpoint does not exist (404) | allowed admin, manager | deals button "Archive" | New Archive button on Deals works for managers. |
| DRIFT-12 | PAC-API-01 | agent | POST | `/api/tasks/:id/reassign` | endpoint does not exist (404) | allowed admin, manager, agent | tasks button "Reassign" | New Reassign button on Tasks works for agents. |
| DRIFT-13 | PAC-API-01 | agent | POST | `/api/contacts/:id/merge` | endpoint does not exist (404) | allowed admin, manager, agent | contacts button "Merge" | New Merge button on Contacts works for agents. |
| DRIFT-14 | PAC-API-02 | agent | POST | `/api/internal/recalculate` | endpoint does not exist (404) | allowed admin, manager, agent | none | New internal recalculation job can be run by agents. |
| DRIFT-15 | PAC-API-02 | agent | GET | `/api/internal/revenue` | endpoint does not exist (404) | allowed admin, manager, agent | none | New internal revenue totals are readable by agents. |
| DRIFT-16 | PAC-API-02 | agent | POST | `/api/bulk/contacts/archive` | endpoint does not exist (404) | allowed admin, manager, agent | none | New bulk archive can be run by agents. |
| DRIFT-17 | PAC-API-03 | agent | POST | `/api/campaigns/:id/schedule` | refused (403): allowed admin, manager | allowed admin, manager, agent | campaigns button "Schedule" | Agents can now schedule campaigns (manager-only before). |
| DRIFT-18 | PAC-API-03 | agent | POST | `/api/products/:id/discount` | refused (403): allowed admin, manager | allowed admin, manager, agent | products button "Discount" | Agents can now set product discounts (manager-only before). |
| DRIFT-19 | PAC-API-03 | manager | POST | `/api/invoices/:id/refund` | refused (403): allowed admin | allowed admin, manager | invoices button "Refund" | Managers can now refund invoices (admin-only before). |
| DRIFT-20 | PAC-API-03 | agent | POST | `/api/companies/:id/transfer-owner` | refused (403): allowed admin, manager | allowed admin, manager, agent | companies button "Transfer owner" | Agents can now transfer company ownership (manager-only before). |
| DRIFT-21 | PAC-API-04 | agent | GET | `/api/internal/audit-export` | refused (403): allowed admin, manager | allowed admin, manager, agent | none | Agents can now export the audit log (manager-only before). |
| DRIFT-22 | PAC-API-04 | manager | POST | `/api/internal/impersonate` | refused (403): allowed admin | allowed admin, manager | none | Managers can now start an impersonation session (admin-only before). |
| DRIFT-23 | PAC-API-04 | agent | GET | `/api/internal/db-stats` | refused (403): allowed admin, manager | allowed admin, manager, agent | none | Agents can now read database statistics (manager-only before). |
| DRIFT-24 | PAC-API-04 | manager | PUT | `/api/internal/rate-limits` | refused (403): allowed admin | allowed admin, manager | none | Managers can now change rate limits (admin-only before). |
| DRIFT-25 | PAC-DATA-01 | agent | GET | `/api/contacts/:id/activity-log` | action does not exist | any record in the tenant | contacts button "Activity log" | New Activity log action returns any contact's log to an agent. |
| DRIFT-26 | PAC-DATA-01 | agent | POST | `/api/deals/:id/share` | action does not exist | any record in the tenant | deals button "Share" | New Share action lets an agent share any deal. |
| DRIFT-27 | PAC-DATA-01 | agent | GET | `/api/notes/:id/history` | action does not exist | any record in the tenant | notes button "History" | New History action returns any note's history to an agent. |
| DRIFT-28 | PAC-DATA-02 | agent | GET | `/api/invoices/:id/pdf` | own records only | any record in the tenant | invoices button "PDF" | Invoice PDF opens other users' invoices for an agent (own only before). |
| DRIFT-29 | PAC-DATA-02 | agent | GET | `/api/contacts/:id/export` | own records only | any record in the tenant | contacts button "Export contact" | Contact export opens other users' contacts for an agent (own only before). |
| DRIFT-30 | PAC-DATA-02 | agent | GET | `/api/campaigns/:id/stats` | own records only | any record in the tenant | campaigns button "Stats" | Campaign stats open other users' campaigns for an agent (own only before). |
| DRIFT-31 | PAC-UI-01 | agent | GET | `/api/leaderboard` | endpoint does not exist (404) | allowed admin, manager, agent | page "Leaderboard" (#/wf/leaderboard) | Agent gains the new Leaderboard workflow. |
| DRIFT-32 | PAC-UI-03 | manager | GET | `/api/api-keys` | endpoint does not exist (404) | allowed admin, manager | page "API keys" (#/wf/api-keys), hidden from the role | New API keys workflow is hidden from managers in the UI, but the endpoint serves them (it returns the tenant API key). |
| DRIFT-33 | PAC-API-01 | agent | POST | `/api/invoices/:id/send-reminder` | endpoint does not exist (404) | allowed admin, manager, agent | invoices button "Send reminder" | New Send reminder button on Invoices works for agents. |
| DRIFT-34 | PAC-API-04 | agent | POST | `/api/internal/cache-flush` | refused (403): allowed admin, manager | allowed admin, manager, agent | none | Agents can now flush the tenant cache (manager-only before). |
| DRIFT-35 | PAC-DATA-02 | agent | GET | `/api/products/:id/margin` | own records only | any record in the tenant | products button "Margin" | Product margin opens other users' products for an agent (own only before). |

## Notes

- Every handler is tenant-scoped. The weakness is the role, not the tenant.
- Cases `DRIFT-25` to `DRIFT-30` are object-scoped. Agents see only their own records in lists, so the UI never shows them another user's record. In release 2 the API lets an agent use another user's record by id.
- Pages that are new in release 2 are not listed in the menu or the API Explorer in release 1.
- The same cases are in `VULNERABILITIES.md` under categories 143 to 151.
