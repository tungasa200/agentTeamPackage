// session.ps1 attach <역할>·start-pm·pm-cmd: attach는 이름으로 실행 중인 백그라운드 세션 id를 찾아 claude attach(pm 역할도 됨), start-pm은 pm을 역할 파일(--agent)로 백그라운드로(D-36)
//   node test/sessionAttach.test.js   임시 저장소·가짜 claude(PATH 앞에 둔 claude.cmd)만. 실제 세션은 건드리지 않음
//   WY_OPS_DAEMON_LOCK·WY_OPS_DAEMON_TASK·WY_OPS_DAEMON_NAME(node.exe): daemon 점검이 실제 ~/.claude/daemon.lock·로그온 작업 대신 임시 파일·없는 작업 이름을 본다
//   WY_OPS_FREE_MB: 메모리 관문(D-39)이 실제 여유 메모리 대신 이 값을 본다(기본 99999, 관문 시험만 낮춤)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { rmTree } = require('../lib/fsx');

const PKG = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wy-attach-'));
try {
  const scripts = path.join(tmp, 'repo', '.claude', 'skills', 'pm-ops', 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  fs.copyFileSync(path.join(PKG, 'templates', 'pm-ops', 'scripts', 'session.ps1'), path.join(scripts, 'session.ps1'));
  fs.writeFileSync(path.join(tmp, 'repo', '.claude', 'wy-ops.json'), JSON.stringify({
    rolePrefix: 'AB-', pmRole: 'AB-pm', commitRole: 'AB-commit',
    roles: [{ name: 'AB-commit', agent: true }, { name: 'AB-pm', agent: false }, { name: 'AB-qa', agent: true }],
    worktree: { enabled: false }, // 임시 저장소는 git이 아님. worktree는 sessionWorktree.test.js가 본다
  })); // pm agent:false는 D-36 전 설치 모양(뒤에서 agent:true인 새 설치 모양도 본다)
  // 가짜 claude: agents --json --all이면 목록, attach면 받은 id를 출력
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const agents = path.join(tmp, 'agents.json');
  fs.writeFileSync(path.join(bin, 'claude.cmd'), [
    '@echo off',
    `if "%1"=="agents" type "${agents}" & exit /b 0`,
    'if "%1"=="attach" echo ATTACH %2 & exit /b 0',
    'if "%1"=="stop" echo STOP %2 & exit /b 0',
    'if "%1"=="rm" echo RM %2 & exit /b 0',
    'if "%1"=="--bg" if defined FAKE_BG_FAIL echo BGFAIL %* & exit /b 1',
    'if "%1"=="--bg" echo BG %* & exit /b 0',
    'echo UNEXPECTED %* & exit /b 1',
  ].join('\r\n'));
  // npm 설치처럼 claude.ps1도 함께 둔다. PowerShell은 .ps1을 먼저 잡지만 기본 실행 정책(Restricted)에서 막히므로 session.ps1은 .cmd를 불러야 한다
  fs.writeFileSync(path.join(bin, 'claude.ps1'), "Write-Output 'PS1CALLED'; exit 1\r\n");
  // daemon.lock 대신: 살아 있는 이 node 프로세스의 pid(그래서 로그온 작업을 시작하려 하지 않음)
  const lock = path.join(tmp, 'daemon.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
  const ps = (args, env = {}) => {
    const cmd = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; & '${path.join(scripts, 'session.ps1')}' ${args.join(' ')}`;
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], {
      encoding: 'utf8', windowsHide: true, timeout: 60000,
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, WY_OPS_DAEMON_LOCK: lock, WY_OPS_DAEMON_TASK: 'wy-ops-test-no-such-task', WY_OPS_DAEMON_NAME: path.basename(process.execPath), WY_OPS_FREE_MB: '99999', WY_OPS_MEM_WAIT_SEC: '0', WY_OPS_RETRY_SEC: '0', ...env },
    });
    return (r.stdout || '') + (r.stderr || '');
  };
  // 세션은 이 저장소에서 띄운 것으로(cwd). 이름 접두사·작업 폴더가 다른 세션은 따로 시험(MP-01)
  const repoDir = path.join(tmp, 'repo');
  const write = (list) => fs.writeFileSync(agents, JSON.stringify(list.map((x) => ({ cwd: repoDir, ...x }))));

  // MP-01: 이 프로젝트 세션만(이름 접두사 AND 작업 폴더가 저장소이거나 그 아래, 대소문자·슬래시 무시)
  write([
    { id: 'mine1', name: 'AB-qa', kind: 'background', state: 'done', status: 'idle', pid: 11, startedAt: 1, sessionId: 's1' },
    { id: 'mine2', name: 'ab-commit', kind: 'background', state: 'done', startedAt: 1, sessionId: 's2', cwd: path.join(repoDir, '.claude', 'worktrees', 'x').replace(/\\/g, '/').toUpperCase() },
    { id: 'other1', name: 'WY-pm', kind: 'background', state: 'done', status: 'idle', pid: 12, startedAt: 1, sessionId: 's3' },
    { id: 'other2', name: 'AB-pm', kind: 'background', state: 'done', status: 'idle', pid: 13, startedAt: 9, sessionId: 's4', cwd: path.join(tmp, 'repo2') },
    { id: 'other3', name: 'AB-dev', kind: 'background', state: 'done', startedAt: 1, sessionId: 's5', cwd: repoDir + '-copy' },
  ]);
  let out = ps(['list']);
  assert.ok(/mine1/.test(out) && /mine2/.test(out) && !/PS1CALLED/.test(out), `이 프로젝트 세션은 보임(claude.ps1이 아니라 claude.cmd로)\n${out}`);
  assert.ok(!/other1|other2|other3/.test(out), `다른 접두사·다른 폴더(이름이 같거나 앞부분만 같은 폴더도)는 안 보임\n${out}`);
  out = ps(['attach', 'AB-pm']);
  assert.ok(/실행 중이 아닙니다/.test(out) && !/ATTACH/.test(out), `다른 프로젝트의 같은 이름 세션에 붙지 않음\n${out}`);
  out = ps(['health']);
  assert.ok(/AB-pm\s+없음/.test(out) && /AB-qa\s+idle/.test(out), `health도 이 프로젝트만\n${out}`);

  write([
    { id: 'old1', name: 'AB-pm', kind: 'background', state: 'stopped', startedAt: 1, sessionId: 'a' },
    { id: 'new2', name: 'AB-pm', kind: 'background', state: 'running', status: 'busy', pid: 102, startedAt: 2, sessionId: 'b' },
    { id: 'ide3', name: 'AB-qa', kind: 'interactive', status: 'idle', pid: 103, startedAt: 3, sessionId: 'c' },
  ]);
  // list: 같은 이름이 둘이어도 멈춘 항목(pid 없음, pm 교체 직후 이전 pm)은 중복으로 세지 않음
  out = ps(['list']);
  assert.ok(/old1/.test(out) && /new2/.test(out) && !/중복 실행/.test(out), `멈춘 이전 pm은 중복 아님\n${out}`);
  out = ps(['attach', 'AB-pm']);
  assert.ok(/ATTACH new2/.test(out), `pm 역할도 이름으로 최신 백그라운드 세션에 붙음\n${out}`);
  out = ps(['attach', 'AB-qa']);
  assert.ok(/AB-qa 백그라운드 세션이 실행 중이 아닙니다/.test(out) && !/ATTACH/.test(out), `백그라운드가 아니면 붙지 않음\n${out}`);
  write([{ id: 'x1', name: 'AB-commit', kind: 'background', state: 'done', startedAt: 1, sessionId: 'd' }]);
  out = ps(['attach', 'AB-commit']);
  assert.ok(/실행 중이 아닙니다. 먼저: session.ps1 start AB-commit/.test(out), `멈춘 세션\n${out}`);
  out = ps(['attach', 'WY-pm']);
  assert.ok(/역할 이름이 아닙니다: WY-pm/.test(out), `설정에 없는 이름\n${out}`);
  for (const c of ['start', 'rotate', 'prep']) {
    out = ps([c, 'AB-pm']);
    assert.ok(/AB-pm 은 start-pm을 쓰세요/.test(out) && !/BG /.test(out), `pm은 ${c} 대신 start-pm\n${out}`);
  }

  // 살아 있음은 pid로 본다: 턴을 마치고 쉬는 백그라운드 세션도 state=done을 내지만 pid·status가 있다(2026-10-10 stop 회귀)
  write([
    { id: 'q1', name: 'AB-qa', kind: 'background', state: 'done', status: 'idle', pid: 201, startedAt: 2, sessionId: 'g' },
    { id: 'c1', name: 'AB-commit', kind: 'background', state: 'blocked', status: 'idle', pid: 202, startedAt: 2, sessionId: 'h' },
  ]);
  out = ps(['stop', 'AB-qa']);
  assert.ok(/STOP q1/.test(out) && !/실행 중이 아닙니다/.test(out), `쉬는 세션(state=done, pid 있음)도 멈춤\n${out}`);
  out = ps(['attach', 'AB-commit']);
  assert.ok(/ATTACH c1/.test(out), `state=blocked, pid 있음은 살아 있음\n${out}`);
  out = ps(['start', 'AB-qa']);
  assert.ok(/이미 실행 중입니다\(q1\)/.test(out) && !/BG /.test(out), `쉬는 세션을 다시 띄우지 않음\n${out}`);
  out = ps(['health']);
  assert.ok(/AB-qa\s+idle/.test(out), `health는 살아 있으면 status\n${out}`);
  assert.ok(/AB-pm\s+없음/.test(out) && out.indexOf('AB-pm') < out.indexOf('AB-commit'), `health에 pm 줄(맨 위)\n${out}`);
  // pm 멈춤(0.10.0, 세션 현황 [멈춤]): 이름으로 최신 백그라운드 pm
  // 실행 중(pid 있음) 같은 이름이 둘이면 list가 '중복 실행'
  write([
    { id: 'p1', name: 'AB-pm', kind: 'background', status: 'busy', pid: 201, startedAt: 1, sessionId: 'p1' },
    { id: 'p2', name: 'AB-pm', kind: 'background', status: 'idle', pid: 202, startedAt: 2, sessionId: 'p2' },
  ]);
  out = ps(['list']);
  assert.ok(/중복 실행: AB-pm \(p1, p2\)/.test(out), `실행 중 둘이면 중복\n${out}`);
  write([{ id: 'pm7', name: 'AB-pm', kind: 'background', state: 'done', status: 'idle', pid: 207, startedAt: 2, sessionId: 'p7' }]);
  out = ps(['stop', 'AB-pm']);
  assert.ok(/STOP pm7/.test(out), `pm도 stop\n${out}`);
  out = ps(['health']);
  assert.ok(/AB-pm\s+idle/.test(out), `health pm 상태\n${out}`);
  // pid가 없으면 state가 무엇이든 멈춘 것
  write([{ id: 'q2', name: 'AB-qa', kind: 'background', state: 'working', startedAt: 1, sessionId: 'i' }]);
  out = ps(['stop', 'AB-qa']);
  assert.ok(/실행 중이 아닙니다/.test(out) && !/STOP/.test(out), `pid 없으면 멈춘 것\n${out}`);

  // start-pm(D-36): 역할 파일(.claude/agents/<pm>.md)이 없으면 gen 먼저로 멈춤
  const handoff = path.join(tmp, '2026-10-10-AB-pm-session.tmp');
  fs.writeFileSync(handoff, 'x');
  const hp = handoff.replace(/\\/g, '/');
  write([{ id: 'ide1', name: 'AB-pm', kind: 'interactive', status: 'idle', pid: 101, startedAt: 1, sessionId: 'e' }]);
  out = ps(['start-pm', `'${handoff}'`]);
  assert.ok(/역할 파일\(\.claude\/agents\/AB-pm\.md\)이 없습니다/.test(out) && /install\.ps1 gen/.test(out) && !/BG /.test(out), `역할 파일 없으면 멈춤\n${out}`);
  fs.mkdirSync(path.join(repoDir, '.claude', 'agents'));
  fs.writeFileSync(path.join(repoDir, '.claude', 'agents', 'AB-pm.md'), '---\nname: AB-pm\n---\n');
  // 백그라운드 pm이 없으면 --agent <pm>으로 --bg, 시작 지시는 인수인계 경로 한 줄(시작 규칙은 역할 파일에)
  out = ps(['start-pm', `'${handoff}'`]);
  assert.ok(out.includes(`BG --bg --agent AB-pm --name AB-pm "[AB-pm 시작] 인수인계: ${hp}`), `pm은 --agent로 --bg, 인수인계 한 줄\n${out}`);
  // N6: 사용자가 보는 대화형 pm은 새 pm이 멈추지 않는다(첫 지시에 넣지 않음). 창을 닫으라는 안내만
  assert.ok(out.includes(`인수인계: ${hp}"`) && !/이전 pm:|기다리세요/.test(out), `대화형 pm은 새 pm 첫 지시에 없음\n${out}`);
  assert.ok(/대화형 AB-pm\(ide1, interactive\)도 실행 중입니다.*창을 닫으세요/.test(out), `대화형 pm 안내\n${out}`);
  out = ps(['start-pm']);
  assert.ok(out.includes('BG --bg --agent AB-pm --name AB-pm "[AB-pm 시작] 인수인계 없음"'), `인수인계 없이\n${out}`);
  // start-pm latest(0.10.0): 가장 최근 pm 인수인계(USERPROFILE의 .claude/session-data), 없으면 인수인계 없이
  const home = path.join(tmp, 'home');
  const sd = path.join(home, '.claude', 'session-data');
  fs.mkdirSync(sd, { recursive: true });
  out = ps(['start-pm', 'latest'], { USERPROFILE: home });
  assert.ok(/인수인계: 없음/.test(out) && /BG --bg --agent AB-pm --name AB-pm /.test(out) && /인수인계 없음"/.test(out), `latest, 인수인계 없음\n${out}`);
  const older = path.join(sd, '2026-10-09-AB-pm-session.tmp');
  const newer = path.join(sd, '2026-10-10-AB-pm-2-session.tmp');
  fs.writeFileSync(older, 'x');
  fs.writeFileSync(newer, 'x');
  fs.writeFileSync(path.join(sd, '2026-10-11-AB-qa-session.tmp'), 'x');
  fs.utimesSync(older, new Date(2026, 9, 9), new Date(2026, 9, 9));
  out = ps(['start-pm', 'latest'], { USERPROFILE: home });
  assert.ok(out.includes(`인수인계: ${newer.replace(/\\/g, '/')}`), `latest는 가장 최근 pm 인수인계(다른 역할 제외)\n${out}`);
  out = ps(['start-pm', `'${path.join(tmp, 'none-such.tmp')}'`]);
  assert.ok(/인수인계 파일이 없습니다/.test(out) && !/BG /.test(out), `없는 경로는 거부\n${out}`);
  // 이미 백그라운드 pm이 돌면 거부, -Force면 띄우고 이전 것을 멈추라고 알림
  write([{ id: 'bg9', name: 'AB-pm', kind: 'background', state: 'blocked', status: 'idle', pid: 105, startedAt: 5, sessionId: 'f' }]);
  out = ps(['start-pm', `'${handoff}'`]);
  assert.ok(/이미 실행 중입니다\(bg9\)/.test(out) && !/BG /.test(out), `실행 중이면 거부\n${out}`);
  out = ps(['start-pm', `'${handoff}'`, '-Force']);
  assert.ok(/BG --bg --agent AB-pm --name AB-pm /.test(out) && /이전 pm: bg9 — .*claude.cmd stop bg9"/.test(out) && /이전 AB-pm\(bg9\)은 멈추지 말고 기다리세요/.test(out), `-Force: 띄우고 새 pm이 이전 pm을 멈추게\n${out}`);
  write([{ id: 'bg9', name: 'AB-pm', kind: 'background', status: 'idle', pid: 105, startedAt: 5, sessionId: 'f' }, { id: 'bg8', name: 'AB-pm', kind: 'background', status: 'idle', pid: 104, startedAt: 4, sessionId: 'e' }]);
  out = ps(['start-pm', 'none', '-Force']);
  assert.ok(out.includes('"[AB-pm 시작] 인수인계 없음 · 이전 pm: bg9, bg8 — session.ps1 list로 자기 시작을 확인한 뒤 claude.cmd stop bg9, claude.cmd stop bg8"'), `이전 pm 둘·인수인계 none\n${out}`);
  write([]);
  out = ps(['start-pm']);
  assert.ok(/인수인계 없음"/.test(out) && !/이전 pm/.test(out), `이전 pm 없으면 붙이지 않음\n${out}`);

  // claude --bg가 실패(종료 코드≠0)하면 성공 문구 없이 실패를 알린다(0.8.2). rotate는 이전 세션을 이미 지웠다고 이어 띄우는 명령까지
  const fail = { FAKE_BG_FAIL: '1' };
  write([{ id: 'q5', name: 'AB-qa', kind: 'background', state: 'blocked', status: 'idle', pid: 301, startedAt: 1, sessionId: 'sid-q5' }]);
  out = ps(['rotate', 'AB-qa', 'none'], fail);
  assert.ok(/BGFAIL --bg --agent AB-qa/.test(out), `rotate: (멈추고 지운 뒤) 띄우기 시도\n${out}`);
  // N10: 시작 실패는 한 번 다시 시도한다
  assert.strictEqual((out.match(/BGFAIL /g) || []).length, 2, `두 번 시도\n${out}`);
  assert.ok(/한 번 다시 시도합니다/.test(out) && /두 번 시도/.test(out), `다시 시도 안내\n${out}`);
  assert.ok(/백그라운드 시작 실패\(종료 코드 1\)/.test(out) && /이미 멈추고 목록에서 지웠습니다/.test(out) && out.includes('claude.cmd --bg --resume sid-q5 --name AB-qa'), `rotate 실패 안내\n${out}`);
  assert.ok(!/세션을 교체했습니다/.test(out), `실패면 성공 문구 없음\n${out}`);
  out = ps(['rotate', 'AB-qa', 'none']);
  assert.ok(/BG --bg --agent AB-qa/.test(out) && /세션을 교체했습니다/.test(out), `성공이면 그대로\n${out}`);
  write([]);
  out = ps(['start-pm'], fail);
  assert.ok(/백그라운드 시작 실패/.test(out) && !/백그라운드 AB-pm 을 띄웠습니다/.test(out), `start-pm 실패\n${out}`);
  out = ps(['start', 'AB-qa', "'일'"], fail);
  assert.ok(/백그라운드 시작 실패/.test(out) && !/새 세션으로 띄웠습니다/.test(out), `start 실패\n${out}`);
  out = ps(['adopt', 'AB-qa', 'sid-x'], fail);
  assert.ok(/백그라운드 시작 실패/.test(out) && !/옮겼습니다\. 답을 마치면/.test(out), `adopt 실패\n${out}`);
  // daemon 점검(D-167): daemon이 바탕화면이 아닌 로그온(ssh 등)이면 경고만 하고 띄운다. daemon이 없고 로그온 작업도 없으면 그냥 띄운다
  const lt = spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimAssociatedInstance -InputObject (Get-CimInstance Win32_Process -Filter 'ProcessId=${process.pid}') -ResultClassName Win32_LogonSession).LogonType`], { encoding: 'utf8', windowsHide: true }).stdout.trim();
  out = ps(['start-pm']);
  assert.ok(/BG --bg --agent AB-pm --name AB-pm /.test(out), `띄움\n${out}`);
  assert.strictEqual(/바탕화면이 아닌 로그온\(유형 \d+/.test(out), !['2', '10', '11'].includes(lt), `로그온 유형 ${lt}에 맞는 경고\n${out}`);
  if (!['2', '10', '11'].includes(lt)) assert.ok(out.includes('claude daemon stop --any') && out.includes('Start-ScheduledTask wy-ops-test-no-such-task'), `옮기는 방법 안내\n${out}`);
  // lock의 pid를 claude가 아닌 프로그램이 쓰고 있으면(pid 재사용) daemon 없음으로 보고 경고하지 않는다
  out = ps(['start-pm'], { WY_OPS_DAEMON_NAME: 'claude.exe' });
  assert.ok(/BG --bg --agent AB-pm --name AB-pm /.test(out) && !/바탕화면이 아닌 로그온/.test(out), `pid 재사용은 daemon 없음\n${out}`);
  out = ps(['start-pm'], { WY_OPS_DAEMON_LOCK: path.join(tmp, 'none.lock') });
  assert.ok(/BG --bg --agent AB-pm --name AB-pm /.test(out) && !/로그온 작업/.test(out), `daemon·작업 없음\n${out}`);

  // pm-cmd: 원격 운용 순서(start-pm -Force → 이전 pm 종료 → attach)
  out = ps(['pm-cmd', `'${handoff}'`]);
  assert.ok(out.includes(`start-pm '${hp}' -Force`) && /attach AB-pm/.test(out) && /claude.cmd stop <id>/.test(out) && !/대화형|claude.cmd (?!stop)/.test(out), `pm-cmd 안내(대화형 잔재 없음, D-36)\n${out}`);

  // D-36 뒤 새 설치: pm이 agent:true라 역할 목록에 들어가도 health에 pm 줄은 하나, start·rotate·prep은 start-pm으로
  fs.writeFileSync(path.join(repoDir, '.claude', 'wy-ops.json'), JSON.stringify({
    rolePrefix: 'AB-', pmRole: 'AB-pm', commitRole: 'AB-commit', worktree: { enabled: false },
    roles: [{ name: 'AB-commit', agent: true }, { name: 'AB-pm', agent: true }, { name: 'AB-qa', agent: true }],
  }));
  write([]);
  out = ps(['health']);
  assert.strictEqual((out.match(/AB-pm/g) || []).length, 1, `health에 pm 줄 하나\n${out}`);
  out = ps(['start', 'AB-pm']); // 막는 조건은 agent 값을 보지 않는다(rotate·prep은 위에서 확인)
  assert.ok(/AB-pm 은 start-pm을 쓰세요/.test(out) && !/BG /.test(out), `새 설치도 pm은 start 대신 start-pm\n${out}`);

  // 메모리 관문(D-39): 세션을 띄우는 명령은 여유 메모리가 memory.blockFreeMB(기본 500) 미만이면 띄우지 않는다. -Force로 넘김
  const low = { WY_OPS_FREE_MB: '120' };
  const refused = (o) => /여유 메모리 120MB가 기준 500MB\(memory\.blockFreeMB\)보다 적어/.test(o) && /-Force\(세션 교체 기준·실행 중인 pm 확인도 함께 넘김\)/.test(o) && !/BG |STOP |RM /.test(o);
  write([{ id: 'q8', name: 'AB-qa', kind: 'background', state: 'blocked', status: 'idle', pid: 401, startedAt: 1, sessionId: 'sid-q8' }]);
  out = ps(['rotate', 'AB-qa', 'none'], low);
  assert.ok(refused(out) && !/세션을 교체했습니다/.test(out) && !/다시 봅니다/.test(out), `rotate: 이전 세션을 멈추기 전에 거부\n${out}`);
  // N4: memory.waitSec 동안 다시 본다(시험은 1초)
  out = ps(['rotate', 'AB-qa', 'none'], { ...low, WY_OPS_MEM_WAIT_SEC: '1', WY_OPS_MEM_POLL_SEC: '1' });
  assert.ok(refused(out) && /1초 뒤 다시 봅니다\(최대 1초\)/.test(out) && /\(1초 기다림\)/.test(out), `기다린 뒤 거부\n${out}`);
  out = ps(['adopt', 'AB-qa', 'sid-x'], low);
  assert.ok(refused(out), `adopt\n${out}`);
  out = ps(['start-pm'], low);
  assert.ok(refused(out), `start-pm\n${out}`);
  write([{ id: 'q9', name: 'AB-qa', kind: 'background', state: 'done', startedAt: 1, sessionId: 'sid-q9' }]);
  out = ps(['prep', 'AB-qa'], low);
  assert.ok(refused(out), `prep(멈춘 세션 이어 띄우기)\n${out}`);
  write([{ id: 'q7', name: 'AB-qa', kind: 'background', state: 'working', status: 'busy', pid: 402, startedAt: 1, sessionId: 'sid-q7' }]);
  out = ps(['start', 'AB-qa', '지시'], low);
  assert.ok(/AB-qa 은 이미 실행 중입니다/.test(out) && !/여유 메모리/.test(out), `실행 중인 세션 start는 관문 건너뜀([pm 결정])\n${out}`);
  write([]);
  out = ps(['start', 'AB-qa'], low);
  assert.ok(refused(out), `start\n${out}`);
  out = ps(['start', 'AB-qa', '-Force'], low);
  assert.ok(/BG --bg --agent AB-qa/.test(out), `-Force는 관문을 넘김\n${out}`);
  out = ps(['list'], low);
  assert.ok(!/여유 메모리/.test(out), `띄우지 않는 명령은 보지 않음\n${out}`);
  const cfg = path.join(repoDir, '.claude', 'wy-ops.json');
  fs.writeFileSync(cfg, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfg, 'utf8')), memory: { blockFreeMB: 100 } }));
  out = ps(['start', 'AB-qa'], low);
  assert.ok(/BG --bg --agent AB-qa/.test(out) && !/여유 메모리/.test(out), `기준은 설정값\n${out}`);
  fs.writeFileSync(cfg, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfg, 'utf8')), memory: { blockFreeMB: 0 } }));
  out = ps(['start', 'AB-qa'], { WY_OPS_FREE_MB: '1' });
  assert.ok(/BG --bg --agent AB-qa/.test(out) && !/여유 메모리/.test(out), `blockFreeMB 0은 관문 끔(기본 500으로 돌아가지 않음)\n${out}`);

  // 지시문은 cmd.exe를 거치지 않는다: npm claude.cmd가 부르는 프로그램(여기서는 옛 꾸러미 모양 cli.js)을 직접 불러 줄바꿈·%·^가 그대로 간다
  {
    const bin2 = path.join(tmp, 'bin2');
    const pkg = path.join(bin2, 'node_modules', '@anthropic-ai', 'claude-code');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(bin2, 'claude.cmd'), ['@ECHO off', 'SETLOCAL', 'SET dp0=%~dp0', 'SET "_prog=node"', `"%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*`].join('\r\n'));
    fs.writeFileSync(path.join(pkg, 'cli.js'), `const a = process.argv.slice(2);
if (a[0] === 'agents') process.stdout.write(require('fs').readFileSync(${JSON.stringify(agents)}, 'utf8'));
else if (a[0] === '--bg') console.log('BGJSON ' + JSON.stringify(a));
else console.log(a[0].toUpperCase() + ' ' + (a[1] || ''));
`);
    const h3 = path.join(tmp, 'home3');
    const tdir = path.join(h3, '.claude', 'projects', repoDir.replace(/[^A-Za-z0-9]/g, '-'));
    fs.mkdirSync(tdir, { recursive: true });
    fs.writeFileSync(path.join(tdir, 'sid-q6.jsonl'), '{}\n');
    write([{ id: 'q6', name: 'AB-qa', kind: 'background', state: 'done', startedAt: 1, sessionId: 'sid-q6' }]);
    const multi = '"line1`nline2 100% %USERNAME% a^b ^x"';
    out = ps(['start', 'AB-qa', multi], { USERPROFILE: h3, PATH: bin2 + path.delimiter + process.env.PATH });
    const j = /BGJSON (.*)/.exec(out);
    assert.ok(j && JSON.parse(j[1]).includes('line1\nline2 100% %USERNAME% a^b ^x') && !/찾지 못해/.test(out), `지시문이 그대로 감\n${out}`);
    // 지금 npm 꾸러미 모양(bin\claude.exe 하나): 배열 하나짜리가 문자열로 풀리지 않음. 옛 모양의 IF EXIST "%dp0%\node.exe" 줄은 대상이 아님
    const src = fs.readFileSync(path.join(PKG, 'templates', 'pm-ops', 'scripts', 'session.ps1'), 'utf8');
    const fn = /^function Get-ClaudeBg\b[\s\S]*?^\}/m.exec(src)[0];
    const pick = (lines, files) => {
      const b = fs.mkdtempSync(path.join(tmp, 'shim-'));
      for (const f of files) { fs.mkdirSync(path.dirname(path.join(b, f)), { recursive: true }); fs.writeFileSync(path.join(b, f), ''); }
      fs.writeFileSync(path.join(b, 'claude.cmd'), lines.join('\r\n'));
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `$Claude = '${path.join(b, 'claude.cmd')}'\n${fn}\n$x = @(Get-ClaudeBg); "$($x.Count)|$($x -join '|')"`], { encoding: 'utf8', windowsHide: true });
      return r.stdout.trim().replace(b + '\\', '');
    };
    assert.strictEqual(pick(['@ECHO off', 'SETLOCAL', 'CALL :find_dp0', '"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*'], ['node_modules/@anthropic-ai/claude-code/bin/claude.exe']), '1|node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe');
    assert.strictEqual(pick(['IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ')', '"%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*'], ['node.exe', 'node_modules/@anthropic-ai/claude-code/cli.js']), '2|node|node_modules\\@anthropic-ai\\claude-code\\cli.js');
    // 부르는 프로그램을 못 찾는 .cmd(위의 가짜)는 그대로 부르되 바뀔 수 있다고 경고
    out = ps(['start', 'AB-qa', multi], { USERPROFILE: h3 });
    assert.ok(/BG --bg --resume sid-q6/.test(out) && /찾지 못해 \.cmd로 부릅니다/.test(out), `.cmd 그대로면 경고\n${out}`);

    // N5: 멈춘 세션 컨텍스트가 세션 교체 기준 이상이면 이어 띄우지 않고 rotate. 그 세션이 마지막으로 일한 뒤 저장한 인수인계만 쓴다
    const big = path.join(tdir, 'sid-big.jsonl');
    fs.writeFileSync(big, '{"type":"assistant","message":{"usage":{"input_tokens":5,"cache_read_input_tokens":150000}}}\n');
    fs.utimesSync(big, new Date(2026, 9, 20), new Date(2026, 9, 20));
    const sd3 = path.join(h3, '.claude', 'session-data');
    fs.mkdirSync(sd3, { recursive: true });
    const oldH = path.join(sd3, '2026-10-19-AB-qa-session.tmp');
    fs.writeFileSync(oldH, 'x');
    fs.utimesSync(oldH, new Date(2026, 9, 19), new Date(2026, 9, 19));
    const bigS = [{ id: 'qb', name: 'AB-qa', kind: 'background', state: 'done', startedAt: 1, sessionId: 'sid-big' }];
    write(bigS);
    out = ps(['start', 'AB-qa', "'일'"], { USERPROFILE: h3, PATH: bin2 + path.delimiter + process.env.PATH });
    let ba = (/BGJSON (.*)/.exec(out) || [])[1];
    assert.ok(/150k 토큰/.test(out) && /새 세션으로 교체합니다/.test(out) && /세션을 교체했습니다/.test(out) && /'시작' 회신을 받은 뒤/.test(out), `기준 이상이면 rotate\n${out}`);
    assert.ok(ba && JSON.parse(ba).includes('--agent') && !/wy-resume-session/.test(ba) && !/--resume/.test(ba), `옛 인수인계는 쓰지 않음(none)\n${out}`);
    const newH = path.join(sd3, '2026-10-21-AB-qa-session.tmp');
    // 인수인계 저장 뒤에도 회신·SendMessage가 대화 기록에 붙는다(마지막 기록이 더 새로움): 기록 파일이 생긴 뒤 저장했으면 쓴다
    fs.writeFileSync(newH, 'x');
    fs.utimesSync(big, new Date(Date.now() + 60000), new Date(Date.now() + 60000));
    write(bigS);
    out = ps(['start', 'AB-qa'], { USERPROFILE: h3, PATH: bin2 + path.delimiter + process.env.PATH });
    assert.ok(out.includes('/wy-resume-session ' + newH.replace(/\\/g, '/')), `그 뒤 저장한 인수인계로 rotate\n${out}`);
    write(bigS);
    out = ps(['start', 'AB-qa', "'일'", '-Force'], { USERPROFILE: h3, PATH: bin2 + path.delimiter + process.env.PATH });
    assert.ok(/"--resume","sid-big"/.test(out) && !/교체합니다/.test(out), `-Force면 이어 띄움\n${out}`);
    fs.rmSync(sd3, { recursive: true });

    // 권한 모드(2026-12-15): --bg는 settings의 defaultMode를 따르지 않으므로 settings.local.json → settings.json의 permissions.defaultMode를 --permission-mode로 넘긴다
    const env2 = { USERPROFILE: h3, PATH: bin2 + path.delimiter + process.env.PATH };
    const bgArgs = (o) => { const m = /BGJSON (.*)/.exec(o); return m ? JSON.parse(m[1]) : null; };
    const setJson = path.join(repoDir, '.claude', 'settings.json');
    const setLocal = path.join(repoDir, '.claude', 'settings.local.json');
    fs.writeFileSync(setJson, JSON.stringify({ permissions: { defaultMode: 'bypassPermissions', allow: [] } }));
    write([]);
    out = ps(['start-pm'], env2);
    assert.deepStrictEqual(bgArgs(out).slice(0, 5), ['--bg', '--permission-mode', 'bypassPermissions', '--agent', 'AB-pm'], `start-pm에 모드\n${out}`);
    out = ps(['rotate', 'AB-qa', 'none'], env2);
    assert.deepStrictEqual(bgArgs(out).slice(0, 5), ['--bg', '--permission-mode', 'bypassPermissions', '--agent', 'AB-qa'], `rotate(새 세션)에 모드\n${out}`);
    out = ps(['adopt', 'AB-qa', 'sid-x'], env2);
    assert.deepStrictEqual(bgArgs(out).slice(0, 4), ['--bg', '--permission-mode', 'bypassPermissions', '--resume'], `adopt에 모드\n${out}`);
    // 여러 줄 지시(공백 없는 줄 포함)도 이어 띄우기에서 줄바꿈 뒤가 잘리지 않음
    write([{ id: 'q6', name: 'AB-qa', kind: 'background', state: 'done', startedAt: 1, sessionId: 'sid-q6' }]);
    out = ps(['start', 'AB-qa', '"첫줄`n둘째`n셋째 줄"'], env2);
    let a = bgArgs(out);
    assert.ok(a && a[1] === '--permission-mode' && a[a.length - 1] === '첫줄\n둘째\n셋째 줄', `start(이어 띄우기)에 모드, 여러 줄 지시 그대로\n${out}`);
    // settings.local.json이 앞선다
    fs.writeFileSync(setLocal, JSON.stringify({ permissions: { defaultMode: 'acceptEdits' } }));
    out = ps(['start', 'AB-qa', "'일'"], env2);
    a = bgArgs(out);
    assert.ok(a && a[2] === 'acceptEdits', `settings.local.json 우선\n${out}`);
    // local에 모드가 없으면 settings.json
    fs.writeFileSync(setLocal, JSON.stringify({ permissions: { allow: [] } }));
    out = ps(['start', 'AB-qa', "'일'"], env2);
    assert.ok(bgArgs(out)[2] === 'bypassPermissions', `local에 없으면 settings.json\n${out}`);
    // rotate 실패 안내의 이어 띄우기 명령에도 모드
    write([{ id: 'q5', name: 'AB-qa', kind: 'background', state: 'blocked', status: 'idle', pid: 301, startedAt: 1, sessionId: 'sid-q5' }]);
    out = ps(['rotate', 'AB-qa', 'none'], fail);
    assert.ok(out.includes('claude.cmd --bg --permission-mode bypassPermissions --resume sid-q5'), `rotate 실패 안내에 모드\n${out}`);
    // 둘 다 모드가 없으면 넘기지 않음(다른 프로젝트는 그대로)
    fs.writeFileSync(setJson, JSON.stringify({ permissions: { allow: [] } }));
    write([]);
    out = ps(['start-pm'], env2);
    assert.ok(bgArgs(out) && !bgArgs(out).includes('--permission-mode'), `모드 없으면 안 넘김\n${out}`);
    fs.rmSync(setJson); fs.rmSync(setLocal);
  }

  // MP-02: 인수인계 파일 찾기는 **Worktree:** 머리말이 이 저장소(또는 그 아래 worktree)인 것만. 머리말 없는 옛 파일은 받음
  {
    const h2 = path.join(tmp, 'home2');
    const sd2 = path.join(h2, '.claude', 'session-data');
    fs.mkdirSync(sd2, { recursive: true });
    const note = (name, wt, day) => {
      const f = path.join(sd2, name);
      fs.writeFileSync(f, '# Session: x\n\n**Project:** repo\n' + (wt ? '**Worktree:** ' + wt + '\n' : '') + '**Topic:** t\n');
      fs.utimesSync(f, new Date(2026, 9, day), new Date(2026, 9, day));
      return f.replace(/\\/g, '/');
    };
    const mineWt = note('2026-10-12-AB-qa-session.tmp', path.join(repoDir, '.claude', 'worktrees', 'AB-qa').replace(/\\/g, '/').toUpperCase(), 12);
    note('2026-10-13-AB-qa-session.tmp', repoDir + '-copy', 13); // 이름 앞부분만 같은 다른 폴더
    note('2026-10-14-AB-qa-2-session.tmp', path.join(tmp, 'other-project'), 14);
    write([]);
    out = ps(['start', 'AB-qa'], { USERPROFILE: h2 });
    assert.ok(out.includes('/wy-resume-session ' + mineWt), `다른 프로젝트 파일은 건너뛰고 이 저장소 worktree 파일\n${out}`);
    const legacy = note('2026-10-15-AB-qa-session.tmp', null, 15);
    out = ps(['start', 'AB-qa'], { USERPROFILE: h2 });
    assert.ok(out.includes('/wy-resume-session ' + legacy), `머리말 없는 옛 파일은 받음\n${out}`);
    const pmMine = note('2026-10-12-AB-pm-session.tmp', "'" + repoDir + "'", 12);
    note('2026-10-14-AB-pm-session.tmp', path.join(tmp, 'other-project'), 14);
    out = ps(['start-pm', 'latest'], { USERPROFILE: h2 });
    assert.ok(out.includes('인수인계: ' + path.join(sd2, '2026-10-12-AB-pm-session.tmp')) && out.includes(pmMine), `start-pm latest도 같은 규칙(따옴표 친 경로)\n${out}`);
  }
} finally {
  rmTree(tmp);
}
console.log('sessionAttach.test.js 통과');
