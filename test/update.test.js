// update(OPS-10-3)와 init용 템플릿 검사: 템플릿으로 새 프로젝트를 init처럼 꾸민 뒤 update가 생성 파일을 만들고,
// 다시 하면 바꿀 것이 없고, 사람이 고친 파일·관리 밖 파일은 덮지 않고 차이만 보이는지 본다. 임시 폴더에서만.
//   node tools/wy-ops/test/update.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const { rmTree, copyTree } = require('../lib/fsx');
const path = require('path');
const { update, format, updateSettings, formatSettings } = require('../lib/update');
const lock = require('../lib/lock');
const { GITIGNORE_LINES } = require('../lib/doctor');

const T = path.join(__dirname, '..', 'templates');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wy-update-'));
const fillIn = (text) => text.replace(/\{\{project\}\}/g, 'sandbox').replace(/\{\{prefix\}\}/g, 'SB-');
const write = (p, text) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};

try {
  // 0. 템플릿 자체: init이 바꾸는 자리표시자만 쓰고, 설정이 doctor 기준에 맞고, .gitignore 줄이 doctor와 같다
  const opsText = fs.readFileSync(path.join(T, 'wy-ops.json'), 'utf8');
  const ops = JSON.parse(fillIn(opsText));
  assert.ok(!('roles' in ops), '역할은 roles.json에서 펼침');
  const { expandRoles } = require('../lib/init');
  const catalog = JSON.parse(fs.readFileSync(path.join(T, 'roles.json'), 'utf8'));
  assert.deepStrictEqual(expandRoles(catalog, { prefix: 'SB-' }).map((r) => r.name.replace('SB-', '')), ['commit', 'pm', 'planner', 'backend1', 'backend2', 'frontend1', 'frontend2', 'qa', 'design', 'browser'], '기본 구성(카드 1040)');
  for (const g of catalog.groups) if (g.template) assert.ok(fs.existsSync(path.join(T, 'roles', `${g.template}.md`)), `roles/${g.template}.md`);
  ops.roles = expandRoles(catalog, { prefix: 'SB-', counts: { backend: 1, frontend: 1 } });
  const names = ops.roles.map((r) => r.name);
  assert.ok(names.includes(ops.pmRole) && names.includes(ops.commitRole), 'pm·커밋 역할이 roles에 있음');
  assert.deepStrictEqual(ops.roles.map((r) => [r.name.replace('SB-', ''), r.agent]), [['commit', true], ['pm', true], ['planner', true], ['backend', true], ['frontend', true], ['qa', true], ['design', true], ['browser', true]], '1개씩 고른 역할');
  assert.strictEqual(ops.approvals.namespace, 'sandbox');
  assert.ok(!('handoff' in ops), 'handoff 없음');
  assert.deepStrictEqual(fs.readFileSync(path.join(T, 'gitignore.txt'), 'utf8').trim().split(/\r?\n/), GITIGNORE_LINES, '.gitignore 줄 = doctor 기준');
  const claudeMd = fs.readFileSync(path.join(T, 'claude-md.md'), 'utf8');
  assert.ok(claudeMd.includes('{{rolesTable}}'), 'CLAUDE.md 절에 역할 표 자리');
  // CLAUDE.md 절은 설정 값(pmRole·commitRole·memory 등)으로 채운다: 채워지면 됨
  require('../gen-agents').fill(claudeMd, { ...ops, project: 'sandbox', prefix: 'SB-', rolesTable: '-', verifyList: '-', parallelRules: '-', principles: '', ...require('../lib/worktree').claudeMdRules(ops) }, 'claude-md.md');
  for (const f of ['wy-ops.json', 'pm-ops.project.md', ...fs.readdirSync(path.join(T, 'roles')).map((n) => `roles/${n}`)]) {
    const left = (fs.readFileSync(path.join(T, f), 'utf8').match(/\{\{[^}]+\}\}/g) || []).filter((p) => !['{{project}}', '{{prefix}}', '{{rolesTable}}'].includes(p));
    assert.deepStrictEqual(left, [], `${f}: init이 모르는 자리표시자 없음`);
    assert.ok(!/worklog|railway|vercel|erp-project/i.test(fs.readFileSync(path.join(T, f), 'utf8')), `${f}: 이 프로젝트 고유 내용 없음`);
  }

  // init처럼 꾸민 새 프로젝트
  const project = path.join(base, 'sandbox');
  write(path.join(project, '.claude', 'wy-ops.json'), JSON.stringify(ops, null, 2));
  for (const r of ops.roles.filter((x) => x.agent)) write(path.join(project, '.claude', 'ops', 'roles', `${r.name}.md`), fillIn(fs.readFileSync(path.join(T, 'roles', `${r.name.replace('SB-', '')}.md`), 'utf8')));
  write(path.join(project, '.claude', 'ops', 'pm-ops.project.md'), fillIn(fs.readFileSync(path.join(T, 'pm-ops.project.md'), 'utf8')));

  // 1. 처음: 모두 새로 만듦, lock에 해시
  const first = update({ project, version: '0.6.0' });
  // session.ps1 코어 템플릿은 WY-backend2가 옮겨 오는 중이라, 있을 때만 대상이다
  const hasPs1 = fs.existsSync(path.join(T, 'pm-ops', 'scripts', 'session.ps1'));
  const want = ['.claude/agents/SB-backend.md', '.claude/agents/SB-browser.md', '.claude/agents/SB-commit.md', '.claude/agents/SB-design.md', '.claude/agents/SB-frontend.md', '.claude/agents/SB-planner.md', '.claude/agents/SB-pm.md', '.claude/agents/SB-qa.md', '.claude/skills/pm-ops/SKILL.md', ...(hasPs1 ? ['.claude/skills/pm-ops/scripts/session.ps1'] : []), '.claude/skills/wy-resume-session/SKILL.md', '.claude/skills/wy-save-session/SKILL.md'];
  assert.deepStrictEqual(first.map((r) => r.file).sort(), want, '생성 파일 목록(pm도 역할 파일, D-36)');
  assert.ok(first.every((r) => r.action === 'create'), '처음엔 모두 create');
  const agent = fs.readFileSync(path.join(project, '.claude', 'agents', 'SB-commit.md'), 'utf8');
  assert.ok(agent.includes('name: SB-commit') && agent.includes('`SB-pm`에 알려') && agent.includes('sandbox'), '역할 파일에 이름·pm·프로젝트');
  assert.ok(fs.readFileSync(path.join(project, '.claude', 'skills', 'pm-ops', 'SKILL.md'), 'utf8').includes('## 프로젝트 부록 (sandbox)'), '스킬에 부록');
  const l = lock.readLock(project);
  assert.strictEqual(l.version, '0.6.0');
  assert.deepStrictEqual(Object.keys(l.files).sort(), want, 'lock에 모두');

  // 2. 다시 하면 바꿀 것 없음
  assert.ok(update({ project }).every((r) => r.action === 'same'), '다시 하면 same');

  // 3. 원본이 바뀌면(역할 문구 수정) lock과 같은 생성 파일은 고친다
  const roleSrc = path.join(project, '.claude', 'ops', 'roles', 'SB-qa.md');
  fs.appendFileSync(roleSrc, '- 새 규칙 한 줄\n');
  const third = update({ project });
  assert.strictEqual(third.find((r) => r.file.endsWith('SB-qa.md')).action, 'update', '원본 변경 → update');
  assert.ok(fs.readFileSync(path.join(project, '.claude', 'agents', 'SB-qa.md'), 'utf8').includes('새 규칙 한 줄'), '반영됨');

  // 4. 사람이 생성 파일을 고쳤으면 덮지 않고 차이만
  const handFile = path.join(project, '.claude', 'agents', 'SB-backend.md');
  const handText = fs.readFileSync(handFile, 'utf8').replace('백엔드', '백엔드(손으로 고침)');
  fs.writeFileSync(handFile, handText);
  fs.appendFileSync(path.join(project, '.claude', 'ops', 'roles', 'SB-backend.md'), '- 원본에도 새 줄\n');
  const fourth = update({ project });
  const hand = fourth.find((r) => r.file.endsWith('SB-backend.md'));
  assert.strictEqual(hand.action, 'modified', '사람이 고침');
  assert.ok(hand.diff.includes('- ') && hand.diff.includes('+ ') && hand.diff.includes('손으로 고침'), '차이 앞부분');
  assert.strictEqual(fs.readFileSync(handFile, 'utf8'), handText, '덮지 않음');
  assert.ok(format(fourth).includes('사람이 고친 파일이라 그대로 둠'), '표시 문구');

  // 5. lock에 없는데 이미 있는 파일(관리 밖)도 덮지 않는다, dryRun은 아무것도 쓰지 않는다
  const other = path.join(base, 'other');
  copyTree(project, other);
  rmTree(path.join(other, lock.LOCK));
  fs.writeFileSync(path.join(other, '.claude', 'skills', 'pm-ops', 'SKILL.md'), '# 원래 있던 스킬\n');
  const before = fs.readFileSync(path.join(other, '.claude', 'skills', 'pm-ops', 'SKILL.md'), 'utf8');
  const dry = update({ project: other, dryRun: true });
  assert.strictEqual(dry.find((r) => r.file.endsWith('SKILL.md')).action, 'unmanaged', '관리 밖');
  assert.ok(!fs.existsSync(path.join(other, lock.LOCK)), 'dryRun은 lock도 안 씀');
  update({ project: other });
  assert.strictEqual(fs.readFileSync(path.join(other, '.claude', 'skills', 'pm-ops', 'SKILL.md'), 'utf8'), before, '관리 밖 파일 그대로');

  // 6. 설정이 없으면 알기 쉬운 오류
  assert.throws(() => update({ project: path.join(base, 'empty') }), /init을 먼저/);

  // 7. settings.json 표준 병합(init ensureSharedSettings 그대로): 빈 키만 채우고, 사용자가 적은 값(on/off 포함)은 그대로, 다르면 '다름'.
  //    채울 것이 없거나 dryRun이면 쓰지 않는다. 화면 역할(design 등)이 있으면 화면용(impeccable·artifact-*)은 끄지 않는다
  const sfile = path.join(project, '.claude', 'settings.json');
  const baks = () => fs.readdirSync(path.join(project, '.claude')).filter((f) => f.startsWith('settings.json.bak-')).length;
  const userText = JSON.stringify({ enabledPlugins: { 'claude-mem@thedotmack': true }, autoCompactWindow: 150000, mine: 1 }, null, 2);
  write(sfile, userText);
  const s0 = updateSettings({ project, dryRun: true });
  assert.ok(s0.added.length && fs.readFileSync(sfile, 'utf8') === userText && !baks(), 'dryRun은 쓰지 않음');
  assert.ok(formatSettings(s0, true).includes('더할 것'), formatSettings(s0, true));
  const s1 = updateSettings({ project });
  const cur = JSON.parse(fs.readFileSync(sfile, 'utf8'));
  assert.ok(cur.enabledPlugins['claude-mem@thedotmack'] === true && cur.autoCompactWindow === 150000 && cur.mine === 1, `있는 값 그대로\n${JSON.stringify(cur)}`);
  assert.ok(cur.enabledPlugins['ecc@ecc'] === false && cur.worktree.bgIsolation === 'none' && cur.disableClaudeAiConnectors === true && Object.keys(cur.skillOverrides).length, `빈 키 채움\n${JSON.stringify(cur)}`);
  assert.ok(!('impeccable@impeccable' in cur.enabledPlugins) && !Object.keys(cur.skillOverrides).some((k) => k.startsWith('artifact')), '화면 역할이 있으면 화면용은 끄지 않음');
  assert.deepStrictEqual(s1.diffs.map((d) => d.key), ['enabledPlugins.claude-mem@thedotmack', 'autoCompactWindow']);
  assert.ok(s1.bak && baks() === 1, '.bak');
  const shown = formatSettings(s1);
  assert.ok(shown.includes('다름: enabledPlugins.claude-mem@thedotmack · 기존 true · 표준 false') && shown.includes('다름: autoCompactWindow · 기존 150000 · 표준 200000') && shown.includes('원래 파일:'), shown);
  const merged = fs.readFileSync(sfile, 'utf8');
  const s2 = updateSettings({ project });
  assert.ok(!s2.added.length && s2.diffs.length === 2 && fs.readFileSync(sfile, 'utf8') === merged && baks() === 1, '채울 것이 없으면 파일 그대로');
  assert.ok(formatSettings(s2).includes('채울 빈 값 없음'), formatSettings(s2));
  write(sfile, '{ broken');
  assert.ok(updateSettings({ project }).broken && fs.readFileSync(sfile, 'utf8') === '{ broken', '깨진 JSON은 건드리지 않음');

  // 8. 옛 승인 운영 정리(D-58): settings.local.json의 승인 가드 훅만 지우고(옛 deny는 사용자 몫, D-59), 역할 원본은 패키지 옛 글과 똑같은 줄만 지운다
  const retired = require('../templates/role-rules/retired.json');
  const oldCommit = retired.lines.find((x) => x.includes('커밋·푸시도 매번 카드 승인') && x.includes('대기 루프')).replace(/\{\{prefix\}\}/g, 'SB-');
  const oldPm = retired.lines.find((x) => x.includes('결정)은 승인 센터 카드로')).replace(/\{\{prefix\}\}/g, 'SB-');
  const userLine = oldCommit.replace('승인 센터로', '우리 승인 센터로'); // 사용자가 고친 줄
  const commitSrc = path.join(project, '.claude', 'ops', 'roles', 'SB-commit.md');
  const pmSrc = path.join(project, '.claude', 'ops', 'roles', 'SB-pm.md');
  write(commitSrc, ['---', 'description: 커밋 전담.', '---', '- 첫 줄', oldCommit, userLine, '- 끝 줄', ''].join('\r\n'));
  write(pmSrc, ['---', 'description: 개발 총괄: 작업 지시, 보고 취합, 중요 결정을 사용자에게 올림.', '---', '- 첫 줄', oldPm, ''].join('\n'));
  const local = path.join(project, '.claude', 'settings.local.json');
  const guard = { type: 'command', command: 'node', args: ['C:/x/current/vscode/hooks/wy-approval-guard.js'], timeout: 10 };
  const mine = { type: 'command', command: 'node', args: ['C:/x/my-hook.js'] };
  const oldDeny = require('../templates/settings.hooks.json').retired.deny[0];
  write(local, JSON.stringify({ permissions: { allow: ['Bash(git status)'], deny: [oldDeny, 'Bash(rm -rf /)'] }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [guard, mine] }, { matcher: 'Edit', hooks: [guard] }] } }, null, 2));
  const { migrate, formatMigrate } = require('../lib/update');
  const commitBefore = fs.readFileSync(commitSrc, 'utf8');
  const m0 = migrate({ project, dryRun: true });
  assert.ok(fs.readFileSync(commitSrc, 'utf8') === commitBefore && JSON.stringify(JSON.parse(fs.readFileSync(local, 'utf8'))).includes('wy-approval-guard'), 'dryRun은 쓰지 않음');
  assert.ok(formatMigrate(m0, true).includes('지울 것'), formatMigrate(m0, true));
  const m1 = migrate({ project });
  const s = JSON.parse(fs.readFileSync(local, 'utf8'));
  assert.deepStrictEqual(s.hooks, { PreToolUse: [{ matcher: 'Bash', hooks: [mine] }] }, '가드만 빠지고 사용자 훅·빈 묶음 정리');
  assert.deepStrictEqual(s.permissions, { allow: ['Bash(git status)'], deny: [oldDeny, 'Bash(rm -rf /)'] }, '옛 deny·allow 그대로(D-59)');
  assert.ok(!m1.settings.some((c) => c.type === 'deny-remove'), 'deny 지우기 없음');
  assert.ok(!('defaultMode' in s.permissions), 'bypassPermissions를 켜지 않음(D-53)');
  assert.ok(m1.bak && fs.existsSync(m1.bak), '백업');
  assert.strictEqual(fs.readFileSync(commitSrc, 'utf8'), ['---', 'description: 커밋 전담.', '---', '- 첫 줄', userLine, '- 끝 줄', ''].join('\r\n'), '똑같은 옛 줄만 지우고 고친 줄·CRLF는 그대로');
  assert.strictEqual(fs.readFileSync(pmSrc, 'utf8'), ['---', 'description: 개발 총괄: 작업 지시, 보고 취합, 중요 결정을 스스로 정해 결정기록·태스크 끝 보고에 남김.', '---', '- 첫 줄', ''].join('\n'), 'pm 옛 줄 지우고 description 바꿈');
  assert.deepStrictEqual(m1.roles.map((r) => [r.file, r.removed.length, !!r.description]), [['.claude/ops/roles/SB-commit.md', 1, false], ['.claude/ops/roles/SB-pm.md', 1, true]]);
  const goodLocal = fs.readFileSync(local, 'utf8');
  write(local, '{ broken');
  const mb = migrate({ project, dryRun: true });
  assert.ok(mb.settingsBroken && fs.readFileSync(local, 'utf8') === '{ broken' && formatMigrate(mb, true).includes('읽지 못해'), '깨진 settings.local.json은 건드리지 않고 멈추지 않음');
  write(local, goodLocal);
  const m2 = migrate({ project });
  assert.ok(!m2.settings.length && !m2.roles.length && formatMigrate(m2).includes('지울 것 없음'), '다시 하면 바꿀 것 없음');
  // 지운 뒤 생성물: 원본에 없는 자율 운영 commit 줄이 패키지 규칙(role-rules)에서 들어오고, 고친 줄은 남는다
  update({ project });
  const commitAgent = fs.readFileSync(path.join(project, '.claude', 'agents', 'SB-commit.md'), 'utf8');
  assert.ok(commitAgent.includes('커밋·병합은 승인 카드 없이') && commitAgent.includes(userLine) && !commitAgent.includes(oldCommit), commitAgent);
  // doctor: 고친 옛 승인 글이 남았다고 알린다
  const rr = require('../lib/doctor').checkRoleRetired({ repoRoot: project });
  assert.ok(rr.level === 'warn' && rr.detail.includes('SB-commit.md') && !rr.detail.includes('SB-pm.md'), JSON.stringify(rr));
  write(commitSrc, `- 첫 줄\n${oldCommit}\n`);
  const rr2 = require('../lib/doctor').checkRoleRetired({ repoRoot: project });
  assert.ok(rr2.level === 'warn' && rr2.fix.includes('update'), '패키지 옛 글 그대로면 update로');

  console.log('update 검사 통과');
} finally {
  rmTree(base);
}
