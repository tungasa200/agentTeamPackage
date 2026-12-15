// 배포 관문(AUTO A2 H7, D-49): 세션이 사람 손 없이 패키지 저장소를 배포한다. install.ps1 gate가 부른다.
//   순서: 메모리 확인 → 전체 시험(HEAD 사본) → 직전 설치본 기록(rollback --list) → doctor 기준(배포 전) → deploy → gen → setup --yes → doctor(배포 뒤)
//   deploy·gen·setup·doctor 중 하나라도 실패하거나 doctor에 새 FAIL이 생기면 기록한 직전 설치본으로 rollback한다.
//   rollback 뒤에는 gen·setup을 다시 돌리지 않는다(E9: 옛 생성물·옛 훅 등록이 돌아온다). 바뀐 생성물은 커밋 담당이 revert한다.
//   gen·setup은 패키지 저장소에만 한다. --also로 준 다른 프로젝트(아직 전환하지 않은 프로젝트 등)는 doctor만 본다(D-50).
//   결과는 아침 보고용 JSON(~/.claude/wy-ops-reports/gate-<시각>.json, --out으로 바꿈)으로 남긴다.
// 시험은 exec(명령 실행)·dir(설치본 폴더)·free(여유 메모리)를 바꿔 넣는다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const deploy = require('./deploy');
const { rmTree } = require('./fsx');

function defaultExec(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...opts });
  return { status: r.error ? null : r.status, stdout: r.stdout || '', stderr: (r.stderr || '') + (r.error ? r.error.message : '') };
}

const freeMB = () => (process.env.WY_OPS_FREE_MB ? Number(process.env.WY_OPS_FREE_MB) : Math.round(os.freemem() / 1048576));
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const tail = (s, n = 15) => String(s || '').trim().split(/\r?\n/).slice(-n).join('\n');

// doctor --json 출력에서 FAIL 제목 목록. 읽지 못하면 null
function doctorFails(stdout) {
  try {
    const res = JSON.parse(stdout.slice(stdout.indexOf('[')));
    return res.filter((r) => r.level === 'fail').map((r) => r.title);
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
      if (!step(`전체 시험${d === '.' ? '' : ` (${d})`}`, r.status === 0, r.status === 0 ? '' : tail(r.stdout + r.stderr))) return done('not-deployed');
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
  const d = node(installJs, ['deploy']);
  const got = deploy.readDeployed(path.join(dir, 'current')).commit;
  if (!step('deploy', d.status === 0 && got === report.commit, d.status === 0 ? `current ${deploy.currentTarget(dir)} (커밋 ${got})` : tail(d.stdout + d.stderr))) return fail('deploy');
  report.deployed = deploy.currentTarget(dir);
  for (const [name, args] of [['gen', ['gen', '--project', repo]], ['setup', ['setup', '--yes', '--project', repo]]]) {
    const r = node(curJs(), args);
    if (!step(name, r.status === 0, r.status === 0 ? '' : tail(r.stdout + r.stderr))) return fail(name);
  }
  report.doctor.after = doctorAll(curJs());
  const fresh = [];
  for (const p of [repo, ...also]) {
    const after = report.doctor.after[p];
    if (after === null) fresh.push(`${p}: doctor 결과를 읽지 못함`);
    else for (const t of after) if (!(report.doctor.before[p] || []).includes(t)) fresh.push(`${p}: ${t}`);
  }
  if (!step('doctor', !fresh.length, fresh.length ? `새 FAIL ${fresh.length}개: ${fresh.join(' / ')}` : `${1 + also.length}개 저장소, 새 FAIL 없음`)) return fail('doctor');
  return done('deployed');
}

function writeReport(report, out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  return out;
}

const defaultOut = (home = os.homedir(), d = new Date()) => path.join(home, '.claude', 'wy-ops-reports', `gate-${stamp(d)}.json`);

module.exports = { runGate, writeReport, defaultOut, doctorFails };
