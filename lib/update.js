// 생성 파일 다시 만들기(update, OPS-10-3): 패키지 새 버전을 반영할 때 사람이 고친 생성 파일은 덮지 않고 차이만 보여 준다.
//   update({ project, version, dryRun }) → [{ file, action, diff? }]
//     대상: .claude/agents/<역할>.md(gen-agents), .claude/skills/pm-ops/SKILL.md·wy-save-session·wy-resume-session(gen-skill),
//           .claude/skills/pm-ops/scripts/session.ps1(코어 템플릿 그대로)
//     action은 lib/lock.js decide 결과: create·update는 쓴다, same은 그대로, modified(사람이 고침)·unmanaged(lock에 없는데 이미 있음)는
//     쓰지 않고 diff(앞부분 몇 줄)를 돌려준다. 쓴 파일과 same의 해시를 .claude/wy-ops.lock.json에 남긴다(dryRun이면 아무것도 쓰지 않음).
//   migrate({ project, dryRun }): 옛 승인 운영 정리(D-58, update 앞에 부른다)
// 생성기는 같은 프로세스에서 불러 내용만 받는다(--out 임시 폴더로 돌린 것과 같은 결과, 임시 파일이 남지 않음).
const fs = require('fs');
const path = require('path');
const lock = require('./lock');

const PKG = path.join(__dirname, '..');
const SESSION_PS1 = path.join(PKG, 'templates', 'pm-ops', 'scripts', 'session.ps1');
const DIFF_LINES = 6;

// 새로 만들 생성 파일 목록(프로젝트 기준 상대 경로와 내용)
function planned(project) {
  const items = require('../gen-agents').generate(project).map((a) => ({ file: `.claude/agents/${a.name}.md`, content: a.text }));
  items.push({ file: '.claude/skills/pm-ops/SKILL.md', content: require('../gen-skill').generate(project) });
  for (const e of require('../gen-skill').generateExtra(project)) items.push({ file: `.claude/skills/${e.name}/SKILL.md`, content: e.text });
  // 한글이 든 .ps1은 BOM이 있어야 PowerShell 5.1이 읽으므로 템플릿 바이트를 그대로 옮긴다
  if (fs.existsSync(SESSION_PS1)) items.push({ file: '.claude/skills/pm-ops/scripts/session.ps1', content: fs.readFileSync(SESSION_PS1, 'utf8') });
  return items;
}

// 처음 달라진 곳부터 몇 줄: '- 지금 파일' / '+ 새로 만들 내용'
function preview(current, next) {
  const a = String(current).replace(/^﻿/, '').replace(/\r\n/g, '\n').split('\n');
  const b = String(next).replace(/^﻿/, '').replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const out = [`@@ ${i + 1}번째 줄부터`];
  for (let k = i; k < Math.min(i + DIFF_LINES, Math.max(a.length, b.length)); k++) {
    if (a[k] === b[k]) out.push(`  ${a[k]}`);
    else {
      if (k < a.length) out.push(`- ${a[k]}`);
      if (k < b.length) out.push(`+ ${b[k]}`);
    }
  }
  return out.join('\n');
}

function update({ project, version = null, dryRun = false } = {}) {
  const root = path.resolve(project || process.cwd());
  if (!fs.existsSync(path.join(root, '.claude', 'wy-ops.json'))) throw new Error(`${root}/.claude/wy-ops.json이 없습니다(init을 먼저)`);
  const current = lock.readLock(root);
  const items = planned(root).map((it) => ({ ...lock.decide(root, current, it.file, it.content), content: it.content }));
  if (!dryRun) lock.writePlanned(root, current, items, version);
  return items.map(({ file, action, content }) => {
    const out = { file, action };
    if (action === 'modified' || action === 'unmanaged') out.diff = preview(fs.readFileSync(path.join(root, file), 'utf8'), content);
    return out;
  });
}

// .claude/settings.json 표준을 '없는 키만 채움'으로 합친다(init의 ensureSharedSettings 그대로 — init --yes와 같은 결과).
// 사용자가 적은 값은 바꾸지 않고 표준과 다르면 diffs로. 채울 것이 없거나 dryRun이면 쓰지 않는다
//   → { broken: true } | { added: [키], diffs: [{ key, before, standard }], bak }
function updateSettings({ project, dryRun = false } = {}) {
  const root = path.resolve(project || process.cwd());
  let ops = null;
  try {
    ops = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'wy-ops.json'), 'utf8').replace(/^﻿/, ''));
  } catch {
    ops = null; // 역할을 모르면 contextStandard가 화면 역할이 있다고 본다(화면용은 끄지 않음)
  }
  const r = require('./init').ensureSharedSettings(root, ops, { dryRun });
  if (r.bgIsolation === 'broken') return { broken: true };
  return { added: r.added, diffs: r.diffs, bak: r.bak };
}

// 옛 승인 운영에서 넘어오기(D-58). 생성 파일을 다시 만들기 전에 부른다
//   settings.local.json: 템플릿 retired의 옛 훅(승인 가드) 등록만 지운다(훅을 더하지는 않음 — 그것은 setup). 옛 deny는 사용자 몫이라 그대로(D-59)
//   .claude/ops/roles/*.md: 패키지가 예전에 넣은 글(templates/role-rules/retired.json, {{prefix}}를 채움)과 글자 그대로 같은 줄만 지우고,
//     옛 description은 새 글로 바꾼다. 사용자가 고친 줄은 그대로(doctor가 알린다)
//   → { settings: [change], bak, roles: [{ file, removed: [줄], description? }] }
const RETIRED_ROLES = path.join(PKG, 'templates', 'role-rules', 'retired.json');
function retiredRoleText(prefix) {
  const r = JSON.parse(fs.readFileSync(RETIRED_ROLES, 'utf8'));
  const fill = (s) => s.replace(/\{\{prefix\}\}/g, prefix);
  return { lines: new Set(r.lines.map(fill)), descriptions: r.descriptions || {}, phrases: r.phrases || [] };
}

function migrate({ project, dryRun = false } = {}) {
  const root = path.resolve(project || process.cwd());
  if (!fs.existsSync(path.join(root, '.claude', 'wy-ops.json'))) throw new Error(`${root}/.claude/wy-ops.json이 없습니다(init을 먼저)`);
  const settings = require('./settings');
  const file = path.join(root, '.claude', 'settings.local.json');
  const out = { settings: [], bak: null, roles: [] };
  if (fs.existsSync(file)) {
    let current = null;
    try {
      current = settings.readSettings(file);
    } catch {
      out.settingsBroken = true; // 깨진 JSON은 건드리지 않고 나머지(역할 원본·생성 파일)는 계속
    }
    if (current) {
      const { next, changes } = settings.retirePlan(current);
      out.settings = changes;
      if (changes.length && !dryRun) out.bak = settings.apply(file, next);
    }
  }
  const dir = path.join(root, '.claude', 'ops', 'roles');
  if (!fs.existsSync(dir)) return out;
  const ops = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'wy-ops.json'), 'utf8').replace(/^﻿/, ''));
  const old = retiredRoleText(ops.rolePrefix || '');
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const p = path.join(dir, name);
    const text = fs.readFileSync(p, 'utf8');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const removed = [];
    let description = null;
    const kept = text.split(/\r?\n/).filter((line) => {
      if (!old.lines.has(line)) return true;
      removed.push(line);
      return false;
    }).map((line) => {
      const m = /^description:\s*(.*)$/.exec(line);
      if (!m || !old.descriptions[m[1]]) return line;
      description = old.descriptions[m[1]];
      return `description: ${description}`;
    });
    if (!removed.length && !description) continue;
    out.roles.push({ file: `.claude/ops/roles/${name}`, removed, ...(description ? { description } : {}) });
    if (!dryRun) fs.writeFileSync(p, kept.join(eol), 'utf8');
  }
  return out;
}

function formatMigrate(m, dryRun = false) {
  const lines = [];
  const verb = dryRun ? '지울 것' : '지움';
  if (m.settingsBroken) lines.push('.claude/settings.local.json을 읽지 못해 옛 승인 설정을 정리하지 않음(JSON을 고친 뒤 다시 update)');
  if (m.settings.length) lines.push(`settings.local.json 옛 승인 가드 훅 ${verb}${m.bak ? ` (백업 ${m.bak})` : ''}:`, ...m.settings.map((c) => `  ${require('./settings').describe(c)}`));
  for (const r of m.roles) {
    lines.push(`${r.file}: 패키지 옛 글 ${r.removed.length}줄 ${verb}${r.description ? `, description → ${r.description}` : ''}`);
    for (const l of r.removed) lines.push(`  - ${l.length > 60 ? `${l.slice(0, 60)}…` : l}`);
  }
  return lines.length ? lines.join('\n') : '옛 승인 운영 정리: 지울 것 없음';
}

function formatSettings(s, dryRun = false) {
  if (s.broken) return '.claude/settings.json을 읽지 못해 표준 설정을 합치지 않음(JSON을 고친 뒤 다시 update)';
  const v = (x) => JSON.stringify(x);
  const lines = [s.added.length ? `.claude/settings.json 표준 ${dryRun ? '더할 것' : '더함'}: ${s.added.join(', ')}${s.bak ? ` (원래 파일: ${s.bak})` : ''}` : '.claude/settings.json 표준: 채울 빈 값 없음'];
  for (const d of s.diffs) lines.push(`  다름: ${d.key} · 기존 ${v(d.before)} · 표준 ${v(d.standard)} (그대로 둠)`);
  return lines.join('\n');
}

const WORD = { create: '새로 만듦', update: '고침', same: '같음', modified: '사람이 고친 파일이라 그대로 둠', unmanaged: '관리 밖 파일이라 그대로 둠' };

function format(results) {
  return results.map((r) => `${WORD[r.action] || r.action}  ${r.file}${r.diff ? `\n${r.diff.split('\n').map((l) => `    ${l}`).join('\n')}` : ''}`).join('\n');
}

// CLI: node lib/update.js [--project <폴더>] [--dry-run] [--json]
function main(argv = process.argv.slice(2)) {
  const at = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null);
  let version = null;
  try {
    version = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8')).version || null;
  } catch {
    // 버전 파일이 없으면 lock에 버전을 남기지 않는다
  }
  const project = at('--project') || process.cwd();
  const dryRun = argv.includes('--dry-run');
  const migrated = migrate({ project, dryRun });
  const results = update({ project, version, dryRun });
  const settings = updateSettings({ project, dryRun });
  process.stdout.write((argv.includes('--json') ? JSON.stringify({ migrated, files: results, settings }, null, 2) : `${formatMigrate(migrated, dryRun)}\n${format(results)}\n${formatSettings(settings, dryRun)}`) + '\n');
  return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = { update, updateSettings, formatSettings, migrate, formatMigrate, retiredRoleText, planned, preview, format };
