// 배포 관문(AUTO A2 H7, D-49): 세션이 사람 손 없이 패키지 저장소를 배포한다. install.ps1 gate가 부른다.
//   순서: 메모리 확인 → 전체 시험(HEAD 사본) → 직전 설치본 기록(rollback --list) → doctor 기준(배포 전) → deploy → gen → setup --yes → doctor(배포 뒤)
//   deploy·gen·setup·doctor 중 하나라도 실패하거나 doctor에 새 FAIL이 생기면 기록한 직전 설치본으로 rollback한다.
//   rollback 뒤에는 gen·setup을 다시 돌리지 않는다(E9: 옛 생성물·옛 훅 등록이 돌아온다). 바뀐 생성물은 커밋 담당이 revert한다.
//   gen·setup은 패키지 저장소에만 한다. --also로 준 다른 프로젝트(아직 전환하지 않은 프로젝트 등)는 doctor만 본다(D-50).
//   결과는 태스크 끝 보고용 JSON(~/.claude/wy-ops-reports/gate-<시각>.json, --out으로 바꿈)으로 남긴다.
// 시험은 exec(명령 실행)·dir(설치본 폴더)·free(여유 메모리)를 바꿔 넣는다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const deploy = require('./deploy');
const { rmTree } = require('./fsx');
const { LOCAL_SKIPPED } = require('./extensionTargets');

// 사람 없이 도므로 걸린 명령이 관문을 영영 붙잡지 않게 시간 제한(넘으면 실패로)
//   출력은 파이프가 아니라 파일로 받는다: Windows는 시간이 넘으면 직접 띄운 프로세스만 죽이고, 손자 프로세스(시험의 node 등)가 파이프를 쥐고 있으면 spawnSync가 돌아오지 않는다
const TIMEOUT_MS = 30 * 60 * 1000;

function defaultExec(cmd, args, opts = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wy-gate-out-'));
  const out = path.join(tmp, 'out');
  const err = path.join(tmp, 'err');
  const fds = [fs.openSync(out, 'w'), fs.openSync(err, 'w')];
  let r;
  try {
    r = spawnSync(cmd, args, { windowsHide: true, timeout: TIMEOUT_MS, ...opts, stdio: ['ignore', ...fds] });
  } finally {
    fds.forEach((fd) => fs.closeSync(fd));
  }
  const read = (p) => fs.readFileSync(p, 'utf8');
  const res = { status: r.error ? null : r.status, stdout: read(out), stderr: read(err) + (r.error ? r.error.message : '') };
  rmTree(tmp);
  return res;
}

const freeMB = () => (process.env.WY_OPS_FREE_MB ? Number(process.env.WY_OPS_FREE_MB) : Math.round(os.freemem() / 1048576));
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const tail = (s, n = 15) => String(s || '').trim().split(/\r?\n/).slice(-n).join('\n');

// 시험 출력에서 통과를 알리는 줄 수(시험 명령은 프로젝트마다 달라 정확한 개수 대신 '통과·ok·pass' 줄을 센다)
const passLines = (s) => String(s || '').split(/\r?\n/).filter((l) => /통과|\bok\b|\bpass/i.test(l)).length;

// doctor --json 출력에서 FAIL 점검 [{ id, message }](제목은 '훅 5종'처럼 버전마다 바뀔 수 있어 비교는 id로). 읽지 못하면 null
function doctorFails(stdout) {
  try {
    const res = JSON.parse(stdout.slice(stdout.indexOf('[')));
    // 옛 doctor는 id가 없을 수 있다: 제목으로
    return res.filter((r) => r.level === 'fail').map((r) => ({ id: r.id || r.title, message: [r.title, r.detail].filter(Boolean).join(' — ').split('\n')[0] }));
  } catch {
    return null;
  }
}

function runGate({ repo, installJs, also = [], dir = deploy.toolsDir(), exec = defaultExec, free = freeMB, say = () => {}, now = () => new Date() } = {}) {
  const report = { kind: 'wy-ops-gate', startedAt: now().toISOString(), repo, also, commit: null, previous: null, result: null, steps: [], doctor: {}, notes: [] };
  const step = (name, ok, detail) => {
    report.steps.push({ name, ok, detail: detail || '' });
    say(`${ok ? '  ok ' : 'FAIL '} ${name}${detail ? ` — ${detail.split('\n')[0]}` : ''}`);
    return ok;
  };
  const done = (result) => {
    report.result = result;
    if (report.installed) report.installed = deploy.list(dir); // 배포·rollback 뒤 상태로
    report.finishedAt = now().toISOString();
    return report;
  };
  const node = (js, args) => exec(process.execPath, [js, ...args], { cwd: repo });
  const curJs = () => {
    const js = path.join(dir, 'current', 'lib', 'install.js');
    return fs.existsSync(js) ? js : installJs;
  };
  const doctorAll = (js) => {
    const out = {};
    for (const p of [repo, ...also]) out[p] = doctorFails(node(js, ['doctor', '--json', '--project', p]).stdout);
    return out;
  };
  let ops = {};
  try {
    ops = JSON.parse(fs.readFileSync(path.join(repo, '.claude', 'wy-ops.json'), 'utf8'));
  } catch {
    // 아래 시험 명령 없음으로
  }

  // 0. 메모리
  const block = ops.memory && ops.memory.blockFreeMB != null ? ops.memory.blockFreeMB : 500;
  const mb = free();
  if (!step('메모리', !(mb < block), `여유 ${mb}MB / 기준 ${block}MB`)) {
    report.notes.push('여유 메모리가 기준보다 적어 시작하지 않았습니다. 대기열 뒤로 미루고 나중에 다시 실행하세요.');
    return done('deferred');
  }

  // 1. 전체 시험: deploy가 HEAD를 꺼내므로 시험도 HEAD 사본에서(작업 트리의 커밋 안 된 변경이 섞이지 않게)
  report.commit = exec('git', ['-C', repo, 'rev-parse', '--short', 'HEAD']).stdout.trim();
  const test = ops.verify && ops.verify.test;
  const cmds = typeof test === 'string' ? [['.', test]] : test && typeof test === 'object' ? Object.entries(test) : [];
  if (!cmds.length) {
    step('전체 시험', false, '.claude/wy-ops.json에 verify.test가 없습니다');
    return done('not-deployed');
  }
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), `wy-gate-${report.commit}-`));
  try {
    const tar = `${copy}.tar`;
    const a = exec('git', ['-C', repo, 'archive', '--format=tar', '-o', tar, 'HEAD']);
    // Git Bash의 GNU tar는 C:\…를 원격 주소로 읽으므로 Windows 내장 tar(bsdtar)를 부른다
    const tarExe = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    const x = a.status === 0 ? exec(tarExe, ['-xf', tar, '-C', copy]) : a;
    fs.rmSync(tar, { force: true });
    if (!step('HEAD 사본', x.status === 0, x.status === 0 ? copy : tail(x.stderr || x.stdout))) return done('not-deployed');
    for (const [d, c] of cmds) {
      const r = exec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', c], { cwd: path.join(copy, d) });
      if (!step(`전체 시험${d === '.' ? '' : ` (${d})`}`, r.status === 0, r.status === 0 ? `HEAD ${report.commit} 사본 · 통과 줄 ${passLines(r.stdout)}개` : tail(r.stdout + r.stderr))) return done('not-deployed');
    }
  } finally {
    rmTree(copy);
  }

  // 2. 직전 설치본(되돌릴 곳)
  report.previous = deploy.currentTarget(dir);
  report.installed = deploy.list(dir);
  step('직전 설치본', true, report.previous || '없음(첫 배포)');

  // 3. doctor 기준(배포 전, 지금 설치본 코드로)
  report.doctor.before = doctorAll(curJs());

  // 4~7. deploy → gen → setup → doctor. 실패하면 rollback
  const fail = (why) => {
    report.failed = why;
    const prev = report.previous;
    if (!prev || path.isAbsolute(prev)) {
      step('rollback', false, prev ? `직전이 개발 연결(${prev})이라 이름으로 되돌릴 수 없습니다` : '되돌릴 직전 설치본이 없습니다');
      report.notes.push('사람이 확인해야 합니다: install.ps1 rollback --list');
      return done('rollback-failed');
    }
    const r = node(installJs, ['rollback', prev]);
    const ok = step('rollback', r.status === 0 && deploy.currentTarget(dir) === prev, r.status === 0 ? `current → ${prev}` : tail(r.stdout + r.stderr));
    report.doctor.afterRollback = doctorAll(curJs());
    report.notes.push('rollback 뒤 gen·setup은 다시 하지 않았습니다(E9). 이번에 바뀐 생성물(.claude/agents·skills)은 커밋 담당이 revert 커밋으로 되돌리고, settings.local.json은 setup이 남긴 .bak로 되돌립니다.');
    return done(ok ? 'rolled-back' : 'rollback-failed');
  };
  // deploy·setup이 로컬 확장 설치를 건너뛰었으면(code가 원격 창의 remote-cli, KI-10) notes에 한 번 남긴다
  const noteLocalSkip = (r) => {
    const line = String(r.stdout || '').split(/\r?\n/).find((l) => l.startsWith(LOCAL_SKIPPED));
    if (line && !report.notes.some((n) => n.startsWith(LOCAL_SKIPPED))) report.notes.push(line.trim());
  };
  const d = node(installJs, ['deploy']);
  noteLocalSkip(d);
  const got = deploy.readDeployed(path.join(dir, 'current')).commit;
  if (!step('deploy', d.status === 0 && got === report.commit, d.status === 0 ? `current ${deploy.currentTarget(dir)} (커밋 ${got})` : tail(d.stdout + d.stderr))) return fail('deploy');
  report.deployed = deploy.currentTarget(dir);
  // setup은 다시 배포하지 않는다(--no-redeploy): 그 사이 HEAD가 바뀌면 시험하지 않은 커밋이 깔린다
  for (const [name, args] of [['gen', ['gen', '--project', repo]], ['setup', ['setup', '--yes', '--no-redeploy', '--project', repo]]]) {
    const r = node(curJs(), args);
    noteLocalSkip(r);
    if (!step(name, r.status === 0, r.status === 0 ? `대상 ${repo}` : tail(r.stdout + r.stderr))) return fail(name);
  }
  report.doctor.after = doctorAll(curJs());
  const fresh = [];
  const unchecked = [];
  for (const p of [repo, ...also]) {
    const after = report.doctor.after[p];
    const before = report.doctor.before[p];
    if (after === null) fresh.push(`${p}: doctor 결과를 읽지 못함`);
    // 배포 전 기준을 못 읽었으면 있던 FAIL과 새 FAIL을 가를 수 없다: 되돌리지는 않되(옛 doctor가 깨졌으면 영영 배포 못 함) 결과를 deployed-unchecked로 올린다
    else if (before === null) {
      if (after.length) unchecked.push(`${p}: 배포 전 doctor를 읽지 못해 새 FAIL인지 모릅니다. 배포 뒤 FAIL: ${after.map((f) => `${f.id}(${f.message})`).join(', ')} — 확인하세요`);
    } else for (const f of after) if (!before.some((b) => b.id === f.id)) fresh.push(`${p}: ${f.id} — ${f.message}`);
  }
  if (!step('doctor', !fresh.length, fresh.length ? `새 FAIL ${fresh.length}개: ${fresh.join(' / ')}` : `${1 + also.length}개 저장소, 새 FAIL 없음`)) return fail('doctor');
  if (unchecked.length) {
    report.notes.push(...unchecked);
    return done('deployed-unchecked');
  }
  return done('deployed');
}

function writeReport(report, out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  return out;
}

const defaultOut = (home = os.homedir(), d = new Date()) => path.join(home, '.claude', 'wy-ops-reports', `gate-${stamp(d)}.json`);

module.exports = { runGate, writeReport, defaultOut, doctorFails, defaultExec };
