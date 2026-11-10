// 새 프로젝트에 운영 도구 파일을 만든다(OPS-10-2). install.js init이 부르고, settings 병합·승인 폴더·doctor는 install.js가 이어서 한다.
//   init({ project, name, prefix, stack, verify, detection, roles, counts, areas, principles, worktree, templatesDir }) → { files: [{ file, action }], claudeMd, claudeMdState, ops }
//   역할: templates/roles.json의 기본 구성(groups). roles: 넣을 그룹 id 목록(commit·pm은 늘 넣음), counts: { 그룹 id: 세션 수 }(multi 그룹만 2 이상),
//         areas: { 역할 이름: 담당 영역(디렉터리) }. 2개 이상이면 이름 끝에 번호(<접두사>backend1, <접두사>backend2), 1번이 공용 파일 담당
//   stack: 주면 templates/stacks/<id>.json(개발 도구·검증 명령·메모)을 루트에 그대로, 없으면 폴더를 보고 알아낸다(lib/detect.js, detected·폴더별 verify)
//   verify: { setup|build|test|typecheck|lint|format: 명령 } 스택·알아낸 값 덮어쓰기. detection: 부른 쪽이 이미 알아낸 detect 결과(다시 훑지 않음)
//   principles: CLAUDE.md 절에 '작업 원칙'(templates/principles.md)을 넣을지(기본 넣음)
//   만드는 것: .claude/wy-ops.json, .claude/ops/roles/<prefix><짧은 이름>.md, .claude/ops/pm-ops.project.md,
//              .claude/agents/*.md·.claude/skills/pm-ops/·wy-save-session/·wy-resume-session/(gen-agents·gen-skill), .gitignore 줄, .claude/wy-ops.lock.json,
//              .claude/settings.json의 worktree.bgIsolation='none'·autoCompactWindow=200000·enabledPlugins 표준 끄기·skillOverrides·disableClaudeAiConnectors(값이 없을 때만)
//   이미 있는 파일은 덮지 않는다(lock에 없는 기존 파일 = unmanaged → 건너뜀). CLAUDE.md는 없으면 '# 이름' + 절로 만들고(claudeMdState 'create'),
//   있으면 고치지 않고 넣을 절만 돌려준다('append' 절 없음 / 'present' 이미 있음, lib/quickstart.js claudeMdPlan).
//   예외: 있는 wy-ops.json에 verify 키가 아예 없으면 스택 부분(verify·tools·stackNotes 등)만 더한다(다른 키 그대로, .bak-<시각>, action 'filled')
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const lock = require('./lock');
const { fill, verifyList, VERIFY_KEYS, isMap, roleKeys } = require('../gen-agents');
const { detect, refine, hasMarker } = require('./detect');
const { claudeMdRules } = require('./worktree');
const { claudeMdPlan } = require('./quickstart');

const PKG = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(f, 'utf8');

function fillText(text, vars) {
  return text.replace(/\{\{(project|prefix|rolesTable)\}\}/g, (m, k) => (vars[k] == null ? m : vars[k]));
}

// 역할 구성 펼치기: 그룹 × 세션 수 → roles 항목 { name, summary, agent, template, group, area?, lead? }
function expandRoles(catalog, { prefix, only = null, counts = {}, areas = {} }) {
  const max = catalog.maxPerRole || 4;
  const ids = new Set(catalog.groups.map((g) => g.id));
  for (const k of [...(only || []), ...Object.keys(counts)]) if (!ids.has(k)) throw new Error(`모르는 역할: ${k} (고를 수 있는 것: ${[...ids].join(', ')})`);
  const out = [];
  for (const g of catalog.groups) {
    if (only && !g.fixed && !only.includes(g.id)) continue;
    const n = counts[g.id] == null ? g.count : Number(counts[g.id]);
    if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`${g.id} 세션 수는 0~${max}: ${counts[g.id]}`);
    if (g.fixed && n !== 1) throw new Error(`${g.id}는 꼭 1개입니다`);
    if (!g.multi && n > 1) throw new Error(`${g.id}는 여러 개로 나눌 수 없습니다(나눌 수 있는 것: ${catalog.groups.filter((x) => x.multi).map((x) => x.id).join(', ')})`);
    for (let i = 1; i <= n; i++) {
      const name = `${prefix}${g.id}${n > 1 ? i : ''}`;
      const r = { name, summary: g.summary, agent: g.agent !== false, group: g.id };
      if (g.template) r.template = g.template;
      if (n > 1) {
        r.area = areas[name] && String(areas[name]).trim() ? String(areas[name]).trim() : null;
        r.lead = i === 1;
        r.summary = `${g.summary} — ${r.area ? `담당 \`${r.area}\`` : '담당 영역은 pm이 배정'}${r.lead ? ', 같은 역할의 공용 파일 담당' : ''}`;
      }
      out.push(r);
    }
  }
  for (const k of Object.keys(areas)) if (!out.some((r) => r.name === k && 'area' in r)) throw new Error(`담당 영역은 여러 개로 나눈 역할에만 줍니다: ${k}`);
  return out;
}

// 같은 역할을 여러 세션으로 나눴을 때의 규칙(CLAUDE.md 절)
function parallelRules(ops) {
  const groups = {};
  for (const r of ops.roles) if ('area' in r) (groups[r.group] = groups[r.group] || []).push(r);
  const lines = Object.values(groups).map((rs) => {
    const lead = rs.find((r) => r.lead) || rs[0];
    return `- ${rs.map((r) => `\`${r.name}\``).join('·')}는 같은 역할을 담당 영역으로 나눠 병렬로 일한다. 담당 영역 밖은 수정하지 않는다. 영역 밖이거나 여러 세션이 함께 쓰는 공용 파일은 \`${lead.name}\`에 요청한다. 영역이 정해지지 않았으면 \`${ops.pmRole}\`이 작업을 배정할 때 정한다.`;
  });
  return lines.length ? lines.join('\n') : '- 같은 역할을 여러 세션으로 나누지 않았다.';
}

// 여러 개로 나눈 역할의 원본 끝에 붙이는 담당 영역 절
function areaSection(r, ops) {
  const peers = ops.roles.filter((x) => x.group === r.group && x.name !== r.name);
  const lead = ops.roles.find((x) => x.group === r.group && x.lead);
  return [
    '',
    '## 담당 영역',
    `- 이 세션의 담당: ${r.area ? `\`${r.area}\`` : `아직 정하지 않음(\`${ops.pmRole}\`이 배정)`}. 영역 밖은 수정하지 않는다.`,
    `- 같은 역할의 다른 세션: ${peers.map((x) => `\`${x.name}\`${x.area ? `(\`${x.area}\`)` : ''}`).join(', ')}.`,
    r.lead
      ? '- 영역 밖이거나 여러 세션이 함께 쓰는 공용 파일은 이 세션이 맡는다. 다른 세션의 요청을 받아 고치고 결과를 알린다.'
      : `- 영역 밖이거나 여러 세션이 함께 쓰는 공용 파일은 직접 고치지 말고 \`${lead.name}\`에 요청한다.`,
    '',
  ].join('\n');
}

function rolesTable(ops) {
  const rows = ops.roles.map((r) => `| \`${r.name}\` | ${r.summary || ''} |`);
  return ['| 이름 | 역할 |', '|---|---|', ...rows].join('\n');
}

// 스택 목록(templates/stacks/*.json): [{ id, label }]
function listStacks(templatesDir = path.join(PKG, 'templates')) {
  const dir = path.join(templatesDir, 'stacks');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const s = JSON.parse(read(path.join(dir, f)));
    return { id: s.id, label: s.label };
  });
}

function loadStack(templatesDir, id, vars) {
  const file = path.join(templatesDir, 'stacks', `${id}.json`);
  if (!/^[a-z0-9-]+$/.test(id || '') || !fs.existsSync(file)) {
    throw new Error(`스택이 없습니다: ${id} (고를 수 있는 것: ${listStacks(templatesDir).map((s) => s.id).join(', ')})`);
  }
  return JSON.parse(fillText(read(file), vars));
}

// 설정의 스택 부분: --stack이면 그 템플릿(루트·문자열 verify, stack 키), 아니면 폴더에서 알아낸 것(detected·폴더별 verify)
//   --stack도 루트에 그 스택 표지 파일이 있으면 다듬는다(detect.refine: package.json scripts·래퍼 유무). 폴더에 없는 명령은 null
function stackPart(templatesDir, project, stack, verify, vars, detection) {
  const out = {};
  if (stack) {
    const st = loadStack(templatesDir, stack, vars);
    // 루트에 그 스택의 표지 파일이 있을 때만 다듬는다. 빈 폴더(코드 전)·하위 폴더에만 코드가 있는 경우는 템플릿 값 그대로(고른 스택을 비우지 않음)
    const r = hasMarker(project, st) ? refine({ ...st, verify: st.verify || {}, tools: st.tools || [] }, project) : { verify: st.verify || {}, tools: st.tools || [], notes: st.notes || [] };
    out.stack = st.id;
    out.verify = {};
    for (const [k] of VERIFY_KEYS) out.verify[k] = r.verify[k] == null ? null : r.verify[k];
    out.stackNotes = r.notes;
    out.tools = Array.isArray(r.tools) ? r.tools : [];
  } else {
    const d = detection || detect(project, templatesDir, vars);
    out.detected = d.detected;
    out.verify = { ...d.verify };
    out.stackNotes = d.stackNotes;
    out.tools = d.tools;
  }
  for (const [k] of VERIFY_KEYS) if (verify[k] != null && String(verify[k]).trim()) out.verify[k] = String(verify[k]).trim();
  return out;
}

function init({ project, name, prefix, stack = null, verify = {}, detection = null, roles = null, counts = {}, areas = {}, principles = true, extrasOff = null, worktree = null, templatesDir = path.join(PKG, 'templates'), version = null }) {
  if (!project) throw new Error('project가 없습니다');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name || '')) throw new Error(`프로젝트 이름은 영문·숫자·._-로: ${name}`);
  if (!/^[A-Za-z0-9]{1,8}-$/.test(prefix || '')) throw new Error(`역할 접두사는 영문·숫자 1~8자 + '-'(예: AB-): ${prefix}`);
  const vars = { project: name, prefix };
  fs.mkdirSync(project, { recursive: true });
  const cfgFile = path.join(project, '.claude', 'wy-ops.json');
  const l = lock.readLock(project);
  const planned = [];
  const plan = (file, content) => planned.push({ ...lock.decide(project, l, file, content), content });

  // 1. 설정: 이미 있으면 그것을 쓴다(덮지 않음)
  let ops;
  if (fs.existsSync(cfgFile)) {
    ops = JSON.parse(read(cfgFile).replace(/^﻿/, ''));
    // 검증 명령이 아예 없는 옛 설정만 스택 부분을 채운다. verify가 있으면(null만 있어도) 사람이 정한 것으로 보고 바이트 그대로 둔다
    const fillIn = ops.verify === undefined;
    // worktree 켜고 끄기(INS-04): 고른 값은 worktree.enabled가 아직 없을 때만 적는다(있으면 덮지 않음)
    const setWt = worktree != null && !(ops.worktree && ops.worktree.enabled != null);
    if (fillIn) Object.assign(ops, stackPart(templatesDir, project, stack, verify, vars, detection));
    if (setWt) ops.worktree = { ...ops.worktree, enabled: !!worktree };
    if (fillIn || setWt) require('./settings').apply(cfgFile, ops);
    planned.push({ file: '.claude/wy-ops.json', action: fillIn || setWt ? 'filled' : 'unmanaged', content: null });
  } else {
    ops = JSON.parse(fillText(read(path.join(templatesDir, 'wy-ops.json')), vars));
    // 이 프로젝트가 쓰는 패키지 버전(doctor가 설치본과 비교). 바꿀 때는 사용자가 고친다
    ops.wyOpsVersion = version || JSON.parse(read(path.join(PKG, 'package.json'))).version;
    if (extrasOff) ops.extras = { off: extrasOff };
    if (worktree != null) ops.worktree = { enabled: !!worktree }; // 고르지 않으면 키 없음 = 켬(D-32)
    ops.roles = expandRoles(JSON.parse(read(path.join(templatesDir, 'roles.json'))), { prefix, only: roles && roles.length ? roles : null, counts, areas });
    Object.assign(ops, stackPart(templatesDir, project, stack, verify, vars, detection));
    plan('.claude/wy-ops.json', JSON.stringify(ops, null, 2) + '\n');
  }

  // 2. 역할 원본(agent:true만, pm 포함 — D-36):templates/roles/<짧은 이름>.md. 템플릿이 없는 역할(프로젝트가 직접 만든 역할)은 건너뛰고 기존 원본을 그대로 둔다
  const skippedRoles = [];
  for (const r of ops.roles.filter((x) => x.agent)) {
    const short = r.template || (r.name.startsWith(prefix) ? r.name.slice(prefix.length) : r.name);
    const src = path.join(templatesDir, 'roles', `${short}.md`);
    if (!fs.existsSync(src)) {
      skippedRoles.push({ role: r.name, template: `roles/${short}.md` });
      continue;
    }
    let text = fillText(read(src), vars);
    if ('area' in r) {
      text = text.replace(/^(---\r?\ndescription: .*?)(\r?\n)/, (m, d, nl) => `${d} 담당: ${r.area || 'pm이 배정'}.${nl}`).replace(/\s*$/, '\n') + areaSection(r, ops);
    }
    plan(`.claude/ops/roles/${r.name}.md`, text);
  }
  plan('.claude/ops/pm-ops.project.md', fillText(read(path.join(templatesDir, 'pm-ops.project.md')), vars));
  // CLAUDE.md에 넣을 절: 설정(역할 표·pm·커밋 역할·메모리 기준·검증 명령)에서 만든다. 참고 파일로도 남긴다
  const principlesText = principles && fs.existsSync(path.join(templatesDir, 'principles.md')) ? read(path.join(templatesDir, 'principles.md')).trim() : '';
  const claudeMd = fill(read(path.join(templatesDir, 'claude-md.md')), { ...ops, ...vars, rolesTable: rolesTable(ops), verifyList: verifyList(ops), parallelRules: parallelRules(ops), principles: principlesText, ...claudeMdRules(ops) }, 'claude-md.md')
    .replace(/\n{3,}/g, '\n\n');
  plan('.claude/ops/CLAUDE.part.md', claudeMd.trim() + '\n');

  // 3. .gitignore: 빠진 줄만 덧붙인다(사람이 관리하는 파일이라 lock에 넣지 않음)
  const gi = path.join(project, '.gitignore');
  const have = fs.existsSync(gi) ? read(gi) : '';
  const want = read(path.join(templatesDir, 'gitignore.txt')).split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  const missing = want.filter((w) => !have.split(/\r?\n/).map((s) => s.trim()).includes(w));
  if (missing.length) fs.writeFileSync(gi, `${have}${have && !have.endsWith('\n') ? '\n' : ''}\n# WY Ops\n${missing.join('\n')}\n`);
  const { bgIsolation, autoCompact, plugins, context, diffs: settingsDiffs } = ensureSharedSettings(project, ops);

  let next = lock.writePlanned(project, l, planned.filter((p) => p.content != null), version);

  // 4. 생성: gen-agents·gen-skill(사람이 고친 생성 파일이 있으면 생성기를 돌리지 않는다 — update가 차이만 보여 줌)
  const gen = (script) => execFileSync(process.execPath, [path.join(PKG, script), '--root', project], { encoding: 'utf8' });
  gen('gen-agents.js');
  gen('gen-skill.js');
  const generated = [];
  for (const f of listGenerated(project)) generated.push({ ...lock.decide(project, next, f, read(path.join(project, f))), content: read(path.join(project, f)) });
  next = lock.writePlanned(project, next, generated, version);

  // 5. CLAUDE.md가 없으면 '# 이름' + 절로 만든다(KI-11, 생성이 끝난 뒤라 중간에 실패하면 남지 않음). 사용자 파일이라 lock에 넣지 않는다.
  //    있으면 고치지 않는다 — 부른 쪽이 상태(append·present)를 보고 안내
  const cm = claudeMdPlan(project);
  if (cm.state === 'create') fs.writeFileSync(cm.file, `# ${ops.project || name}\n\n${claudeMd.trim()}\n`);

  return {
    files: [...planned, ...generated].map(({ file, action }) => ({ file, action })),
    gitignoreAdded: missing,
    skippedRoles,
    bgIsolation,
    autoCompact,
    plugins,
    context,
    settingsDiffs,
    claudeMd,
    claudeMdState: cm.state,
    ops,
  };
}

// .claude/settings.json 기본값(값이 없을 때만). 사람이 관리하는 커밋 파일이라 lock에 넣지 않는다.
// 다른 키는 그대로, 값이 이미 있으면 덮지 않고, 깨진 JSON이면 건드리지 않는다. 한 번에 써서 .bak-<시각>이 원래 내용으로 남게 한다
//   - worktree.bgIsolation='none'(INS-03, D-14): 백그라운드 역할 세션이 공용 워킹트리를 고칠 수 있게
//   - autoCompactWindow=200000(TOK-1, D-20): 1M 문맥 모델은 기본으로 약 967K에서야 자동 압축하므로 안전망
//   - enabledPlugins의 STANDARD_PLUGINS_OFF 키=false(SKL, D-22): 프로젝트에서 쓰지 않는 플러그인 끄기. 키마다 값이 없을 때만, 다른 키는 그대로
//     화면 역할(templates/context.json screenGroups)이 없는 프로젝트는 screenPluginsOff(impeccable)도 끈다(TOK-4)
//   - skillOverrides의 skillsOff 키="off"·disableClaudeAiConnectors=true(TOK-4, D-22): 안 쓰는 스킬·claude.ai 커넥터를 시작 문맥에서 뺀다.
//     화면 역할이 없으면 screenSkillsOff(artifact-*)도. 키마다 값이 없을 때만
//   → { bgIsolation, autoCompact, plugins, context } 각각 'created' | 'added' | 'kept'(이미 값 있음) | 'broken'
//     + added: 더한 키('enabledPlugins.<id>' 꼴), diffs: [{ key, before, standard }] 이미 있는데 표준과 다른 값(덮지 않음), bak
//   update도 같은 함수로 합친다(init --yes와 결과가 같게)
const AUTO_COMPACT_WINDOW = 200000;
const STANDARD_PLUGINS_OFF = ['ecc@ecc', 'claude-mem@thedotmack', 'prompts.chat@prompts.chat'];
// 이 프로젝트(ops.roles)에 맞는 시작 문맥 표준 → { pluginsOff, skillsOff, screen, screenSkillsOff, screenPluginsOff }
// 역할 목록을 모르면(wy-ops.json 없음·깨짐) 화면 역할이 있다고 보고 화면용은 끄지 않는다.
// 화면 역할: template → group → 이름(접두사·끝 숫자 뗀 것) 중 하나가 screenGroups에 있음(gen-agents keepTools와 같은 키 찾기)
function contextStandard(ops) {
  const c = JSON.parse(read(path.join(PKG, 'templates', 'context.json')));
  const roles = ops && ops.roles;
  const screenGroups = c.screenGroups || [];
  const screen = !Array.isArray(roles) || roles.some((r) => r && roleKeys(r).some((k) => screenGroups.includes(k)));
  const screenSkillsOff = c.screenSkillsOff || [];
  const screenPluginsOff = c.screenPluginsOff || [];
  return {
    pluginsOff: [...STANDARD_PLUGINS_OFF, ...(screen ? [] : screenPluginsOff)],
    skillsOff: [...(c.skillsOff || []), ...(screen ? [] : screenSkillsOff)],
    screen, screenSkillsOff, screenPluginsOff,
  };
}
function ensureSharedSettings(project, ops, { dryRun = false } = {}) {
  const settings = require('./settings');
  const file = path.join(project, '.claude', 'settings.json');
  let cur;
  try {
    cur = settings.readSettings(file);
  } catch {
    return { bgIsolation: 'broken', autoCompact: 'broken', plugins: 'broken', context: 'broken', added: [], diffs: [] };
  }
  const added = !fs.existsSync(file) ? 'created' : 'added';
  const next = { ...cur };
  const out = { bgIsolation: 'kept', autoCompact: 'kept', plugins: 'kept', context: 'kept' };
  const addedKeys = [];
  const diffs = [];
  // 값이 없으면 표준을 넣고(그룹 상태 added), 있는데 표준과 다르면 알리기만
  const want = (group, obj, key, std, label) => {
    if (obj[key] === undefined) {
      obj[key] = std;
      out[group] = added;
      addedKeys.push(label);
    } else if (JSON.stringify(obj[key]) !== JSON.stringify(std)) diffs.push({ key: label, before: obj[key], standard: std });
  };
  const std = contextStandard(ops);
  next.enabledPlugins = { ...(isMap(cur.enabledPlugins) ? cur.enabledPlugins : {}) };
  for (const id of std.pluginsOff) want('plugins', next.enabledPlugins, id, false, `enabledPlugins.${id}`);
  next.skillOverrides = { ...(isMap(cur.skillOverrides) ? cur.skillOverrides : {}) };
  for (const id of std.skillsOff) want('context', next.skillOverrides, id, 'off', `skillOverrides.${id}`);
  want('context', next, 'disableClaudeAiConnectors', true, 'disableClaudeAiConnectors');
  next.worktree = { ...(isMap(cur.worktree) ? cur.worktree : {}) };
  want('bgIsolation', next.worktree, 'bgIsolation', 'none', 'worktree.bgIsolation');
  want('autoCompact', next, 'autoCompactWindow', AUTO_COMPACT_WINDOW, 'autoCompactWindow');
  let bak = null;
  if (addedKeys.length && !dryRun) {
    // 더하지 않은 묶음은 원래 모양 그대로(없던 빈 객체를 만들지 않음)
    for (const k of ['enabledPlugins', 'skillOverrides', 'worktree']) if (!addedKeys.some((a) => a.startsWith(`${k}.`))) {
      if (cur[k] === undefined) delete next[k];
      else next[k] = cur[k];
    }
    bak = settings.apply(file, next);
  }
  return { ...out, added: addedKeys, diffs, bak };
}

// 생성 파일 목록(프로젝트 기준 상대 경로)
function listGenerated(project) {
  const out = [];
  const agents = path.join(project, '.claude', 'agents');
  if (fs.existsSync(agents)) for (const f of fs.readdirSync(agents).filter((x) => x.endsWith('.md')).sort()) out.push(`.claude/agents/${f}`);
  for (const f of ['.claude/skills/pm-ops/SKILL.md', '.claude/skills/pm-ops/scripts/session.ps1', '.claude/skills/wy-save-session/SKILL.md', '.claude/skills/wy-resume-session/SKILL.md']) if (fs.existsSync(path.join(project, f))) out.push(f);
  return out;
}

module.exports = { init, listGenerated, contextStandard, ensureSharedSettings, rolesTable, fillText, listStacks, loadStack, stackPart, expandRoles, parallelRules };
