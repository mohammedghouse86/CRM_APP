#!/usr/bin/env node
// Writes DRIFT-ISSUES.md from backend/src/drift.js.
// Run from the app folder: node scripts/gen-drift-doc.js
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { CASES, CATEGORIES } = require(path.join(ROOT, 'backend', 'src', 'drift'));

const uiText = (c) => {
  if (!c.ui) return 'none';
  if (c.ui.type === 'page') return `page "${c.ui.title}" (${c.ui.route})${c.ui.gainVisible ? '' : ', hidden from the role'}`;
  return `${c.ui.resource} button "${c.ui.label}"`;
};
const before = (c) => {
  if (c.crossUser) return c.existed === 'new' ? 'action does not exist' : 'own records only';
  return c.existed === 'new' ? 'endpoint does not exist (404)' : `refused (403): allowed ${c.r1.join(', ')}`;
};
const after = (c) => (c.crossUser ? 'any record in the tenant' : `allowed ${c.r2.join(', ')}`);

const lines = [];
lines.push('# Access drift (planted)');
lines.push('');
lines.push('Intentional access drift for testing. In **release 1** a role cannot do something. In **release 2** the same role can. A scanner that runs once in each release should report the change.');
lines.push('');
lines.push(`Total: **${CASES.length}** drift cases in **${Object.keys(CATEGORIES).length}** Perfai drift categories. Endpoints that are new in release 2 answer 404 in release 1. Admin is allowed in both releases.`);
lines.push('');
lines.push('## How to run a drift test');
lines.push('');
lines.push('1. Start the app. It starts in release 1 (or in release 2 when the `DRIFT_RELEASE=2` environment variable is set).');
lines.push('2. Run the first scan. This is the baseline.');
lines.push('3. Switch to release 2 as an admin, with the key header (default `drift-demo-key`, or the `DRIFT_KEY` environment variable):');
lines.push('');
lines.push('   ```');
lines.push('   POST /api/admin/drift/release        header: x-drift-key: drift-demo-key        body: { "release": 2 }');
lines.push('   ```');
lines.push('');
lines.push('4. Run the second scan. Use `{ "release": 1 }` to go back to the baseline.');
lines.push('');
lines.push('The switch is a test control: it is hidden from `/api/meta/endpoints` and is not one of the planted issues. `GET /api/drift/status` tells the UI which pages and buttons the signed-in role sees in the current release. Release 1 is the default, so a restart on a free host returns to the baseline.');
lines.push('');
lines.push('## Categories');
lines.push('');
lines.push('| # | Perfai code | Category | Engine name | Severity | Cases |');
lines.push('|---|---|---|---|---|---|');
for (const [code, c] of Object.entries(CATEGORIES)) {
  const n = CASES.filter((x) => x.code === code).length;
  lines.push(`| ${c.num} | ${code} | ${c.name} | \`${c.engine}\` | ${c.severity} | ${n} |`);
}
lines.push('');
lines.push('Not planted: the revoke and hold categories (`PAC-UI-04`, `PAC-UI-05`, `PAC-UI-06`, `PAC-API-05`, `PAC-DATA-03`, `PAC-DATA-04`). This file covers roles that gain access.');
lines.push('');
lines.push('## Cases');
lines.push('');
lines.push('| ID | Perfai code | Role that gains | Method | Path | Release 1 | Release 2 | UI path in release 2 | What changes |');
lines.push('|---|---|---|---|---|---|---|---|---|');
for (const c of CASES) {
  lines.push(`| ${c.id} | ${c.code} | ${c.gain} | ${c.method} | \`${c.path}\` | ${before(c)} | ${after(c)} | ${uiText(c)} | ${c.what} |`);
}
lines.push('');
lines.push('## Notes');
lines.push('');
lines.push('- Every handler is tenant-scoped. The weakness is the role, not the tenant.');
lines.push('- Cases `DRIFT-25` to `DRIFT-30` are object-scoped. Agents see only their own records in lists, so the UI never shows them another user\'s record. In release 2 the API lets an agent use another user\'s record by id.');
lines.push('- Pages that are new in release 2 are not listed in the menu or the API Explorer in release 1.');
lines.push('- The same cases are in `VULNERABILITIES.md` under categories 143 to 151.');
lines.push('');

const outPath = path.join(ROOT, 'DRIFT-ISSUES.md');
fs.writeFileSync(outPath, lines.join('\n'));
console.log(`Wrote ${outPath} (${CASES.length} cases)`);
