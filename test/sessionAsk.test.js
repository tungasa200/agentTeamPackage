// session.ps1 ask·voice(A4, D-55): 폰에서 ssh 한 줄로 pm에 요청을 넣고, 소리용 보고를 읽는다
//   node test/sessionAsk.test.js   임시 저장소·임시 USERPROFILE·가짜 claude(PATH 앞 claude.cmd)만. 실제 홈·세션은 건드리지 않음
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { rmTree } = require('../lib/fsx');

const PKG = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wy-ask-'));
try {
  const repo = path.join(tmp, 'repo');
  const scripts = path.join(repo, '.claude', 'skills', 'pm-ops', 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  fs.mkdirSync(path.join(repo, '.claude', 'agents'));
  fs.writeFileSync(path.join(repo, '.claude', 'agents', 'AB-pm.md'), '---\nname: AB-pm\n---\n');
  fs.writeFileSync(path.join(repo, '.claude', 'settings.local.json'), '{}');
  fs.copyFileSync(path.join(PKG, 'templates', 'pm-ops', 'scripts', 'session.ps1'), path.join(scripts, 'session.ps1'));
  fs.writeFileSync(path.join(repo, '.claude', 'wy-ops.json'), JSON.stringify({
    rolePrefix: 'AB-', pmRole: 'AB-pm', commitRole: 'AB-commit', approvals: { namespace: 'abns' },
    roles: [{ name: 'AB-commit', agent: true }, { name: 'AB-pm', agent: true }],
    worktree: { enabled: false },
  }));
  const home = path.join(tmp, 'home');
  fs.mkdirSync(home);
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const agents = path.join(tmp, 'agents.json');
  fs.writeFileSync(path.join(bin, 'claude.cmd'), [
    '@echo off',
    `if "%1"=="agents" type "${agents}" & exit /b 0`,
    'if "%1"=="--bg" echo BG %* & exit /b 0',
    'echo UNEXPECTED %* & exit /b 1',
  ].join('\r\n'));
  const lock = path.join(tmp, 'daemon.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
  // ssh로 부르는 모양 그대로: powershell -File session.ps1 <인자들>
  const ps = (args) => {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(scripts, 'session.ps1'), ...args], {
      windowsHide: true, timeout: 60000,
      env: { ...process.env, USERPROFILE: home, PATH: bin + path.delimiter + process.env.PATH, WY_OPS_DAEMON_LOCK: lock, WY_OPS_DAEMON_TASK: 'wy-ops-test-no-such-task', WY_OPS_DAEMON_NAME: path.basename(process.execPath), WY_OPS_FREE_MB: '99999', WY_OPS_MEM_WAIT_SEC: '0', WY_OPS_RETRY_SEC: '0' },
    });
    return r.stdout.toString('utf8') + r.stderr.toString('utf8');
  };
  const write = (list) => fs.writeFileSync(agents, JSON.stringify(list.map((x) => ({ cwd: repo, ...x }))));
  const inbox = path.join(home, '.claude', 'wy-ops-inbox', 'abns');
  const logLines = () => fs.readFileSync(path.join(inbox, 'requests.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

  // 1. pm이 쉬는 중(pid 있음): 요청 파일·로그 줄만, pm을 다시 띄우지 않음. -b64 한글 왕복
  write([{ id: 'pm1', name: 'AB-pm', kind: 'background', state: 'done', status: 'idle', pid: 11, startedAt: 1, sessionId: 's1' }]);
  const ko = '로그인 화면 글씨를 "크게" 해 줘 & 100% 확인';
  let out = ps(['ask', '-b64', Buffer.from(ko, 'utf8').toString('base64')]);
  let lines = logLines();
  assert.strictEqual(lines.length, 1, out);
  const l = lines[0];
  assert.deepStrictEqual(Object.keys(l), ['id', 'at', 'to', 'text', 'from'], `줄 형식 {id,at,to,text,from}\n${JSON.stringify(l)}`);
  assert.ok(/^\d{8}-\d{6}-[0-9a-f]{4}$/.test(l.id) && l.to === 'AB-pm' && l.from === 'voice' && !isNaN(Date.parse(l.at)), JSON.stringify(l));
  assert.strictEqual(l.text, ko, 'b64 한글·특수문자 왕복');
  assert.strictEqual(fs.readFileSync(path.join(inbox, 'requests', `${l.id}.txt`), 'utf8'), ko, '본문 파일(BOM 없는 UTF-8)');
  assert.ok(out.includes(ko) && !/BG /.test(out), `UTF-8로 출력, 쉬는 pm은 다시 띄우지 않음\n${out}`);

  // 2. 따옴표 없이 낱말이 나뉘어 와도 이어 붙임, 로그는 덧붙임
  out = ps(['ask', 'fix', 'login', 'page']);
  lines = logLines();
  assert.ok(lines.length === 2 && lines[1].text === 'fix login page' && lines[1].id !== l.id, `${out}\n${JSON.stringify(lines)}`);

  // 3. 빈 글·깨진 b64는 거부(줄을 남기지 않음)
  out = ps(['ask']);
  assert.ok(/요청 글이 비었습니다/.test(out) && logLines().length === 2, out);
  out = ps(['ask', '-b64', '!!!']);
  assert.ok(/-b64 글을 풀지 못했습니다/.test(out) && logLines().length === 2, out);

  // 4. pm이 실행 중이 아님(멈춤·다른 프로젝트의 같은 이름): 요청을 남기고 start-pm latest로 띄움
  write([
    { id: 'pm0', name: 'AB-pm', kind: 'background', state: 'stopped', startedAt: 1, sessionId: 's0' },
    { id: 'pmx', name: 'AB-pm', kind: 'background', status: 'idle', pid: 12, startedAt: 2, sessionId: 'sx', cwd: path.join(tmp, 'other') },
  ]);
  out = ps(['ask', 'hello']);
  assert.ok(logLines().length === 3 && /실행 중이 아니라 띄웁니다/.test(out) && /BG .*--agent AB-pm --name AB-pm/.test(out), `pm이 없으면 start-pm\n${out}`);

  // 5. voice: 없으면 안내, 있으면 UTF-8 그대로
  out = ps(['voice']);
  assert.ok(/아직 소리용 보고가 없습니다/.test(out), out);
  const reports = path.join(home, '.claude', 'wy-ops-reports', 'abns');
  fs.mkdirSync(reports, { recursive: true });
  fs.writeFileSync(path.join(reports, 'voice-latest.txt'), '오늘 로그인 화면 글씨를 키웠고, 손 필요는 없습니다.\n');
  out = ps(['voice']);
  assert.strictEqual(out.trim(), '오늘 로그인 화면 글씨를 키웠고, 손 필요는 없습니다.', out);
  // 남는 인수는 ask만 받는다. 다른 명령은 예전처럼 오류(조용히 버리지 않음)
  out = ps(['voice', 'r', 'p', 'extra']); // Role·Prompt 자리 뒤에 남는 인수
  assert.ok(/RuntimeException/.test(out) && /: extra/.test(out) && !out.includes('오늘 로그인'), out); // throw 글은 콘솔 코드 페이지로 나와 한글 대신 오류 종류로 본다

  // 6. namespace가 없거나 알맞지 않으면 승인 폴더(approvalStore rootFor)처럼 바탕 폴더 바로 아래
  write([{ id: 'pm1', name: 'AB-pm', kind: 'background', status: 'idle', pid: 11, startedAt: 1, sessionId: 's1' }]);
  const cfg = path.join(repo, '.claude', 'wy-ops.json');
  for (const approvals of [undefined, { namespace: '../x' }]) {
    fs.writeFileSync(cfg, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfg, 'utf8')), approvals }));
    const base = path.join(home, '.claude', 'wy-ops-inbox', 'requests.log');
    fs.rmSync(base, { force: true });
    out = ps(['ask', 'base']);
    assert.ok(fs.existsSync(base) && JSON.parse(fs.readFileSync(base, 'utf8').trim()).text === 'base', `namespace ${JSON.stringify(approvals)}: 바탕 폴더\n${out}`);
    fs.writeFileSync(path.join(home, '.claude', 'wy-ops-reports', 'voice-latest.txt'), 'base voice');
    assert.strictEqual(ps(['voice']).trim(), 'base voice');
  }

  console.log('sessionAsk.test.js: ok');
} finally {
  rmTree(tmp);
}
