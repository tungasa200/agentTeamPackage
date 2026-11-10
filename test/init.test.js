// init(OPS-10-2) 검사: 빈 프로젝트에 파일 생성, 다시 하면 그대로, 기존 파일·사람이 고친 파일은 덮지 않음
//   node tools/wy-ops/test/init.test.js
// 템플릿은 임시 폴더의 최소본을 쓴다(실제 템플릿 문구는 WY-backend1 담당, 형식만 같으면 된다)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rmTree } = require('../lib/fsx');
const { init, contextStandard } = require('../lib/init');
// 시작 문맥 표준(TOK-4): 이 시험의 역할(commit·pm·qa)에는 화면 역할이 없어 impeccable·artifact-*도 끈다
const STD = contextStandard({ roles: [{ group: 'qa' }] });
const OFF = Object.fromEntries(STD.pluginsOff.map((id) => [id, false]));
// 화면 역할 판정은 template → group → 이름(접두사·끝 숫자 뗀 것) 중 하나로(gen-agents keepTools와 같은 키 찾기)
assert.strictEqual(contextStandard({ roles: [{ name: 'AB-pm' }, { name: 'AB-frontend2' }] }).screen, true, 'group 없이 이름 frontend2');
assert.strictEqual(contextStandard({ roles: [{ name: 'AB-design', summary: 'd', agent: true }] }).screen, true, 'group 없이 이름 design');
assert.strictEqual(contextStandard({ roles: [{ name: 'AB-x', template: 'frontend' }] }).screen, true, 'template frontend');
assert.strictEqual(contextStandard({ roles: [{ name: 'AB-pm' }, { name: 'AB-dev1' }, { name: 'AB-review' }] }).screen, false, '화면 역할 없음');
assert.strictEqual(STD.screen, false, 'group qa');
const CTX = { skillOverrides: Object.fromEntries(STD.skillsOff.map((id) => [id, 'off'])), disableClaudeAiConnectors: true };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wy-init-'));
const T = path.join(tmp, 'templates');
const put = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const R = (p, rel) => fs.readFileSync(path.join(p, rel), 'utf8');

try {
  put(T, 'wy-ops.json', JSON.stringify({
    schema: 1, project: '{{project}}', product: 'X', rolePrefix: '{{prefix}}', pmRole: '{{prefix}}pm', commitRole: '{{prefix}}commit',
    roles: [
      { name: '{{prefix}}commit', summary: '커밋 전담', agent: true },
      { name: '{{prefix}}pm', summary: '총괄', agent: false },
      { name: '{{prefix}}qa', summary: '테스트', agent: true },
    ],
    rotation: { transcriptMB: 5 }, memory: { warnFreeMB: 1024, blockFreeMB: 500 },
    approvals: { namespace: '{{project}}', ttlMinutes: 60 }, docs: { progress: 'docs/진행현황.md', decisions: 'docs/결정기록.md' },
  }));
  put(T, 'roles.json', JSON.stringify({ groups: [
    { id: 'commit', summary: '커밋 전담', template: 'commit', count: 1, fixed: true },
    { id: 'pm', summary: '총괄', agent: false, count: 1, fixed: true },
    { id: 'qa', summary: '테스트', template: 'qa', count: 1, multi: true },
  ] }));
  put(T, 'roles/commit.md', '---\ndescription: 커밋 전담({{project}}).\n---\n- {{prefix}}pm에 보고한다.\n');
  put(T, 'roles/qa.md', '---\ndescription: 테스트.\n---\n- 코드를 고치지 않는다.\n');
  put(T, 'pm-ops.project.md', '## 프로젝트 부록 — {{project}}\n- 여기에 이 프로젝트 규칙\n');
  put(T, 'claude-md.md', '## 세션 역할\n\n{{rolesTable}}\n');
  put(T, 'gitignore.txt', '# WY Ops\n.claude/settings.local.json\n.claude/wy-ops.local.json\n.claude/*.bak-*\n.claude/worktrees/\n');

  // 1. 빈 프로젝트(기존 CLAUDE.md·.gitignore 한 줄)
  const P = path.join(tmp, 'proj');
  put(P, 'CLAUDE.md', '# 내 프로젝트\n');
  put(P, '.gitignore', 'node_modules\n.claude/wy-ops.local.json\n');
  const r1 = init({ project: P, name: 'sandbox', prefix: 'SB-', templatesDir: T, version: '0.6.0' });
  const ops = JSON.parse(R(P, '.claude/wy-ops.json'));
  assert.deepStrictEqual([ops.project, ops.pmRole, ops.commitRole, ops.approvals.namespace], ['sandbox', 'SB-pm', 'SB-commit', 'sandbox']);
  assert.ok(R(P, '.claude/ops/roles/SB-commit.md').includes('커밋 전담(sandbox)') && R(P, '.claude/ops/roles/SB-commit.md').includes('SB-pm에 보고'));
  assert.ok(!fs.existsSync(path.join(P, '.claude/ops/roles/SB-pm.md')), 'agent:false 역할은 원본을 만들지 않음');
  assert.ok(R(P, '.claude/agents/SB-commit.md').includes('name: SB-commit'), 'gen-agents 실행');
  assert.ok(R(P, '.claude/skills/pm-ops/SKILL.md').includes('프로젝트 부록 — sandbox'), 'gen-skill이 부록을 붙임');
  assert.ok(fs.existsSync(path.join(P, '.claude/skills/pm-ops/scripts/session.ps1')), 'session.ps1 생성');
  assert.strictEqual(R(P, 'CLAUDE.md'), '# 내 프로젝트\n', 'CLAUDE.md는 고치지 않음');
  assert.strictEqual(r1.claudeMdState, 'append', '있는데 절 없음');
  assert.ok(r1.claudeMd.includes('| `SB-commit` | 커밋 전담 |'), 'CLAUDE.md에 넣을 역할 표');
  assert.deepStrictEqual(r1.gitignoreAdded, ['.claude/settings.local.json', '.claude/*.bak-*', '.claude/worktrees/'], '빠진 줄만(worktree 폴더 포함: claude -w가 gitlink로 커밋되지 않게)');
  assert.strictEqual(R(P, '.gitignore').split('.claude/wy-ops.local.json').length, 2, '있는 줄은 다시 넣지 않음');
  const lock = JSON.parse(R(P, '.claude/wy-ops.lock.json'));
  assert.ok(lock.files['.claude/agents/SB-commit.md'] && lock.files['.claude/ops/roles/SB-qa.md'] && lock.version === '0.6.0', 'lock에 생성 파일');

  // 2. 다시 하면: 같음, .gitignore 그대로
  const gi = R(P, '.gitignore');
  const r2 = init({ project: P, name: 'sandbox', prefix: 'SB-', templatesDir: T });
  assert.ok(r2.files.filter((f) => f.file !== '.claude/wy-ops.json').every((f) => f.action === 'same'), JSON.stringify(r2.files));
  assert.strictEqual(R(P, '.gitignore'), gi);

  // 3. 사람이 고친 역할 원본은 덮지 않음
  fs.writeFileSync(path.join(P, '.claude/ops/roles/SB-qa.md'), '---\ndescription: 손으로 고침.\n---\n- 우리 규칙\n');
  const r3 = init({ project: P, name: 'sandbox', prefix: 'SB-', templatesDir: T });
  assert.strictEqual(r3.files.find((f) => f.file === '.claude/ops/roles/SB-qa.md').action, 'modified');
  assert.ok(R(P, '.claude/ops/roles/SB-qa.md').includes('손으로 고침'));

  // 4. 이미 wy-ops.json이 있는 프로젝트: 그 설정을 쓰고 덮지 않음, --roles로 고른 역할(+커밋 역할)만
  const Q = path.join(tmp, 'q');
  const r4 = init({ project: Q, name: 'q', prefix: 'Q-', roles: ['qa'], templatesDir: T });
  assert.deepStrictEqual(r4.ops.roles.map((r) => r.name), ['Q-commit', 'Q-pm', 'Q-qa'], '고른 역할 + pm + 커밋');
  const before = R(Q, '.claude/wy-ops.json');
  const r5 = init({ project: Q, name: 'other', prefix: 'Q-', templatesDir: T });
  assert.strictEqual(R(Q, '.claude/wy-ops.json'), before, '있는 설정은 덮지 않음');
  assert.strictEqual(r5.files.find((f) => f.file === '.claude/wy-ops.json').action, 'unmanaged');

  // 4a. worktree 켜고 끄기(INS-04): 고르지 않으면 키 없음(= 켬), 새 설정은 고른 값, 있는 설정은 값이 없을 때만 적고(.bak) 있으면 덮지 않음
  assert.strictEqual(ops.worktree, undefined, '고르지 않으면 적지 않음');
  const N = path.join(tmp, 'n');
  const rn = init({ project: N, name: 'n', prefix: 'N-', worktree: false, templatesDir: T });
  assert.deepStrictEqual(JSON.parse(R(N, '.claude/wy-ops.json')).worktree, { enabled: false });
  // 4-1. CLAUDE.md가 없으면 '# 이름' + 절로 만든다(KI-11, quickstart와 같은 모양). 절이 이미 있으면 그대로(present)
  assert.strictEqual(rn.claudeMdState, 'create');
  assert.strictEqual(R(N, 'CLAUDE.md'), `# n\n\n${rn.claudeMd.trim()}\n`);
  const { SECTION_MARK } = require('../lib/quickstart');
  fs.writeFileSync(path.join(N, 'CLAUDE.md'), `# n\n\n${SECTION_MARK}\n`);
  assert.strictEqual(init({ project: N, name: 'n', prefix: 'N-', templatesDir: T }).claudeMdState, 'present');
  assert.strictEqual(R(N, 'CLAUDE.md'), `# n\n\n${SECTION_MARK}\n`, '있으면 고치지 않음');
  const r6 = init({ project: Q, name: 'q', prefix: 'Q-', worktree: false, templatesDir: T });
  assert.strictEqual(r6.files.find((f) => f.file === '.claude/wy-ops.json').action, 'filled');
  assert.deepStrictEqual(JSON.parse(R(Q, '.claude/wy-ops.json')), { ...JSON.parse(before), worktree: { enabled: false } }, '다른 값은 그대로');
  assert.strictEqual(fs.readdirSync(path.join(Q, '.claude')).filter((f) => f.startsWith('wy-ops.json.bak-')).length, 1, '원래 파일 백업');
  const r7 = init({ project: Q, name: 'q', prefix: 'Q-', worktree: true, templatesDir: T });
  assert.strictEqual(r7.files.find((f) => f.file === '.claude/wy-ops.json').action, 'unmanaged');
  assert.strictEqual(JSON.parse(R(Q, '.claude/wy-ops.json')).worktree.enabled, false, '있는 값은 덮지 않음');

  // 4b. 공용 워킹트리·자동 압축 설정(INS-03, TOK-1): settings.json 없으면 만들고, 다시 하면 그대로(파일·백업 모두)
  assert.strictEqual(r1.bgIsolation, 'created');
  assert.strictEqual(r1.autoCompact, 'created');
  assert.strictEqual(r1.plugins, 'created');
  assert.deepStrictEqual(JSON.parse(R(P, '.claude/settings.json')), { worktree: { bgIsolation: 'none' }, autoCompactWindow: 200000, enabledPlugins: OFF, ...CTX });
  assert.strictEqual(r2.bgIsolation, 'kept', '다시 하면 그대로');
  assert.strictEqual(r2.autoCompact, 'kept', '다시 하면 그대로');
  assert.strictEqual(r2.plugins, 'kept', '다시 하면 그대로');
  assert.strictEqual(r1.context, 'created');
  assert.strictEqual(r2.context, 'kept', '다시 하면 그대로');
  const before2 = R(P, '.claude/settings.json');
  init({ project: P, name: 'sandbox', prefix: 'SB-', templatesDir: T });
  assert.strictEqual(R(P, '.claude/settings.json'), before2, '세 번째도 바뀌는 것 없음');
  assert.deepStrictEqual(fs.readdirSync(path.join(P, '.claude')).filter((f) => f.startsWith('settings.json.bak-')), [], '바꿀 것 없으면 백업도 없음');
  // 다른 키는 보존하고 빠진 값만 더함. 두 값을 한 번에 써서 백업은 원래 내용 하나
  const S = path.join(tmp, 's');
  const sOrig = JSON.stringify({ env: { A: '1' }, worktree: { other: true } });
  put(S, '.claude/settings.json', sOrig);
  const rs = init({ project: S, name: 's', prefix: 'S-', templatesDir: T });
  assert.deepStrictEqual([rs.bgIsolation, rs.autoCompact, rs.plugins, rs.context], ['added', 'added', 'added', 'added']);
  assert.deepStrictEqual(JSON.parse(R(S, '.claude/settings.json')), { env: { A: '1' }, worktree: { other: true, bgIsolation: 'none' }, autoCompactWindow: 200000, enabledPlugins: OFF, ...CTX });
  const baks = fs.readdirSync(path.join(S, '.claude')).filter((f) => f.startsWith('settings.json.bak-'));
  assert.strictEqual(baks.length, 1);
  assert.strictEqual(R(S, `.claude/${baks[0]}`), sOrig, '백업은 원래 내용');
  // 이미 값이 있으면 덮지 않음(한쪽만 있으면 빠진 쪽만), 깨진 JSON은 건드리지 않음
  const W = path.join(tmp, 'w');
  put(W, '.claude/settings.json', JSON.stringify({ worktree: { bgIsolation: 'worktree' } }));
  const rw = init({ project: W, name: 'w', prefix: 'W-', templatesDir: T });
  assert.deepStrictEqual([rw.bgIsolation, rw.autoCompact], ['kept', 'added']);
  assert.deepStrictEqual(JSON.parse(R(W, '.claude/settings.json')), { worktree: { bgIsolation: 'worktree' }, autoCompactWindow: 200000, enabledPlugins: OFF, ...CTX });
  const A = path.join(tmp, 'a');
  put(A, '.claude/settings.json', JSON.stringify({ autoCompactWindow: 500000, worktree: { bgIsolation: 'none' }, enabledPlugins: { 'ecc@ecc': true, 'x@y': true } }));
  const ra = init({ project: A, name: 'a', prefix: 'A-', templatesDir: T });
  assert.deepStrictEqual([ra.bgIsolation, ra.autoCompact, ra.plugins], ['kept', 'kept', 'added']);
  assert.strictEqual(JSON.parse(R(A, '.claude/settings.json')).autoCompactWindow, 500000, '있는 값은 덮지 않음');
  // 플러그인 표준(SKL, D-22): 사용자가 켠 값·다른 키는 그대로, 빠진 키만 false
  assert.deepStrictEqual(JSON.parse(R(A, '.claude/settings.json')).enabledPlugins, { ...OFF, 'ecc@ecc': true, 'x@y': true });
  const B = path.join(tmp, 'b');
  put(B, '.claude/settings.json', '{ 깨진');
  const rb = init({ project: B, name: 'b', prefix: 'B-', templatesDir: T });
  assert.deepStrictEqual([rb.bgIsolation, rb.autoCompact, rb.plugins, rb.context], ['broken', 'broken', 'broken', 'broken']);
  assert.strictEqual(R(B, '.claude/settings.json'), '{ 깨진');

  // 4c. 템플릿 없는 역할(프로젝트가 직접 만든 역할, template·group 없음)이 섞여도: 그 역할만 건너뛰고 기존 원본·역할 파일은 그대로, settings는 끝까지
  assert.deepStrictEqual(r1.skippedRoles, [], '템플릿이 다 있으면 건너뛴 역할 없음');
  const E = path.join(tmp, 'e');
  put(E, '.claude/wy-ops.json', JSON.stringify({ ...JSON.parse(R(P, '.claude/wy-ops.json')), project: 'e', rolePrefix: 'E-', pmRole: 'E-pm', commitRole: 'E-commit', approvals: { namespace: 'e', ttlMinutes: 60 },
    roles: [{ name: 'E-commit', summary: '커밋 전담', agent: true, template: 'commit' }, { name: 'E-pm', summary: '총괄', agent: false }, { name: 'E-search', summary: '검색', agent: true }] }));
  const searchSrc = '---\ndescription: 우리가 만든 검색 역할.\n---\n- 손으로 쓴 규칙\n';
  put(E, '.claude/ops/roles/E-search.md', searchSrc);
  const re = init({ project: E, name: 'e', prefix: 'E-', templatesDir: T });
  assert.deepStrictEqual(re.skippedRoles, [{ role: 'E-search', template: 'roles/search.md' }]);
  assert.strictEqual(R(E, '.claude/ops/roles/E-search.md'), searchSrc, '건너뛴 역할 원본은 그대로');
  assert.ok(R(E, '.claude/agents/E-search.md').includes('우리가 만든 검색 역할'), '역할 파일은 기존 원본으로 생성');
  assert.ok(R(E, '.claude/ops/roles/E-commit.md').includes('커밋 전담(e)'), '템플릿 있는 역할은 그대로 만듦');
  assert.deepStrictEqual([re.bgIsolation, re.autoCompact, re.plugins, re.context], ['created', 'created', 'created', 'created']);
  assert.deepStrictEqual(JSON.parse(R(E, '.claude/settings.json')).enabledPlugins, OFF, 'enabledPlugins까지 들어감');

  // 4c. 패키지 기본 설정의 세션 교체 기준(TOK-1, D-20): 10만 교체 권장, 13만 훅 알림
  const pkgOps = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'templates', 'wy-ops.json'), 'utf8'));
  assert.deepStrictEqual([pkgOps.rotation.contextTokens, pkgOps.rotation.notifyTokens], [100000, 130000]);
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'templates', 'pm-ops', 'scripts', 'session.ps1'), 'utf8').includes('$RotateTokens = 100000'), 'session.ps1 기본값도 같음');

  // 5. 입력 검사
  assert.throws(() => init({ project: Q, name: 'a b', prefix: 'Q-', templatesDir: T }), /프로젝트 이름/);
  assert.throws(() => init({ project: Q, name: 'q', prefix: 'Q', templatesDir: T }), /접두사/);
  console.log('wy-ops init 검사 통과');
} finally {
  rmTree(tmp);
}
