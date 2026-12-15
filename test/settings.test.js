// 훅 명령에서 스크립트 경로 읽기(settings.hookScriptInfo·scriptOf): 공백·한글이 든 홈에서도 경로를 통째로 읽고,
// 확실히 읽지 못하면 unknown으로 알린다(WY-commit 보고 결함: 공백 기준으로 잘려 doctor·cleanup-legacy가 오판).
//   node tools/wy-ops/test/settings.test.js
const assert = require('assert');
const { hookScriptInfo, scriptOf, splitCommand, plan } = require('../lib/settings');

const HOME = 'C:/Users/홍 길동';
const cmd = (command) => ({ type: 'command', command });
const info = (h) => hookScriptInfo(h);

// 1. args 배열이 우선(setup이 쓰는 형식)
assert.deepStrictEqual(info({ type: 'command', command: 'node', args: [`${HOME}/.wy-tools/wy-ops/current/vscode/hooks/a.js`] }), { script: `${HOME}/.wy-tools/wy-ops/current/vscode/hooks/a.js`, unknown: false });

// 2. 따옴표 안의 공백·한글 경로는 통째로
assert.strictEqual(scriptOf(cmd(`node "${HOME}/.wy-tools/vscode-dashboard/hooks/wy-approval-guard.js"`)), `${HOME}/.wy-tools/vscode-dashboard/hooks/wy-approval-guard.js`, '큰따옴표');
assert.strictEqual(scriptOf(cmd(`node '${HOME}/x/hook.js'`)), `${HOME}/x/hook.js`, '작은따옴표');
assert.strictEqual(scriptOf(cmd('node "C:\\Users\\홍 길동\\hooks\\b.js" --flag')), 'C:/Users/홍 길동/hooks/b.js', '역슬래시·뒤 인자');
assert.strictEqual(scriptOf(cmd('node C:/Users/me/.wy-tools/hooks/c.js')), 'C:/Users/me/.wy-tools/hooks/c.js', '공백 없는 따옴표 없는 경로');
assert.strictEqual(scriptOf(cmd('node ~/.wy-tools/hooks/d.js')), '~/.wy-tools/hooks/d.js', '~ 경로');

// 3. 확실히 읽지 못하면 unknown(따옴표 없이 공백이 든 경로, 짝 안 맞는 따옴표, 상대 경로)
for (const c of [`node ${HOME}/.wy-tools/hooks/e.js`, `node "${HOME}/hooks/f.js`, 'node hooks/g.js']) {
  assert.deepStrictEqual(info(cmd(c)), { script: null, unknown: true }, `판단 불가: ${c}`);
  assert.strictEqual(scriptOf(cmd(c)), null, 'scriptOf는 null');
}

// 4. 스크립트 훅이 아니면 unknown이 아님
assert.deepStrictEqual(info(cmd('echo hello')), { script: null, unknown: false });
assert.deepStrictEqual(info(null), { script: null, unknown: false });

// 5. 조각내기
assert.deepStrictEqual(splitCommand('node "a b/c.js" \'d e\' f'), ['node', 'a b/c.js', 'd e', 'f']);
assert.deepStrictEqual(splitCommand('node ""'), ['node', ''], '빈 따옴표도 조각');
assert.strictEqual(splitCommand('node "a'), null, '짝 안 맞음');

// 6. plan: 따옴표로 감싼 옛 경로 훅을 찾아 새 경로로 바꾼다(중복으로 더하지 않음)
{
  const NEW = `${HOME}/.wy-tools/wy-ops/current/vscode/hooks`;
  const cur = { hooks: { SessionStart: [{ hooks: [cmd(`node "${HOME}/.wy-tools/vscode-dashboard/hooks/wy-session-start.js"`)] }] } };
  const { next, changes } = plan(cur, NEW);
  assert.strictEqual(next.hooks.SessionStart.length, 1, '그룹을 더하지 않음');
  assert.ok(changes.some((c) => c.type === 'hook-update' && c.event === 'SessionStart'), '옛 경로를 새 경로로');
  assert.deepStrictEqual(next.hooks.SessionStart[0].hooks[0].args, [`${NEW}/wy-session-start.js`]);
}

// 7. 백그라운드 훅(wy-decision-wake): async·asyncRewake를 넣고, 같은 Stop의 다른 훅(wy-context-size)과 따로 둔다.
//    빠진 표시는 고치고, 다 맞으면 바꿀 것 없음
{
  const NEW = 'C:/t/hooks';
  const { next } = plan({}, NEW);
  const all = next.hooks.Stop.flatMap((g) => g.hooks);
  const wake = all.find((h) => scriptOf(h) === `${NEW}/wy-decision-wake.js`);
  assert.deepStrictEqual([wake.async, wake.asyncRewake, wake.timeout], [true, true, 86400]);
  const ctx = all.find((h) => scriptOf(h) === `${NEW}/wy-context-size.js`);
  assert.ok(!('async' in ctx) && !('asyncRewake' in ctx), '다른 Stop 훅은 동기 그대로');
  assert.deepStrictEqual(plan(next, NEW).changes, [], '다시 돌리면 바꿀 것 없음');
  delete wake.asyncRewake;
  const again = plan(next, NEW);
  assert.ok(again.changes.some((c) => c.type === 'hook-update' && /asyncRewake/.test(c.to)), '빠진 표시를 고침');
  assert.strictEqual(again.next.hooks.Stop.flatMap((g) => g.hooks).find((h) => scriptOf(h) === `${NEW}/wy-decision-wake.js`).asyncRewake, true);
}

// 8. deny: 기기 명부(.trust, ENH-01)와 승인 설정(config.json)을 막는다. 예전 줄만 있는 기존 프로젝트는 setup 병합 때 그 둘만 더 받고,
//    사용자가 넣은 줄·순서는 그대로, 다시 돌리면 바꿀 것 없음
{
  const NEW = 'C:/t/hooks';
  const added = ['Edit(~/.claude/wy-approvals/.trust/**)', 'Edit(~/.claude/wy-approvals/config.json)'];
  const old = plan({}, NEW).next;
  old.permissions.deny = old.permissions.deny.filter((d) => !added.includes(d)).concat('Edit(/my/own)');
  const { next, changes } = plan(old, NEW);
  assert.deepStrictEqual(changes, added.map((value) => ({ type: 'deny-add', value })), '빠진 두 줄만 더함');
  assert.deepStrictEqual(next.permissions.deny.slice(-3), ['Edit(/my/own)', ...added], '기존 줄 뒤에 붙임');
  assert.deepStrictEqual(plan(next, NEW).changes, [], '다시 돌리면 바꿀 것 없음');
}

// 9. 은퇴 항목(D-49·E3): 옛 승인 가드 훅 등록은 지우고, 뺀 deny 줄(D-59 사용자 몫)·사람이 넣은 줄·다른 훅·권한 모드(E7)는 그대로.
//    가드만 있던 그룹·이벤트는 통째로 지움. 다시 돌리면 바꿀 것 없음
{
  const NEW = 'C:/t/hooks';
  const cur = plan({}, NEW).next;
  cur.permissions.deny.push('Edit(~/.wy-tools/**)', 'Edit(/my/own)', 'Edit(/.claude/wy-ops.json)');
  cur.permissions.defaultMode = 'bypassPermissions';
  cur.hooks.PreToolUse.unshift({ matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: 'node', args: [`${NEW}/wy-approval-guard.js`] }] });
  cur.hooks.PostToolUse = [{ matcher: 'Edit', hooks: [cmd(`node "${HOME}/old/wy-approval-guard.js"`), cmd('node my-hook.js')] }];
  const { next, changes } = plan(cur, NEW);
  assert.ok(['Edit(~/.wy-tools/**)', 'Edit(/.claude/wy-ops.json)'].every((d) => next.permissions.deny.includes(d)) && !changes.some((c) => c.type === 'deny-remove'), '뺀 deny 줄도 남김(D-59)');
  assert.ok(next.permissions.deny.includes('Edit(/my/own)'), '사람이 넣은 deny 보존');
  assert.strictEqual(next.permissions.defaultMode, 'bypassPermissions', '사람이 켠 권한 모드 보존');
  assert.deepStrictEqual(changes.filter((c) => c.type === 'hook-remove').map((c) => c.event), ['PreToolUse', 'PostToolUse'], '가드 훅 두 곳 지움');
  assert.deepStrictEqual(next.hooks.PreToolUse.map((g) => g.matcher), ['SendMessage'], '가드만 있던 그룹은 지움');
  assert.deepStrictEqual(next.hooks.PostToolUse, [{ matcher: 'Edit', hooks: [cmd('node my-hook.js')] }], '같은 그룹의 남의 훅은 남김');
  assert.ok(!JSON.stringify(next).includes('wy-approval-guard'), '가드가 남지 않음');
  assert.deepStrictEqual(plan(next, NEW).changes, [], '다시 돌리면 바꿀 것 없음');
}

console.log('settings 검사 통과');
