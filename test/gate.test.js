// 배포 관문(lib/gate.js, AUTO A2 H7): 순서·실패 시 rollback·gen/setup을 다시 하지 않음(E9)·다른 프로젝트는 doctor만(D-50)·결과 JSON
//   node test/gate.test.js   가짜 설치본 폴더(임시)와 가짜 명령 실행기만. 실제 설치본·홈·git은 건드리지 않음
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rmTree } = require('../lib/fsx');
const deploy = require('../lib/deploy');
const { runGate, writeReport, defaultOut, doctorFails, defaultExec } = require('../lib/gate');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wy-gate-'));
try {
  const repo = path.join(tmp, 'repo');
  const other = path.join(tmp, 'other');
  const dir = path.join(tmp, 'tools', 'wy-ops');
  fs.mkdirSync(path.join(repo, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.claude', 'wy-ops.json'), JSON.stringify({ memory: { blockFreeMB: 500 }, verify: { test: 'node t.js' } }));
  // 가짜 설치본: 직전 버전 0.1.0-old0001이 current
  const version = (name, commit, at) => {
    fs.mkdirSync(path.join(dir, name, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(dir, name, 'lib', 'install.js'), '');
    fs.writeFileSync(path.join(dir, name, 'deployed.json'), JSON.stringify({ version: name.split('-')[0], commit, deployedAt: at }));
  };
  const reset = () => {
    rmTree(path.join(tmp, 'tools'));
    version('0.1.0-old0001', 'old0001', '2026-12-01T00:00:00Z');
    deploy.point(dir, '0.1.0-old0001');
  };

  // 가짜 실행기: opt로 단계별 결과를 바꾼다. 부른 순서를 calls에 남긴다
  const fake = (opt = {}) => {
    const calls = [];
    const exec = (cmd, args, o = {}) => {
      const ok = { status: 0, stdout: '', stderr: '' };
      if (cmd === 'git' && args.includes('rev-parse')) return { ...ok, stdout: 'new0002\n' };
      if (cmd === 'git' && args.includes('archive')) {
        calls.push('archive');
        fs.writeFileSync(args[args.indexOf('-o') + 1], '');
        return ok;
      }
      if (/tar(\.exe)?$/.test(cmd)) return ok;
      if (cmd === 'powershell.exe') {
        calls.push(`test@${/wy-gate-new0002-/.test(o.cwd) ? 'copy' : o.cwd}`);
        return opt.testFail ? { status: 1, stdout: 'x.test.js 실패', stderr: '' } : { ...ok, stdout: 'a 검사 통과\nwarning: x\nb: ok\n' };
      }
      assert.strictEqual(cmd, process.execPath);
      const [js, sub, ...rest] = args;
      const proj = rest.includes('--project') ? rest[rest.indexOf('--project') + 1] : null;
      const from = js.startsWith(dir) ? 'cur' : 'pkg';
      if (sub === 'doctor') {
        calls.push(`doctor:${path.basename(proj)}:${from}`);
        const phase = deploy.currentTarget(dir) === '0.2.0-new0002' ? 'after' : 'before';
        const fails = (opt.fails && opt.fails[`${path.basename(proj)}:${phase}`]) || [];
        if ((opt.badJson && phase === 'after') || (opt.badBefore && phase === 'before')) return { ...ok, stdout: '오류' };
        // 제목은 버전마다 바뀔 수 있다('훅 5종' → '훅 4종'): 비교는 id로
        return { ...ok, stdout: JSON.stringify([{ id: 'a', level: 'ok', title: 'a' }, ...fails.map((t) => ({ id: t, level: 'fail', title: `${t} (${phase})` }))]) };
      }
      calls.push(`${sub}${proj ? `:${path.basename(proj)}` : ''}${sub === 'rollback' ? `:${rest[0]}` : ''}:${from}${rest.includes('--yes') ? ':yes' : ''}${rest.includes('--no-redeploy') ? ':noredeploy' : ''}`);
      if (sub === 'deploy') {
        if (opt.deployFail) return { status: 1, stdout: '', stderr: '배포 실패: x' };
        version('0.2.0-new0002', opt.wrongCommit ? 'zzz9999' : 'new0002', '2026-12-15T00:00:00Z');
        deploy.point(dir, '0.2.0-new0002');
        return opt.localSkip ? { ...ok, stdout: '설치본: x\n확장: 로컬 설치 건너뜀: PATH의 code가 원격 창의 remote-cli입니다. 안내\n' } : ok;
      }
      if (sub === 'rollback') {
        deploy.point(dir, rest[0]);
        return ok;
      }
      if (sub === 'gen' && opt.genFail) return { status: 1, stdout: 'gen-skill.js 실패', stderr: '' };
      if (sub === 'setup' && opt.setupFail) return { status: 1, stdout: '', stderr: '설정 실패' };
      if (sub === 'setup' && opt.localSkip) return { ...ok, stdout: '확장: 로컬 설치 건너뜀: PATH의 code가 원격 창의 remote-cli입니다. 안내\n' };
      return ok;
    };
    return { calls, exec };
  };
  const gate = (opt, extra = {}) => {
    reset();
    const f = fake(opt);
    const r = runGate({ repo, installJs: path.join(tmp, 'pkg', 'lib', 'install.js'), also: [other], dir, exec: f.exec, free: () => 4000, ...extra });
    return { r, calls: f.calls };
  };

  // 성공: 메모리 → 시험(HEAD 사본) → 직전 기록 → doctor 기준 → deploy(패키지 코드) → gen → setup --yes(새 설치본 코드) → doctor
  let { r, calls } = gate({});
  assert.strictEqual(r.result, 'deployed', JSON.stringify(r, null, 1));
  assert.deepStrictEqual(calls, ['archive', 'test@copy', 'doctor:repo:cur', 'doctor:other:cur', 'deploy:pkg', 'gen:repo:cur', 'setup:repo:cur:yes:noredeploy', 'doctor:repo:cur', 'doctor:other:cur'], calls.join(' '));
  assert.strictEqual(r.previous, '0.1.0-old0001');
  assert.strictEqual(r.deployed, '0.2.0-new0002');
  assert.strictEqual(r.commit, 'new0002');
  assert.deepStrictEqual(r.steps.map((s) => s.name), ['메모리', 'HEAD 사본', '전체 시험', '직전 설치본', 'deploy', 'gen', 'setup', 'doctor']);
  assert.deepStrictEqual(r.installed.map((v) => `${v.name}:${v.current}`), ['0.2.0-new0002:true', '0.1.0-old0001:false'],'설치본 목록은 배포 뒤 상태로');
  const detail = (n) => r.steps.find((s) => s.name === n).detail;
  assert.strictEqual(detail('전체 시험'), 'HEAD new0002 사본 · 통과 줄 2개');
  assert.ok(detail('gen') === `대상 ${repo}` && detail('setup') === `대상 ${repo}`);
  assert.ok(!calls.some((c) => /^(gen|setup):other/.test(c)), '다른 프로젝트는 gen·setup 안 함(D-50)');
  // 배포 전부터 있던 FAIL은 새 FAIL이 아님
  ({ r } = gate({ fails: { 'other:before': ['옛 가드'], 'other:after': ['옛 가드'] } }));
  assert.strictEqual(r.result, 'deployed', '배포 전부터 있던 FAIL은 통과(제목이 바뀌어도 id로)');
  assert.deepStrictEqual(r.doctor.after[other], [{ id: '옛 가드', message: '옛 가드 (after)' }], 'doctor 기록에 id와 한 줄 메시지');
  // 배포 전 doctor를 못 읽었으면 되돌리지 않고 deployed-unchecked로 올림. 배포 뒤 FAIL이 없으면 그냥 deployed
  ({ r } = gate({ badBefore: true }));
  assert.strictEqual(r.result, 'deployed');
  ({ r } = gate({ badBefore: true, fails: { 'other:after': ['옛 가드'] } }));
  assert.strictEqual(r.result, 'deployed-unchecked', JSON.stringify(r.steps));
  assert.ok(r.notes.some((n) => /배포 전 doctor를 읽지 못해 .*옛 가드/.test(n)), r.notes.join('\n'));

  // deploy·setup이 로컬 확장 설치를 건너뛰었으면(KI-10) notes에 그 줄을 한 번만, 결과는 그대로 deployed
  ({ r } = gate({ localSkip: true }));
  assert.strictEqual(r.result, 'deployed');
  assert.deepStrictEqual(r.notes, ['확장: 로컬 설치 건너뜀: PATH의 code가 원격 창의 remote-cli입니다. 안내'], r.notes.join('\n'));
  ({ r } = gate({}));
  assert.deepStrictEqual(r.notes, [], '건너뛰지 않았으면 notes 없음');

  // 메모리 부족: 아무것도 하지 않고 미룸
  ({ r, calls } = gate({}, { free: () => 300 }));
  assert.strictEqual(r.result, 'deferred');
  assert.deepStrictEqual(calls, []);
  assert.ok(/여유 300MB \/ 기준 500MB/.test(r.steps[0].detail));

  // 시험 실패: 배포하지 않음(rollback도 없음)
  ({ r, calls } = gate({ testFail: true }));
  assert.strictEqual(r.result, 'not-deployed');
  assert.ok(!calls.some((c) => /deploy|rollback/.test(c)) && /x\.test\.js 실패/.test(r.steps.find((s) => s.name === '전체 시험').detail), calls.join(' '));
  assert.strictEqual(deploy.currentTarget(dir), '0.1.0-old0001');

  // deploy·gen·setup·doctor 실패: 직전 설치본으로 rollback, gen·setup은 다시 하지 않음(E9)
  const cases = [
    [{ deployFail: true }, 'deploy'],
    [{ wrongCommit: true }, 'deploy'],
    [{ genFail: true }, 'gen'],
    [{ setupFail: true }, 'setup'],
    [{ fails: { 'other:after': ['새 문제'] } }, 'doctor'],
    [{ badJson: true }, 'doctor'],
  ];
  for (const [opt, stage] of cases) {
    ({ r, calls } = gate(opt));
    const tag = `${JSON.stringify(opt)}: ${calls.join(' ')}`;
    assert.strictEqual(r.result, 'rolled-back', tag);
    assert.strictEqual(r.failed, stage, tag);
    assert.strictEqual(deploy.currentTarget(dir), '0.1.0-old0001', tag);
    assert.ok(r.installed.find((v) => v.current).name === '0.1.0-old0001', `설치본 목록은 rollback 뒤 상태로 ${tag}`);
    const rb = calls.indexOf('rollback:0.1.0-old0001:pkg');
    assert.ok(rb > 0, tag);
    assert.ok(!calls.slice(rb).some((c) => /^(gen|setup|deploy)/.test(c)), `rollback 뒤 gen·setup 없음 ${tag}`);
    assert.ok(calls.slice(rb).includes('doctor:repo:cur') && r.doctor.afterRollback, `rollback 뒤 doctor 다시 ${tag}`);
    assert.ok(r.notes.some((n) => /gen·setup은 다시 하지 않았습니다\(E9\)/.test(n)), tag);
  }
  ({ r } = gate({ fails: { 'other:after': ['새 문제'] } }));
  assert.ok(/새 FAIL 1개: .*other: 새 문제 — 새 문제 \(after\)/.test(r.steps.find((s) => s.name === 'doctor').detail));

  // 첫 배포(직전 없음)나 개발 연결이면 이름으로 되돌릴 수 없음
  rmTree(path.join(tmp, 'tools'));
  let f = fake({ genFail: true });
  r = runGate({ repo, installJs: path.join(tmp, 'pkg', 'lib', 'install.js'), dir, exec: f.exec, free: () => 4000 });
  assert.strictEqual(r.result, 'rollback-failed');
  assert.ok(!f.calls.some((c) => c.startsWith('rollback')));

  // 시험 명령이 없으면 배포하지 않음
  fs.writeFileSync(path.join(repo, '.claude', 'wy-ops.json'), JSON.stringify({}));
  ({ r, calls } = gate({}));
  assert.strictEqual(r.result, 'not-deployed');
  assert.ok(/verify\.test가 없습니다/.test(r.steps[1].detail) && !calls.length);
  // 폴더별 시험 명령({ 폴더: 명령 })은 사본의 그 폴더에서
  fs.writeFileSync(path.join(repo, '.claude', 'wy-ops.json'), JSON.stringify({ verify: { test: { a: 'x', b: 'y' } } }));
  ({ r } = gate({}));
  assert.deepStrictEqual(r.steps.filter((s) => s.name.startsWith('전체 시험')).map((s) => s.name), ['전체 시험 (a)', '전체 시험 (b)']);

  // doctor 출력 읽기, 결과 JSON 쓰기
  assert.deepStrictEqual(doctorFails('앞 줄\n[{"id":"x","level":"fail","title":"훅 5종","detail":"빠짐: a\\n둘째 줄"},{"id":"y","level":"warn","title":"y"}]'), [{ id: 'x', message: '훅 5종 — 빠짐: a' }]);
  assert.deepStrictEqual(doctorFails('[{"level":"fail","title":"옛 doctor"}]'), [{ id: '옛 doctor', message: '옛 doctor' }], 'id 없는 옛 doctor는 제목으로');
  // 실제 실행기: 출력은 파일로 받아 돌려준다(시간 제한 때 손자 프로세스가 파이프를 쥐어도 돌아오게)
  const e = defaultExec(process.execPath, ['-e', "process.stdout.write('가'); process.stderr.write('나'); process.exit(3)"]);
  assert.deepStrictEqual([e.status, e.stdout, e.stderr], [3, '가', '나']);
  assert.strictEqual(doctorFails('없음'), null);
  const out = defaultOut(path.join(tmp, 'home'), new Date('2026-12-15T01:02:03Z'));
  assert.strictEqual(out, path.join(tmp, 'home', '.claude', 'wy-ops-reports', 'gate-20261215-010203.json'));
  writeReport(r, out);
  assert.strictEqual(JSON.parse(fs.readFileSync(out, 'utf8')).kind, 'wy-ops-gate');
} finally {
  rmTree(tmp);
}
console.log('gate 검사 통과');
