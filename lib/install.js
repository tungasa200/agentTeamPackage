#!/usr/bin/env node
// WY Ops 설치 명령 본체(OPS-10). install.ps1이 그대로 넘겨 부른다.
//   deploy [--dev]                  HEAD를 버전 폴더에 설치하고 current를 바꾼다(lib/deploy.js). --dev는 current를 작업 사본에 바로 연결
//   gate [--also <폴더>]… [--out <json>]  배포 관문(lib/gate.js): 메모리 → 전체 시험(HEAD 사본) → deploy → gen → setup --yes → doctor. 실패하면 rollback(gen·setup은 다시 안 함), 결과 JSON
//   global   [--skip-plugins]       deploy + 껍데기 확장 + 필수 플러그인 + NEW-PC.md 체크리스트. 어느 프로젝트도 건드리지 않는다
//   setup    [--project <폴더>]     global + 이 프로젝트 settings.local.json 병합(차이 → 확인) + 승인 폴더 + doctor + 남은 일 할 일 카드
//   doctor   [--json] [--todos]     점검(lib/doctor.js, 읽기만). --todos는 남은 손일을 할 일 카드로도 올림
//   trust    [--project <폴더>] [--check]  Claude Code 폴더 신뢰 기록(lib/trust.js, 백업 후 ~/.claude.json). --check는 읽기만
//   rollback [<버전>] | --list        current를 이전 버전으로(껍데기가 다르면 다시 깖) / 설치본 목록
//   cleanup-legacy                  옛 승인 위치·옛 설치본 목록 → 확인 → 지움(lib/legacy.js)
//   init --name <이름> --prefix <XX-> [--stack <id>, 없으면 폴더를 보고 알아냄] [--verify-<build|test|...> <명령>] [--roles a,b] [--count backend=2,frontend=2]
//        [--area "<역할>=<디렉터리>;…"] [--no-principles] [--worktree | --no-worktree] [--project <폴더, 기본 현재 폴더>]
//                                   새 프로젝트(OPS-10-2): 설정·역할 원본·생성 파일·.gitignore(lib/init.js) + settings 병합 + 승인 폴더 + doctor,
//                                   CLAUDE.md는 없으면 만들고, 있으면 붙일 절만 출력한다. 그 PC에 global(또는 setup)을 먼저 해 둔다
//   update [--project <폴더>] [--dry-run]  deploy + 생성 파일 다시 만들기(사람이 고친 것은 덮지 않고 차이만, lib/update.js) + settings.json 표준의 빈 키 채우기(있는 값은 그대로, 다르면 '다름')
//   quickstart [--project <폴더>] [--name <이름>] [--worktree | --no-worktree]  한 줄 설치(lib/quickstart.js): global(설치본이 있으면 다시 배포하지 않음, INS-01) → 폴더·git init → init(기본값, 검증 명령은 폴더를 보고 알아냄, 묻지 않음)
//                                   → CLAUDE.md(없으면 만들고, 있으면 붙일 내용만) → 로그인·폴더 신뢰(이 창에서 열기) → doctor 요약. 묻는 것은 폴더·이름뿐
//                                   --no-finish: 폴더 준비까지만(설치 마법사가 로그인·신뢰·점검을 화면으로 함). --progress: 마법사용 '@@' 진행 줄
//   detect [--project <폴더>] [--json]     폴더를 보고 스택·검증 명령을 알아내 보여 준다(lib/detect.js, 읽기만). 설정에 verify가 있으면 그것
//   detect --apply [--project <폴더>]      다시 알아내 wy-ops.json의 비어 있는 verify 키를 채우고(있는 값은 그대로, 다르면 '다름'으로 알림) detected·tools·stackNotes를 바꾼다(.bak, 옛 stack 키 지움). 뒤에 gen
//   projects                               이 PC의 wy-ops 프로젝트 목록 JSON(lib/projects.js, 읽기만). 설치 마법사가 겹치지 않는 접두사를 고를 때 쓴다
//   gen [--project <폴더>]                 .claude/ops 원본을 고친 뒤 역할 파일·pm-ops 스킬 다시 만들기(lock도 맞춤)
//   export [--out <zip>] [--no-settings]   개인 이전 묶음(git 밖 상태: 메모리·승인 이력·인수인계·settings.local.json)을 zip으로(lib/transfer.js)
//   import <zip> [--dry-run] [--no-settings] 묶음 들여오기. 덮어쓸 파일이 있으면 목록을 보여 주고 확인(원래 파일은 백업), 들여온 승인은 '사용됨' 표시
//   restore <zip> [--project <폴더>]        새 PC 한 번에: global → 프로젝트 clone(묶음의 원격·브랜치) → import(전역 설정 포함) → setup(doctor) → 남은 할 일
//   host [--dry-run] [--yes]               원격 호스트 준비(lib/host.js, 관리자 PowerShell): OpenSSH 서버·sshd_config 공개키만·키 파일 권한·
//                                          방화벽(Tailscale 대역만)·전원 → 바꿀 목록 확인 후 실행. Tailscale·자동 로그인은 할 일 카드
//   host --add-key <공개키 줄|.pub 파일>   접속 PC의 공개키를 administrators_authorized_keys에 넣는다(같은 키는 건너뜀)
//   connect <별칭> --host <이름|IP> [--user <계정>] [--folder <호스트 폴더>] [--wake-relay <주소:포트>] [--passphrase] [--dry-run]  접속 PC 준비(lib/connect.js)
// 필수 환경(Node·Git·gh·VS Code·Claude Code) 확인·설치는 install.ps1이 이 파일을 부르기 전에 한다(--yes, --skip-install).
// 공통: --yes(확인 없이 진행), --extensions-dir <폴더>(code에 넘김, 시험용). 결정 파일(decisions/·used/)은 쓰지 않는다(OPS-10-3).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const PKG = path.resolve(__dirname, '..');
const OLD_EXT = 'erp-project.erp-session-dashboard'; // 옛 확장 id 정리용(패키지화 전 설치본에서 바꿀 때)
const STUB_EXT = 'wy-ops.wy-ops';

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => (argv.indexOf(n) >= 0 ? argv[argv.indexOf(n) + 1] : null);
const say = (s = '') => process.stdout.write(s + '\n');
// --progress: 설치 마법사(scripts/setup-wizard.ps1)가 읽는 진행 줄 '@@<종류> …'. 사람이 읽는 출력은 그대로 둔다
const progress = (s) => flag('--progress') && say(`@@${s}`);

// code·claude·gh는 Windows에서 .cmd 래퍼라 cmd.exe로 부르고, 나머지(where 등)는 바로 부른다.
// cmd /s는 명령줄의 첫·끝 따옴표를 떼므로, 인자를 감싼 명령줄 전체를 한 번 더 "…"로 감싸고 그대로(verbatim) 넘긴다.
// 이렇게 하지 않으면 공백·한글이 든 경로(--extensions-dir 등)가 깨진다(R5, doctor.js와 같은 방식)
const CMD_WRAPPERS = ['code', 'claude', 'gh', 'npm', 'npx', 'agent-browser'];
function run(cmd, args = [], extra = {}) {
  const opts = { encoding: 'utf8', windowsHide: true, timeout: 180000, ...extra };
  let r;
  // .cmd 전체 경로(KI-10 데스크톱 code)도 cmd.exe로 감싸 부른다(Node는 .cmd를 직접 spawn하지 못함)
  if (process.platform === 'win32' && (CMD_WRAPPERS.includes(cmd) || /\.cmd$/i.test(cmd))) {
    const q = (a) => (/[\s"&|<>^()]/.test(a) ? `"${String(a).replace(/"/g, '""')}"` : a);
    r = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[cmd, ...args].map(q).join(' ')}"`], { ...opts, windowsVerbatimArguments: true });
  } else {
    r = spawnSync(cmd, args, opts);
  }
  return { status: r.error ? null : r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}
const codeArgs = (args) => (opt('--extensions-dir') ? ['--extensions-dir', opt('--extensions-dir'), ...args] : args);

function confirm(question) {
  if (flag('--yes')) return true;
  process.stdout.write(`${question} [y/N] `);
  const buf = Buffer.alloc(256);
  let n = 0;
  try {
    n = fs.readSync(0, buf, 0, buf.length, null);
  } catch {
    return false;
  }
  return /^\s*y/i.test(buf.slice(0, n).toString());
}

// 묶음이 옮기지 않는 것: 새 PC에서 사람이 다시 하는 일(import·restore 끝에 출력)
const NEW_PC_TODO = [
  'Claude Code 로그인(claude 실행 후 /login)',
  'GitHub 로그인(gh auth login)',
  '외부 콘솔(배포·호스팅 등) 로그인. 전용 Chrome 프로필은 옮기지 않으므로 새로 로그인합니다',
  'MCP 서버 토큰 다시 입력',
  '비밀값 폴더(.claude/wy-ops.json의 secretsDir, 정했을 때만)를 손으로 직접 복사. 묶음에는 비밀값을 넣지 않습니다',
  'install.ps1 doctor로 남은 항목 확인',
];

// 커밋 안 된 변경·푸시 안 된 커밋(어느 브랜치든). git 저장소가 아니면 빈 목록
function gitPending(project) {
  const git = (args) => spawnSync('git', ['-C', project, ...args], { encoding: 'utf8', windowsHide: true });
  if (git(['rev-parse', '--is-inside-work-tree']).status !== 0) return [];
  const out = [];
  const changed = String(git(['status', '--porcelain']).stdout || '').split(/\r?\n/).filter(Boolean).length;
  if (changed) out.push(`커밋 안 된 변경 ${changed}개 — 묶음에 들어가지 않습니다. 커밋·푸시하거나 따로 옮기세요`);
  const ahead = String(git(['log', '--branches', '--not', '--remotes', '--oneline']).stdout || '').split(/\r?\n/).filter(Boolean).length;
  if (ahead) out.push(`푸시 안 된 커밋 ${ahead}개 — 새 PC에서 clone하면 없습니다. 먼저 푸시하세요`);
  return out;
}

// 한 줄 입력(입력이 없거나 읽을 수 없으면 빈 문자열)
function ask(question) {
  process.stdout.write(`${question} `);
  const buf = Buffer.alloc(1024);
  let n = 0;
  try {
    n = fs.readSync(0, buf, 0, buf.length, null);
  } catch {
    return '';
  }
  return buf.slice(0, n).toString().split(/\r?\n/)[0].trim();
}

function prereqs() {
  const missing = ['git', 'node', 'code', 'claude'].filter((c) => run('where', [c]).status !== 0);
  if (missing.length) throw new Error(`필요한 도구가 PATH에 없습니다: ${missing.join(', ')} (NEW-PC.md의 '1. 설치 전에' 참고)`);
}

// 설치 원본: 이 코드가 git 저장소 안에서 돌면(패키지 clone이나 개발 트리) 그곳, 설치본에서 돌면 deployed.json의 source
function sourcePkg() {
  if (run('git', ['-C', PKG, 'rev-parse', '--show-toplevel']).status === 0) return PKG;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(PKG, 'deployed.json'), 'utf8'));
    if (d.source && typeof d.source === 'object' && d.source.repo) return path.join(d.source.repo, d.source.rel || '');
  } catch {
    // 아래 오류로
  }
  throw new Error('설치 원본(패키지 저장소 clone)을 찾지 못했습니다. 패키지 저장소를 clone한 뒤 그 폴더의 install.ps1로 실행하세요');
}

function deployStep() {
  const { deploy, deployDev } = require('./deploy');
  if (flag('--dev')) {
    const d = deployDev({ pkg: sourcePkg() });
    say(`개발 연결: current → ${d.name} (작업 사본 v${d.version}). 고친 것이 커밋 없이 바로 쓰입니다. 풀려면 install.ps1 deploy`);
    return d;
  }
  const r = deploy({ pkg: sourcePkg() });
  say(`설치본: ${path.join(r.dir, r.name)} (v${r.version}, 커밋 ${r.commit}), current → ${r.name}`);
  if (r.removed.length) say(`오래된 버전 정리: ${r.removed.join(', ')}`);
  return r;
}

// 설치된 껍데기의 해시(로컬 확장 폴더, extensions.json에서 위치를 찾아 package.json을 읽는다)
function installedStubHash() {
  const t = require('./extensionTargets');
  return t.stubHashIn(t.localDir(os.homedir(), opt('--extensions-dir')));
}

// 껍데기 확장을 로컬과(이 PC가 Remote-SSH 호스트면) VS Code 서버 쪽 확장 폴더에 설치한다(0.8.0 P1, lib/extensionTargets.js).
//   dep이 없으면(host 등 deploy 없이 부를 때) 지금 설치본(current/deployed.json)을 쓴다.
//   server: 'auto'(~/.vscode-server가 있을 때만) · 'force'(없어도 만들어 둠) · 'skip'. 로컬 실패는 오류, 서버 쪽 실패는 안내만
function extensionStep(dep, { server = 'auto' } = {}) {
  const dir = dep ? dep.dir : require('./deploy').toolsDir();
  const current = path.join(dir, 'current');
  const stubHash = dep ? dep.stubHash : JSON.parse(fs.readFileSync(path.join(current, 'deployed.json'), 'utf8')).stubHash;
  const t = require('./extensionTargets');
  // PATH의 code가 원격 창의 remote-cli면 로컬 설치는 데스크톱 code로, 그것도 없으면 건너뛴다(KI-10). 서버 쪽은 그대로
  const results = t.install({ stubHash, stubDir: path.join(current, 'stub-ext'), run, localOverride: opt('--extensions-dir'), server, localCmd: t.localCode(run) });
  const where = { local: '로컬', server: 'VS Code 서버 쪽(원격 창용)' };
  for (const r of results) {
    if (r.state === 'skipped') say(`${t.LOCAL_SKIPPED}: PATH의 code가 원격 창의 remote-cli이고 데스크톱 VS Code의 code를 찾지 못했습니다. 호스트 로컬 VS Code 터미널에서 install.ps1 setup을 돌리면 로컬 확장도 갱신됩니다.`);
    else if (r.state === 'same') say(`확장: ${where[r.name]} 껍데기 확장이 최신입니다(재설치 불필요).`);
    else if (r.state === 'installed') say(`확장: ${where[r.name]}에 ${STUB_EXT}를 설치했습니다(${r.dir}, Reload Window 필요).`);
    else if (r.name === 'local') throw new Error(`확장 설치 실패: ${r.error}`);
    else say(`확장: ${where[r.name]} 설치 실패(${r.error}) — 원격 창에서는 확장 보기의 'SSH에 설치'로 깔거나 다시 실행하세요`);
  }
  return results.some((r) => r.state === 'installed');
}

// 함께 까는 도구(카드 1110, lib/extras.js): 플러그인 포함. 고른 역할에 필수인 것은 늘 켜고, 나머지는 기본 켬 목록에서 끌 수 있다.
//   ops: 프로젝트 설정(없으면 역할 무관 = 필수 없음). 끌 것: --extras-off a,b 또는 질문(--yes·restore면 묻지 않음)
//   돌려주는 off 목록은 init이 wy-ops.json의 extras.off로 남긴다
function chooseExtras(ops, { ask: canAsk = !flag('--yes') && argv[0] !== 'restore' } = {}) {
  const extras = require('./extras');
  let off = opt('--extras-off') != null ? opt('--extras-off').split(',').map((s) => s.trim()).filter(Boolean) : (ops && ops.extras && ops.extras.off) || [];
  let p = extras.plan({ ops: ops || {}, off });
  say('함께 까는 도구:');
  p.forEach((e, i) => say(`  ${String(i + 1).padStart(2)}. [${e.on ? 'x' : ' '}] ${e.label}${e.required ? ' (고른 역할에 필수)' : ''}${e.forcedBy ? ` (${e.forcedBy.join(', ')}에 필요)` : ''}`));
  if (canAsk && opt('--extras-off') == null) {
    const a = ask('끌 항목 번호(쉼표로, 필수는 못 끔, Enter = 이대로):');
    if (a) {
      const picked = a.split(',').map((s) => p[Number(s.trim()) - 1]).filter(Boolean);
      for (const e of picked) if (e.required) say(`  ${e.label}은 고른 역할에 필수라 끌 수 없습니다`);
      off = [...new Set([...off, ...picked.filter((e) => !e.required).map((e) => e.id)])];
      p = extras.plan({ ops: ops || {}, off });
    }
  }
  return { off, plan: p };
}

function extrasStep(ops, opts = {}) {
  if (flag('--skip-extras') || flag('--skip-plugins')) {
    say('함께 까는 도구: 건너뜀(--skip-extras)');
    return { off: (ops && ops.extras && ops.extras.off) || [], results: [] };
  }
  const extras = require('./extras');
  const { off, plan } = opts.plan ? { off: opts.off || [], plan: opts.plan } : chooseExtras(ops, opts);
  // 브라우저 내려받기(agent-browser install)·winget Python은 기본 3분을 넘길 수 있어 설치 명령만 15분까지 기다린다(있는지 보는 명령은 기본 시간, 넘으면 실패로 남고 doctor가 알림)
  const slowRun = (cmd, args) => run(cmd, args, { timeout: 15 * 60 * 1000 });
  // 진행 줄 '@@tool extra-<id> installing <이름>' → installed | failed error|skipped <이름>(needs 실패로 건너뛴 것은 installing 없이 바로).
  //   이미 있는 것은 줄을 내지 않는다(마법사 줄 수를 늘리지 않게)
  const onItem = (it, state) => {
    if (state === 'installing') progress(`tool extra-${it.id} installing ${it.label}`);
    else if (state === 'installed') progress(`tool extra-${it.id} installed`);
    else if (state !== 'ok') progress(`tool extra-${it.id} failed ${state === 'skipped' ? 'skipped' : 'error'} ${it.label}`);
  };
  const results = extras.install(plan, { run: slowRun, checkRun: run, project: opts.project || null, onItem });
  for (const r of results) say(`  ${r.state === 'ok' ? '있음' : r.state === 'installed' ? '설치함' : r.state === 'skipped' ? '건너뜀' : '실패'}  ${r.id}${r.error ? ` — ${r.error}` : ''}`);
  const failed = results.filter((r) => r.state === 'failed' || r.state === 'skipped');
  if (failed.length) say(`설치하지 못한 것 ${failed.length}개: 위 오류를 보고 직접 설치하거나 다시 실행하세요(doctor가 알려 줍니다)`);
  return { off, results };
}

// 고른 스택의 개발 도구(wy-ops.json tools) 중 없는 것: winget 명령이면 확인받고 설치, 아니면 안내만
function stackToolsStep(ops) {
  const tools = (ops && Array.isArray(ops.tools) ? ops.tools : []).filter(require('./doctor').toolCmds);
  const missing = tools.filter((t) => !require('./doctor').stackToolFound(run, t));
  if (!missing.length) return say(tools.length ? `스택 개발 도구: 모두 있음(${tools.map((t) => t.label || t.cmd).join(', ')})` : '');
  for (const t of missing) {
    const m = /^winget install\s+(?:-e\s+)?(?:--id\s+)?([A-Za-z0-9._-]+)/.exec(t.install || '');
    if (m && !flag('--skip-install') && confirm(`스택 도구 ${t.label || t.cmd}이 없습니다. winget으로 ${m[1]}을 설치할까요?`)) {
      progress(`tool stack-${t.cmd} installing ${t.label || t.cmd}`);
      const r = run('winget', ['install', '-e', '--id', m[1], '--accept-source-agreements', '--accept-package-agreements']);
      progress(`tool stack-${t.cmd} ${r.status === 0 ? 'installed' : `failed ${r.status}`}`);
      say(r.status === 0 ? `  설치함 ${m[1]} (새 터미널에서 PATH가 반영됩니다)` : `  설치 실패 ${m[1]}: ${String(r.stderr || r.stdout).trim().split('\n').pop()}`);
    } else say(`  없음 ${t.label || t.cmd}: ${t.install || '설치 안내 없음'}`);
  }
  return undefined;
}

// 이 폴더를 Claude Code가 신뢰하는지(읽기만, lib/trust.js — 설치 마법사의 폴더 사용 허락과 같은 원본)
const { claudeTrusted } = require('./trust');

function trustHint(project) {
  if (claudeTrusted(project) !== false) return;
  say(`\n이 폴더는 아직 Claude Code가 신뢰하지 않습니다(${project}). 그 폴더의 터미널에서 claude를 한 번 실행해 'Do you trust the files in this folder?'에 Yes → /exit 하세요.`);
  say('VS Code의 작성자 신뢰와는 따로이고, 이것이 없으면 백그라운드 역할 세션이 "Workspace not trusted"로 뜨지 않습니다.');
}

function printNewPc() {
  const f = path.join(PKG, 'NEW-PC.md');
  if (fs.existsSync(f)) say(`\n${fs.readFileSync(f, 'utf8').trim()}\n`);
}

function projectRoot() {
  const p = opt('--project');
  if (p) return path.resolve(p);
  const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('저장소 안에서 실행하거나 --project <폴더>를 주세요');
  return path.resolve(r.stdout.trim());
}

// --prefix로 준 접두사가 형식에 맞고 이 PC의 다른 wy-ops 프로젝트와 겹치지 않는지(D-39 ③). 메시지 가드는 역할 이름만 봐서, 겹치면 다른 프로젝트 세션에 메시지가 섞인다
function assertFreePrefix(prefix, taken) {
  if (!/^[A-Za-z0-9]{1,8}-$/.test(prefix || '')) throw new Error(`역할 접두사는 영문·숫자 1~8자 + '-'(예: AB-): ${prefix}`);
  const hit = require('./projects').conflicts({ rolePrefix: prefix }, taken).find((h) => h.why === 'prefix');
  if (hit) throw new Error(`역할 접두사 ${prefix}가 이 PC의 다른 프로젝트 ${hit.project || path.basename(hit.dir)}(${hit.dir})의 ${hit.value}와 겹칩니다. 다른 값을 고르세요`);
}

// 새 설정의 승인 namespace(= 프로젝트 이름, templates/wy-ops.json)가 다른 프로젝트와 같으면 승인 카드가 섞인다(D-39, pm 결정 2026-10-20). 있는 설정은 doctor가 알린다
function assertFreeNamespace(name, taken) {
  const hit = require('./projects').conflicts({ namespace: name }, taken)[0];
  if (hit) throw new Error(`프로젝트 이름 ${name}이 이 PC의 다른 프로젝트(${hit.dir})의 승인 namespace ${hit.value}와 같습니다. 승인 카드가 섞이니 다른 이름(--name)을 주세요`);
}

const store = () => require('../vscode/approvalStore');
// R4 전환 조건으로 세는 대기 카드: 출처 대조 원장이 지키는 결정 종류(git 계열·choice·permission)만.
// todo(할 일)는 '완료' 결정이 원장 보호 대상이 아니고 전환 뒤에 처리해도 되므로 세지 않는다 — R4를 안내하는 할 일 카드 자체가 걸리던 결함(pm 결정)
const PROTECTED_KINDS = () => new Set([...Object.keys(store().GIT_KINDS), 'choice', 'permission']);
function protectedPending(root) {
  const kinds = PROTECTED_KINDS();
  return store().readState(root).pending.filter((r) => !r.broken && kinds.has(r.kind)).map((r) => r.id);
}
// doctor에 넘길 값: 시험용 --extensions-dir도 함께(설치한 곳과 같은 곳을 점검하게)
const doctorOpts = (project) => ({ repoRoot: project, home: os.homedir(), ...(opt('--extensions-dir') ? { extensionsDir: opt('--extensions-dir') } : {}) });
const extInstalled = (id) => run('code', codeArgs(['--list-extensions'])).stdout.split(/\r?\n/).some((l) => l.trim().toLowerCase() === id);

// autoNew: settings.local.json이 아직 없으면 묻지 않고 만든다(quickstart). 있는 파일을 바꿀 때는 늘 묻는다
function settingsStep(project, dep, { autoNew = false } = {}) {
  const settings = require('./settings');
  const hooksDir = path.join(dep ? dep.dir : require('./deploy').toolsDir(), 'current', 'vscode', 'hooks').replace(/\\/g, '/');
  for (const f of settings.hookScripts()) {
    if (!fs.existsSync(path.join(hooksDir, f))) throw new Error(`훅 파일이 없습니다: ${hooksDir}/${f} (훅이 조용히 통과하지 않게 settings를 바꾸지 않습니다)`);
  }
  const file = path.join(project, '.claude', 'settings.local.json');
  const { next, changes } = settings.plan(settings.readSettings(file), hooksDir);
  if (!changes.length) return say('settings: 바꿀 것 없음');
  say(`settings: ${file}`);
  for (const c of changes) say(`  ${settings.describe(c)}`);
  if (!(autoNew && !fs.existsSync(file)) && !confirm('위처럼 바꿀까요?')) throw new Error('settings를 바꾸지 않고 멈췄습니다');
  const bak = settings.apply(file, next);
  say(bak ? `settings: 바꿨습니다(백업 ${bak})` : 'settings: 새로 만들었습니다');
}

// quiet: 점검 표를 찍지 않고 결과만 돌려준다(quickstart가 쉬운 말로 요약)
function doctorStep(project, { todos, quiet = false }) {
  let doctor;
  try {
    doctor = require('./doctor');
  } catch {
    return say('doctor: lib/doctor.js가 없어 건너뜁니다');
  }
  const results = doctor.checkAll(doctorOpts(project));
  const order = { fail: 0, warn: 1, info: 2, ok: 3 };
  if (!quiet) for (const r of results.slice().sort((a, b) => order[a.level] - order[b.level])) say(`${r.level === 'ok' ? '  ok ' : r.level === 'warn' ? 'WARN ' : r.level === 'info' ? 'INFO ' : 'FAIL '} ${r.title}${r.detail ? ` — ${r.detail}` : ''}${r.level !== 'ok' && r.fix ? `\n       고치기: ${r.fix}` : ''}`);
  if (todos) {
    const { writeTodo } = require('./todo');
    const root = store().rootFor(project);
    for (const r of results.filter((x) => x.todo)) {
      const w = writeTodo(root, r.todo);
      if (w.written) say(`할 일 카드를 올렸습니다: ${w.id}`);
    }
  }
  return results;
}

// 묶음 들여오기(import·restore 공용). 덮어쓸 파일이 있으면 확인. 들여오지 않았으면(--dry-run·거절) null
function importStep(project, zipFile, include) {
  const t = require('./transfer');
  const plan = t.importState({ project, zip: zipFile, include, dryRun: true });
  const over = plan.files.filter((f) => f.status === 'overwrite');
  say(`들여올 파일 ${plan.files.length}개(새 ${plan.files.filter((f) => f.status === 'new').length}, 같음 ${plan.files.filter((f) => f.status === 'same').length}, 덮어씀 ${over.length})`);
  for (const f of over) say(`  덮어씀 ${f.kind} ${f.target}`);
  if (flag('--dry-run')) return null;
  if (over.length && !confirm('위 파일을 덮어쓸까요? (원래 파일은 백업합니다)')) {
    say('들여오지 않았습니다');
    return null;
  }
  const r = t.importState({ project, zip: zipFile, include });
  say(`들여왔습니다: ${r.files.filter((f) => f.status !== 'same').length}개`);
  if (r.backupDir) say(`백업: ${r.backupDir}`);
  if (r.markedUsed) say(`승인 이력 ${r.markedUsed}건은 '사용됨'으로 표시했습니다(이 PC에서 승인으로 다시 쓰이지 않음)`);
  for (const s of r.skipped || []) say(`  건너뜀 ${s.kind}/${s.rel} — ${s.reason}`);
  const plugins = r.plugins && r.plugins.enabledPlugins ? Object.keys(r.plugins.enabledPlugins).filter((k) => r.plugins.enabledPlugins[k]) : [];
  if (plugins.length) say(`원래 PC에서 켜 둔 플러그인(참고, 필수 플러그인은 setup이 설치): ${plugins.join(', ')}`);
  return r;
}

// global(project 없음)·setup. restore가 중간 단계로 부를 때는 quiet(NEW-PC·Reload 안내 뺌), skipExtras(함께 까는 도구는 setup 단계에서 한 번만)
//   redeploy false: 설치본을 다시 배포하지 않고 확장만 맞춘다(quickstart, INS-01)
function setupStep(project, { quiet = false, skipExtras = false, redeploy = true } = {}) {
  prereqs();
  // R4 전환 조건: 옛 확장이 있는 PC에서 setup은 승인 대기 카드가 0일 때만(원장이 새로 시작되므로)
  const oldExt = !flag('--skip-extension') && extInstalled(OLD_EXT);
  if (project && oldExt) {
    const pending = protectedPending(store().rootFor(project));
    if (pending.length) throw new Error(`결정을 기다리는 카드가 ${pending.length}장 있습니다(${pending.join(', ')}). 모두 처리한 뒤 다시 실행하세요(확장 전환 때 출처 대조 원장이 새로 시작됩니다)`);
  }
  const dep = redeploy ? deployStep() : null;
  if (!flag('--skip-extension')) {
    if (oldExt && confirm(`옛 확장 ${OLD_EXT}를 제거하고 ${STUB_EXT}로 바꿀까요?`)) {
      run('code', codeArgs(['--uninstall-extension', OLD_EXT]));
      say(`확장: 옛 확장 ${OLD_EXT}를 제거했습니다`);
    }
    extensionStep(dep);
  }
  if (!skipExtras) extrasStep(project ? (require('../vscode/opsConfig').loadOpsConfig(project) || {}) : null, { project });
  if (project) {
    settingsStep(project, dep);
    store().ensureDirs(store().rootFor(project)); // 빈 폴더만 만든다(결정 파일은 쓰지 않음)
    doctorStep(project, { todos: true });
    trustHint(project);
    if (oldExt) say('\n출처 대조 원장을 새로 시작했습니다: 이 시각 전의 결정은 신뢰합니다(확장 id 변경, K4).');
  }
  if (quiet) return;
  printNewPc();
  say('다음: VS Code에서 "Developer: Reload Window"를 실행하세요.');
}

// 복원 대상 폴더: --project, 없으면 원래 경로. 원래 홈 아래였으면 이 PC 홈 아래 같은 자리(사용자 이름이 달라도)
function restoreTarget(src) {
  if (opt('--project')) return path.resolve(opt('--project'));
  if (!src.project) throw new Error('묶음에 원래 프로젝트 경로가 없습니다. --project <폴더>를 주세요');
  const rel = src.home ? path.relative(src.home, src.project) : '';
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return path.join(os.homedir(), rel);
  return path.resolve(src.project);
}

// 프로젝트 clone: 이미 git 저장소면 건너뜀, 비어 있지 않은 다른 폴더면 멈춤
function cloneStep(project, repo) {
  if (fs.existsSync(path.join(project, '.git'))) return say(`clone: 이미 있음(${project}), 건너뜁니다`);
  if (fs.existsSync(project) && fs.readdirSync(project).length) throw new Error(`${project}가 비어 있지 않은데 git 저장소가 아닙니다. 다른 폴더를 --project로 주거나 정리한 뒤 다시 실행하세요`);
  if (!repo || !repo.remote) throw new Error('묶음에 원격 저장소 주소가 없습니다. 프로젝트를 직접 clone한 뒤 restore <zip> --project <그 폴더>로 다시 실행하세요');
  say(`clone: ${repo.remote}${repo.branch ? ` (${repo.branch})` : ''} → ${project}`);
  const r = run('git', ['clone', ...(repo.branch ? ['-b', repo.branch] : []), repo.remote, project]);
  if (r.status !== 0) throw new Error(`clone 실패: ${String(r.stderr || r.stdout).trim().split('\n').pop()} (GitHub 로그인이 필요하면 gh auth login 뒤 다시 실행)`);
  return undefined;
}

// 새 PC 할 일: 공통 목록 + 묶음이 알려 준 구체 항목(다시 입력할 토큰·키), 중복 없이
function restoreTodo(src, reenter) {
  const out = NEW_PC_TODO.map((t) => (src.secretsDir && t.startsWith('비밀값 폴더') ? `비밀값 폴더(${src.secretsDir})를 원래 PC에서 손으로 직접 복사. 묶음에는 비밀값을 넣지 않습니다` : t));
  for (const x of reenter || []) out.push(`다시 입력: ${x.where} ${x.key}${x.note ? ` (${x.note})` : ''}`);
  return [...new Set(out)];
}

// restore <zip>(카드 1020): global → clone → import(전역 설정 포함) → setup(doctor 포함) → 새 PC 할 일
function restoreCmd() {
  const zipFile = argv[1] && !argv[1].startsWith('--') ? path.resolve(argv[1]) : null;
  if (!zipFile) throw new Error('restore에는 묶음 파일이 필요합니다: install.ps1 restore <zip> [--project <폴더>]');
  const m = require('./transfer').unzip(fs.readFileSync(zipFile)).get('manifest.json');
  if (!m) throw new Error('manifest.json이 없습니다(wy-ops export로 만든 묶음이 아님)');
  const src = JSON.parse(m.toString('utf8')).source || {};
  const project = restoreTarget(src);
  say('복원 순서: 1) 설치본·확장 2) 프로젝트 clone 3) 묶음 들여오기(전역 설정 포함) 4) 프로젝트 setup·doctor 5) 남은 할 일');
  say(`  프로젝트: ${project}`);
  say(`  원격: ${(src.repo && src.repo.remote) || '(없음)'}${src.repo && src.repo.branch ? ` (${src.repo.branch})` : ''}`);
  say('Claude Code 창·세션을 모두 끈 상태에서 실행하세요(~/.claude.json의 MCP 설정을 병합합니다).');
  if (!confirm('이대로 복원할까요?')) return say('복원하지 않았습니다');
  say('\n[1/5] 설치본·확장');
  setupStep(null, { quiet: true, skipExtras: true });
  say('\n[2/5] 프로젝트 clone');
  cloneStep(project, src.repo);
  say('\n[3/5] 묶음 들여오기');
  const r = importStep(project, zipFile, {});
  say('\n[4/5] 프로젝트 setup');
  setupStep(project, { quiet: true });
  say('\n[5/5] 새 PC에서 직접 할 일(묶음으로 옮기지 않음):');
  for (const line of restoreTodo(src, r ? r.reenter : [])) say(`  - ${line}`);
  say('\n다음: VS Code에서 이 프로젝트 폴더를 열고 "Developer: Reload Window"를 실행하세요.');
  return undefined;
}

const WORKTREE_HINT = '  역할 세션은 각자 폴더(.claude/worktrees/<역할>)에서 일합니다. worktree 하나에 디스크 약 300MB(끄면 모두 한 폴더를 함께 씀).';
function readOps(project) {
  try {
    return JSON.parse(fs.readFileSync(path.join(project, '.claude', 'wy-ops.json'), 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

// init 본체(init·quickstart 공용): 스택·검증 명령·역할 수·함께 까는 도구를 정하고 파일을 만든 뒤 settings·승인 폴더까지.
//   interactive: 빠진 값을 묻는다(init은 --yes가 아니면 묻고, quickstart는 묻지 않고 기본값). doctor·CLAUDE.md 안내는 부른 쪽이 한다
function initProject({ project, name, prefix, stack, interactive, settingsAutoNew = false }) {
  const { toolsDir } = require('./deploy');
  const current = path.join(toolsDir(), 'current');
  if (!fs.existsSync(path.join(current, 'deployed.json'))) throw new Error(`이 PC에 패키지가 없습니다(${current}). 먼저 이 저장소에서 install.ps1 global을 실행하세요`);
  const initLib = require('./init');
  const { VERIFY_KEYS } = require('../gen-agents');
  // 스택: --stack <id>를 주면 그 템플릿, 없으면 폴더를 보고 알아낸다(lib/detect.js). 있는 설정의 검증 명령은 그대로 둔다
  let none = stack === 'custom';
  let found = null;
  if (!stack) {
    const det = require('./detect');
    found = det.forProject(project);
    for (const line of det.describe(found)) say(`  ${line}`);
    if (!found.existing) say('  틀리면 설치 뒤 .claude/wy-ops.json의 verify를 고치고 install.ps1 gen을 실행하세요(다른 스택으로 하려면 --stack <id>).');
    none = !found.existing && VERIFY_KEYS.every(([k]) => found.verify[k] == null);
  }
  // 검증 명령 덮어쓰기: --verify-<키> "<명령>". 검증 명령을 하나도 모르면(custom·못 알아냄) 빠진 것을 묻는다(묻지 않을 때는 비워 둠)
  const verify = {};
  for (const [k, label] of VERIFY_KEYS) {
    if (opt(`--verify-${k}`) != null) verify[k] = opt(`--verify-${k}`);
    else if (none && interactive) verify[k] = ask(`  ${label} 명령(없으면 Enter):`);
  }
  // 역할 구성: --roles <그룹,…>(고르기), --count backend=2,frontend=2(같은 역할 여러 세션), --area "<역할>=<영역>;…"(담당 디렉터리)
  // 직접 주지 않았으면 여러 개로 나눌 수 있는 역할의 수와 영역을 묻는다(묻지 않을 때는 기본값: 영역은 pm이 배정)
  const catalog = JSON.parse(fs.readFileSync(path.join(PKG, 'templates', 'roles.json'), 'utf8'));
  const roles = opt('--roles') ? opt('--roles').split(',').map((s) => s.trim()).filter(Boolean) : null;
  const pairs = (text, sep) => Object.fromEntries(String(text || '').split(sep).map((s) => s.split('=').map((x) => x.trim())).filter(([k, v]) => k && v != null));
  const counts = Object.fromEntries(Object.entries(pairs(opt('--count'), ',')).map(([k, v]) => [k, Number(v)]));
  const areas = pairs(opt('--area'), ';');
  if (interactive && opt('--count') == null && opt('--area') == null) {
    say('같은 역할을 여러 세션으로 나눠 병렬로 일할 수 있습니다(0이면 빼기).');
    for (const g of catalog.groups.filter((x) => x.multi && (!roles || roles.includes(x.id)))) {
      const a = ask(`  ${g.id} 세션 수 [${g.count}]:`);
      if (a) counts[g.id] = Number(a);
      const n = counts[g.id] == null ? g.count : counts[g.id];
      for (let i = 1; n > 1 && i <= n; i++) {
        const v = ask(`    ${prefix}${g.id}${i} 담당 영역(디렉터리, 없으면 Enter = pm이 배정):`);
        if (v) areas[`${prefix}${g.id}${i}`] = v;
      }
    }
  }
  // 함께 까는 도구: 고른 역할로 필수를 정하고, 끌 것을 고른다(설정의 extras.off로 남음)
  const preview = { roles: initLib.expandRoles(catalog, { prefix, only: roles && roles.length ? roles : null, counts, areas }) };
  const chosen = flag('--skip-extras') ? null : chooseExtras(preview, { ask: interactive });
  // 역할 worktree(INS-04, D-32): --worktree/--no-worktree로 고른다. 안 주면 설정에 값이 없을 때만 묻고, 묻지 않을 때는 적지 않는다(키 없음 = 켬)
  const prev = readOps(project);
  let worktree = flag('--no-worktree') ? false : flag('--worktree') ? true : null;
  if (worktree == null && interactive && !(prev && prev.worktree && prev.worktree.enabled != null)) {
    say(WORKTREE_HINT);
    worktree = !/^n/i.test(ask('  역할 세션마다 작업 폴더를 따로 쓸까요? [Y/n]:'));
  }
  // 위에서 알아낸 결과를 넘겨 폴더를 다시 훑지 않게 한다
  const r = initLib.init({ project, name, prefix, stack, verify, detection: found && !found.existing ? found : null, roles, counts, areas, principles: !flag('--no-principles'), extrasOff: chosen ? chosen.off : null, worktree });
  say(`스택: ${require('../gen-agents').stackLabel(r.ops) || '(없음)'} · 역할 ${r.ops.roles.map((x) => x.name).join(', ')} · 역할 worktree ${require('./worktree').isOn(r.ops) ? '켬' : '끔'}`);
  if (prev && prev.verify !== undefined && Object.values(verify).some((v) => v != null && String(v).trim())) say('  기존 verify를 유지해 --verify-* 값은 쓰지 않았습니다(.claude/wy-ops.json에서 고치세요)');
  for (const f of r.files) say(`  ${f.action.padEnd(9)} ${f.file}${f.action === 'modified' || f.action === 'unmanaged' ? ' (그대로 둠)' : f.action === 'filled' ? ' (빠진 값만 더함, 원래 파일은 .bak-<시각>)' : ''}`);
  if (r.gitignoreAdded.length) say(`  .gitignore에 더함: ${r.gitignoreAdded.join(', ')}`);
  if (r.skippedRoles.length) say(`  역할 템플릿이 없어 건너뜀(기존 .claude/ops/roles 원본 그대로): ${r.skippedRoles.map((s) => `${s.role}(${s.template})`).join(', ')}`);
  if (r.bgIsolation === 'broken') say('  .claude/settings.json을 읽지 못해 그대로 둠: 고친 뒤 worktree.bgIsolation을 "none"으로 넣으세요(백그라운드 역할 세션이 공용 워킹트리를 고치려면 필요)');
  else if (r.bgIsolation !== 'kept') say(`  .claude/settings.json에 worktree.bgIsolation=none ${r.bgIsolation === 'created' ? '(새 파일)' : '더함'}`);
  if (r.autoCompact !== 'kept' && r.autoCompact !== 'broken') say(`  .claude/settings.json에 autoCompactWindow=200000 ${r.autoCompact === 'created' ? '(새 파일)' : '더함'}`);
  const std = initLib.contextStandard(r.ops);
  if (r.plugins !== 'kept' && r.plugins !== 'broken') say(`  .claude/settings.json에 enabledPlugins(${std.pluginsOff.join('·')}=false, 이 프로젝트에서 끔) ${r.plugins === 'created' ? '(새 파일)' : '빠진 값 더함'}`);
  if (r.context !== 'kept' && r.context !== 'broken') say(`  .claude/settings.json에 skillOverrides(${std.skillsOff.join('·')}="off")·disableClaudeAiConnectors=true(시작 문맥 줄이기) ${r.context === 'created' ? '(새 파일)' : '빠진 값 더함'}`);
  for (const d of r.settingsDiffs) say(`  .claude/settings.json 다름: ${d.key} · 기존 ${JSON.stringify(d.before)} · 표준 ${JSON.stringify(d.standard)} (그대로 둠)`);
  if (chosen) extrasStep(r.ops, { plan: require('./extras').plan({ ops: r.ops }), off: chosen.off, project });
  stackToolsStep(r.ops);
  settingsStep(project, { dir: toolsDir() }, { autoNew: settingsAutoNew });
  store().ensureDirs(store().rootFor(project));
  return r;
}

// 마침의 pm 시작(0.10.0): session.ps1 start-pm latest(가장 최근 pm 인수인계, 없으면 없이). 실패해도 설치는 성공으로 두고 한 줄 안내
function pmStartStep(project) {
  const ps1 = path.join(project, '.claude', 'skills', 'pm-ops', 'scripts', 'session.ps1');
  say('\npm 시작');
  const r = run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, 'start-pm', 'latest']);
  const lines = (r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (r.status === 0) lines.forEach((l) => say(`  ${l}`));
  else say(`  pm을 띄우지 못했습니다(종료 코드 ${r.status}). 나중에 프로젝트 폴더에서: powershell -ExecutionPolicy Bypass -File .claude\\skills\\pm-ops\\scripts\\session.ps1 start-pm latest`);
  return r.status === 0;
}

// 사람이 직접 하는 명령(로그인·폴더 신뢰)을 이 창에서 연다: 입력·출력을 그대로 넘긴다
function runHere(cmd, args = [], cwd = undefined) {
  const opts = { stdio: 'inherit', cwd };
  if (process.platform === 'win32' && CMD_WRAPPERS.includes(cmd)) {
    const q = (a) => (/[\s"&|<>^()]/.test(a) ? `"${String(a).replace(/"/g, '""')}"` : a);
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[cmd, ...args].map(q).join(' ')}"`], { ...opts, windowsVerbatimArguments: true }).status;
  }
  return spawnSync(cmd, args, opts).status;
}

function claudeLoggedIn() {
  const r = run('claude', ['auth', 'status', '--json']);
  try {
    return JSON.parse(r.stdout).loggedIn === true;
  } catch {
    return false;
  }
}

const isInside = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

// 대신할 수 없는 단계 하나: 이미 됐으면 건너뛰고, 아니면 무엇을 할지 한 줄로 알린 뒤 Enter로 이 창에서 연다(s = 나중에)
function handStep({ label, done, guide, cmd, args = [], cwd, later }) {
  if (done()) return say(`  ${label}: 됨`);
  if (flag('--yes')) return say(`  ${label}: 아직 안 됨(--yes라 건너뜀). 나중에: ${later}`);
  say(`\n  ${label}: ${guide}`);
  if (/^s/i.test(ask('  Enter = 지금 이 창에서 열기, s = 나중에:'))) return say(`  ${label}: 나중에 하세요 — ${later}`);
  runHere(cmd, args, cwd);
  return say(done() ? `  ${label}: 됨` : `  ${label}: 아직 안 됨. 나중에: ${later}`);
}

// INS-01: 이미 설치된 PC(current/deployed.json 있음)에서 quickstart는 다시 배포하지 않는다. 다시 배포하면 clone이 더 오래될 때 설치본이 내려가고
//   개발 연결도 풀린다. 확장은 extensionStep이 껍데기 해시가 같으면 건너뛴다. clone이 더 새로우면 그 { version, commit }을 돌려준다(경고는 부른 쪽이 init 앞에서, pm 결정 2026-10-20).
//   설치본의 install.ps1로 불러 설치 원본(clone)이 없어도 실패하지 않는다
function keepInstalledStep(installed) {
  say(installed.dev ? `  설치본: 개발 연결 그대로 씁니다(v${installed.version}, 다시 설치하지 않음)` : `  설치본 v${installed.version}(커밋 ${installed.commit}) 그대로 씁니다(다시 설치하지 않음)`);
  setupStep(null, { quiet: true, skipExtras: true, redeploy: false });
  let src = null;
  try {
    src = sourcePkg();
  } catch {
    // 설치 원본이 없으면 비교하지 않는다
  }
  return src && require('./deploy').newerSource(installed, src);
}

// init·quickstart 공통 CLAUDE.md 안내: init(lib/init.js)이 없으면 만들었고, 있으면 고치지 않았으니 붙일 절을 보여 준다
function claudeMdSay(project, r, note = '') {
  if (r.claudeMdState === 'create') say(`  CLAUDE.md를 만들고 운영 도구 절을 넣었습니다: ${path.join(project, 'CLAUDE.md')}`);
  else if (r.claudeMdState === 'present') say('  CLAUDE.md에 운영 도구 절이 이미 있습니다(그대로 둠)');
  else {
    say(`  CLAUDE.md가 이미 있어 고치지 않았습니다. 아래 내용을 CLAUDE.md 끝에 붙여 넣으세요(같은 내용: .claude/ops/CLAUDE.part.md${note}):\n`);
    say(r.claudeMd.trim());
  }
}

// quickstart(한 줄 설치): global → 폴더·git → init(기본값) → CLAUDE.md → 로그인·폴더 신뢰 → doctor 요약. 묻는 것은 폴더와 이름뿐
function quickstartCmd() {
  const qs = require('./quickstart');
  const home = os.homedir();
  const interactive = !flag('--yes');
  say('WY Ops 한 번에 설치: 프로젝트 폴더와 이름만 묻고 나머지는 기본값으로 합니다(세부 선택은 init 명령).');
  let project = opt('--project') ? qs.cleanPath(opt('--project'), home) : null;
  const here = isInside(process.cwd(), PKG) ? null : process.cwd();
  while (!project) {
    if (!interactive) {
      if (!here) throw new Error('--project <프로젝트 폴더>를 주세요(패키지 폴더 안에서는 설치하지 않습니다)');
      project = here;
      break;
    }
    const a = ask(`운영 도구를 붙일 프로젝트 폴더${here ? ` [Enter = ${here}]` : '(예: C:\\projects\\myapp)'}:`);
    project = a ? qs.cleanPath(a, home) : here;
    if (!project) say('  폴더 경로를 적어 주세요. 없는 폴더면 만듭니다.');
  }
  if (isInside(project, PKG)) throw new Error(`패키지 폴더(${PKG}) 안에는 설치하지 않습니다. 다른 프로젝트 폴더를 주세요`);
  // 이미 git 저장소 안의 하위 폴더면 저장소 맨 위에 붙인다(doctor·setup이 저장소 맨 위를 프로젝트로 본다)
  if (fs.existsSync(project)) {
    const top = run('git', ['-C', project, 'rev-parse', '--show-toplevel']);
    if (top.status === 0 && top.stdout.trim() && path.resolve(top.stdout.trim()).toLowerCase() !== project.toLowerCase()) {
      project = path.resolve(top.stdout.trim());
      say(`  이 폴더는 git 저장소 ${project} 안에 있어 저장소 맨 위에 붙입니다.`);
    }
  }
  // 이름·접두사·스택: 설정이 이미 있으면 그대로, 없으면 폴더 이름과 있는 파일에서
  const existing = readOps(project);
  const taken = require('./projects').others(project, os.homedir());
  let name = opt('--name') || (existing && existing.project) || null;
  const valid = (n) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(n || '');
  const defName = qs.defaultName(project);
  while (!name) {
    if (!interactive) {
      name = defName || 'project';
      break;
    }
    const a = ask(`프로젝트 이름(영문·숫자·._-)${defName ? ` [Enter = ${defName}]` : ''}:`);
    name = a || defName;
    if (!valid(name)) {
      say('  영문·숫자·._-로 적어 주세요(첫 글자는 영문·숫자).');
      name = null;
    } else if (!existing) {
      try {
        assertFreeNamespace(name, taken);
      } catch (err) {
        say(`  ${err.message}`);
        name = null;
      }
    }
  }
  if (!existing) assertFreeNamespace(name, taken);
  // 접두사(D-39 ③): 이 PC의 다른 wy-ops 프로젝트와 겹치지 않게 고른다. --prefix로 준 값이 겹치면 오류, 설정에 있는 값은 그대로(doctor가 알림)
  let prefix = opt('--prefix') || (existing && existing.rolePrefix) || null;
  if (opt('--prefix')) assertFreePrefix(prefix, taken);
  if (!prefix) {
    const base = qs.prefixFor(name);
    prefix = qs.prefixFor(name, taken);
    assertFreePrefix(prefix, taken); // 후보가 모두 겹치면 freePrefix가 겹치는 값을 돌려준다 → --prefix로 고르라고 멈춤
    if (prefix !== base) say(`  역할 접두사 ${base}는 이 PC의 다른 프로젝트와 겹쳐 ${prefix}로 정했습니다.`);
    while (interactive) {
      const a = ask(`역할 접두사(영문·숫자 1~8자 + '-') [Enter = ${prefix}]:`);
      if (!a) break;
      try {
        assertFreePrefix(a, taken);
        prefix = a;
        break;
      } catch (err) {
        say(`  ${err.message}`);
      }
    }
  }
  const stack = opt('--stack') || null;
  say(`  폴더 ${project} · 이름 ${name} · 역할 접두사 ${prefix} · 스택 ${existing ? (existing.verify !== undefined ? '있는 설정 그대로' : '있는 설정에 빠진 검증 명령만 더함') : stack || '폴더를 보고 알아냄'}`);

  say('\n[1/6] 설치본·VS Code 확장');
  progress('step global start');
  const d = require('./deploy');
  const installed = d.readDeployed(path.join(d.toolsDir(), 'current'));
  let newer = null;
  if (installed.version) {
    newer = keepInstalledStep(installed);
    progress('step global have');
  } else {
    setupStep(null, { quiet: true, skipExtras: true });
    progress('step global done');
  }
  say('\n[2/6] 프로젝트 폴더');
  progress('step folder start');
  if (!fs.existsSync(project)) {
    fs.mkdirSync(project, { recursive: true });
    say(`  폴더를 만들었습니다: ${project}`);
  }
  if (run('git', ['-C', project, 'rev-parse', '--is-inside-work-tree']).status === 0) say('  git 저장소: 있음');
  else {
    const g = run('git', ['-C', project, 'init']);
    if (g.status !== 0) throw new Error(`git init 실패: ${(g.stderr || g.stdout).trim()}`);
    say('  git 저장소를 만들었습니다(git init)');
  }
  say('\n[3/6] 운영 도구 파일·훅 설정');
  // init은 이 clone의 템플릿·버전 고정으로 만든다. 설치본(훅)보다 새로우면 어긋날 수 있어 경고만 한다(pm 결정 #1 (b) 2026-10-20)
  if (newer) say(`  주의: 설치본 v${installed.version}보다 새 clone(v${newer.version}, 커밋 ${newer.commit})입니다. 훅·생성물이 어긋날 수 있으니 install.ps1 deploy 뒤 다시 실행하세요.`);
  const r = initProject({ project, name, prefix, stack, interactive: false, settingsAutoNew: true });
  say('\n[4/6] CLAUDE.md');
  claudeMdSay(project, r);
  progress(`claudemd ${r.claudeMdState}`);
  progress('step folder done');
  // --no-finish: 로그인·폴더 신뢰·점검·VS Code 열기는 부른 쪽(설치 마법사)이 화면으로 한다
  if (flag('--no-finish')) return say('\n폴더 준비까지 마쳤습니다(--no-finish: 로그인·폴더 신뢰·점검은 하지 않음).');
  say('\n[5/6] 로그인·폴더 신뢰(대신할 수 없는 단계)');
  handStep({ label: 'Claude Code 로그인', done: claudeLoggedIn, guide: 'Enter를 누르면 브라우저가 열립니다. 로그인하고 이 창으로 돌아오세요.', cmd: 'claude', args: ['auth', 'login'], later: 'claude auth login' });
  handStep({ label: 'GitHub 로그인', done: () => run('gh', ['auth', 'status']).status === 0, guide: 'Enter를 누르면 질문이 나옵니다. 모두 Enter(기본값)로 두고 브라우저에서 로그인하세요.', cmd: 'gh', args: ['auth', 'login'], later: 'gh auth login' });
  handStep({ label: '폴더 신뢰', done: () => claudeTrusted(project) === true, guide: 'Enter를 누르면 이 창에 Claude가 열립니다. "Yes, I trust this folder"를 고르고, 입력창이 나오면 /exit 를 치세요.', cmd: 'claude', cwd: project, later: '그 폴더에서 claude 실행 → Yes → /exit' });
  say('\n[6/6] 점검');
  const results = doctorStep(project, { todos: true, quiet: true }) || [];
  say(qs.summarize(results));
  say('  자세한 점검 표: 프로젝트 폴더에서 install.ps1 doctor. 남은 손일은 승인 센터에 할 일 카드로도 올렸습니다.');
  const fin = qs.finishPlan({ interactive, skipExtension: flag('--skip-extension'), loggedIn: claudeLoggedIn(), trusted: claudeTrusted(project) === true });
  if (fin.startPm) pmStartStep(project);
  else if (fin.openCode) say('\npm은 띄우지 않았습니다(Claude 로그인·폴더 신뢰가 끝나지 않음). 끝낸 뒤 프로젝트 폴더에서: powershell -ExecutionPolicy Bypass -File .claude\\skills\\pm-ops\\scripts\\session.ps1 start-pm latest');
  if (fin.openCode) {
    run('code', [project]);
    say('\n다음: 방금 연 VS Code 창 왼쪽 막대의 WY Ops 아이콘을 누르세요. 이미 열려 있던 창이면 "Developer: Reload Window".');
  } else say(`\n다음: VS Code로 ${project}를 여세요. 이미 열려 있던 창이면 "Developer: Reload Window".`);
  process.exitCode = results.some((x) => x.level === 'fail') ? 1 : 0;
}

function main() {
  const cmd = argv[0];
  if (cmd === 'deploy') return void extensionStep(deployStep()); // 껍데기가 바뀌었으면 로컬·서버 쪽 모두 다시 설치(0.8.0 P1)
  if (cmd === 'gate') {
    // 배포 관문(lib/gate.js): 패키지 저장소만 gen·setup, --also <폴더>(여러 번)는 doctor만
    const gate = require('./gate');
    const top = run('git', ['-C', sourcePkg(), 'rev-parse', '--show-toplevel']);
    if (top.status !== 0 || !top.stdout.trim()) throw new Error(`설치 원본 ${sourcePkg()}에서 git 저장소를 찾지 못했습니다`);
    const repo = top.stdout.trim();
    const also = argv.map((a, i) => (argv[i - 1] === '--also' ? path.resolve(a) : null)).filter(Boolean);
    const r = gate.runGate({ repo: path.resolve(repo), installJs: __filename, also, say });
    const out = gate.writeReport(r, opt('--out') ? path.resolve(opt('--out')) : gate.defaultOut());
    say(`배포 관문 결과: ${r.result}${r.failed ? ` (실패 단계 ${r.failed})` : ''}. 기록: ${out}`);
    for (const n of r.notes) say(`  ${n}`);
    process.exitCode = r.result === 'deployed' ? 0 : 1;
    return undefined;
  }
  if (cmd === 'rollback') {
    const d = require('./deploy');
    if (flag('--list')) {
      // 설치본 목록(배포 시각 기준 새것부터), current 표시. 개발 연결이면 그 경로도
      const cur = d.currentTarget(d.toolsDir());
      for (const v of d.list()) say(`${v.current ? '* ' : '  '}${v.name}  v${v.version} ${v.commit} ${v.deployedAt || ''}`);
      if (cur && path.isAbsolute(cur)) say(`* current → 개발 연결 ${cur}`);
      return undefined;
    }
    const r = d.rollback({ name: argv[1] && !argv[1].startsWith('--') ? argv[1] : null });
    say(`되돌렸습니다: ${r.from || '(없음)'} → ${r.to}.`);
    // 되돌린 버전의 껍데기 해시가 설치된 확장과 다르면 다시 깐다. 실패해도 되돌리기는 그대로 두고 안내만
    try {
      extensionStep(r);
    } catch (err) {
      say(`${err.message} — install.ps1 setup으로 다시 까세요.`);
      process.exitCode = 1;
    }
    for (const n of d.ROLLBACK_NOTES) say(`  ${n}`);
    return say('VS Code에서 Reload Window를 하세요.');
  }
  if (cmd === 'doctor') {
    const project = projectRoot();
    // --todos: 남은 손일을 승인 센터 할 일 카드로도 올린다(설치 마법사 마침 화면)
    if (flag('--json')) return say(JSON.stringify(flag('--todos') ? doctorStep(project, { todos: true, quiet: true }) || [] : require('./doctor').checkAll(doctorOpts(project)), null, 2));
    const res = doctorStep(project, { todos: flag('--todos') }) || [];
    process.exitCode = res.some((r) => r.level === 'fail') ? 1 : 0;
    return undefined;
  }
  if (cmd === 'cleanup-legacy') {
    const legacy = require('./legacy');
    const settingsFiles = [path.join(projectRoot(), '.claude', 'settings.local.json')];
    const items = legacy.list(os.homedir(), { settingsFiles });
    if (!items.length) return say('정리할 옛 파일이 없습니다');
    for (const i of items) say(`  ${i.path} — ${i.what}${i.count != null ? ` (${i.count}개)` : ''}${i.inUse ? ' [아직 사용 중: 건너뜀]' : ''}`);
    if (!confirm('위 목록을 지울까요?')) return say('지우지 않았습니다');
    for (const r of legacy.remove(items.filter((i) => !i.inUse), os.homedir(), { settingsFiles })) say(`  ${r.removed ? '지움' : '건너뜀'} ${r.path}${r.reason ? ` (${r.reason})` : ''}`);
    return undefined;
  }
  if (cmd === 'quickstart') return void quickstartCmd();
  if (cmd === 'projects') return say(JSON.stringify(require('./projects').list(os.homedir())));
  if (cmd === 'detect') {
    const d = require('./detect');
    const project = path.resolve(opt('--project') || process.cwd());
    if (flag('--apply')) {
      const a = d.applyTo(project);
      if (a.missing) {
        process.exitCode = 1;
        return say(`설정(.claude/wy-ops.json)이 없습니다. 먼저 install.ps1 init으로 만드세요: ${project}`);
      }
      if (!a.changed && !a.same) return say('알아낸 것이 없어 설정을 바꾸지 않았습니다');
      const g = require('../gen-agents');
      // 이미 있는 검증 명령은 덮지 않는다(pm 결정 2026-10-18) — 판정과 다른 것만 알린다
      const v = (x) => g.verifyValue(x, (s) => s);
      const diffs = () => {
        if (a.diffs.length) say(`있는 검증 명령은 그대로 둡니다. 판정과 다른 것(바꾸려면 .claude/wy-ops.json의 verify를 직접 고침):\n${a.diffs.map((x) => `  다름: ${x.key} · 기존 ${v(x.before)} · 판정 ${v(x.detected)}`).join('\n')}`);
      };
      if (a.same) {
        say(a.diffs.length ? '채울 빈 검증 명령이 없어 설정을 바꾸지 않았습니다' : '설정의 검증 명령이 이미 폴더와 같아 바꾸지 않았습니다');
        return diffs();
      }
      const show = (v) => {
        const l = d.verifyLines(v);
        return (l.length ? l : ['(없음)']).map((s) => `  ${s}`).join('\n');
      };
      say(`알아낸 폴더: ${g.stackLabel(a.ops)}`);
      say(`바꾸기 전 검증 명령:\n${show(a.before)}`);
      say(`바꾼 뒤 검증 명령:\n${show(a.ops.verify)}`);
      diffs();
      if (a.bak) say(`원래 파일: ${a.bak}`);
      // CLAUDE.md는 사용자 파일이라 gen이 고치지 않는다(init도 파일이 있으면 붙일 내용만 출력)
      say(`CLAUDE.md의 검증 명령 목록은 직접 바꾸세요:\n${g.verifyList(a.ops)}`);
      return say('역할 파일에 반영하려면 install.ps1 gen');
    }
    const r = d.forProject(project);
    say(flag('--json') ? JSON.stringify(r) : d.describe(r).join('\n'));
    return undefined;
  }
  if (cmd === 'trust') {
    // 폴더 사용 허락(D-171 ②, lib/trust.js): --check는 읽기만. 결과는 JSON 한 줄, 허락이 없거나 기록에 실패하면 종료 1
    const project = path.resolve(opt('--project') || process.cwd());
    const t = require('./trust');
    const r = flag('--check') ? { ok: t.claudeTrusted(project) === true } : t.trustFolder(project);
    say(JSON.stringify({ project, ...r }));
    process.exitCode = r.ok ? 0 : 1;
    return undefined;
  }
  if (cmd === 'init') {
    const name = opt('--name');
    const prefix = opt('--prefix');
    if (!name || !prefix) throw new Error('init에는 --name <프로젝트 이름>과 --prefix <역할 접두사, 예: AB->가 필요합니다');
    const project = path.resolve(opt('--project') || process.cwd());
    const taken = require('./projects').others(project, os.homedir());
    assertFreePrefix(prefix, taken);
    if (!readOps(project)) assertFreeNamespace(name, taken);
    const r = initProject({ project, name, prefix, stack: opt('--stack'), interactive: !flag('--yes') });
    doctorStep(project, { todos: true });
    say('\nCLAUDE.md');
    claudeMdSay(project, r, flag('--no-principles') ? '' : ', 작업 원칙 절은 빼도 됩니다');
    trustHint(project);
    say('\n다음: VS Code에서 "Developer: Reload Window"를 실행하세요.');
    return undefined;
  }
  if (cmd === 'update') {
    const project = projectRoot();
    if (!flag('--no-deploy')) {
      // 패키지 저장소를 최신으로(빨리 감기만) → 설치 → 새 설치본의 코드로 나머지(생성 파일 갱신)를 한다
      const src = sourcePkg();
      const top = run('git', ['-C', src, 'rev-parse', '--show-toplevel']).stdout.trim();
      if (!flag('--no-pull') && confirm(`패키지 저장소(${top})를 원격에서 받을까요(git pull --ff-only)?`)) {
        const p = run('git', ['-C', top, 'pull', '--ff-only']);
        if (p.status !== 0) throw new Error(`git pull --ff-only 실패(로컬에서 고친 것이 있으면 정리한 뒤 다시): ${(p.stderr || p.stdout).trim()}`);
        say(p.stdout.trim() || '받았습니다');
      }
      const dep = deployStep();
      const next = path.join(dep.dir, 'current', 'lib', 'install.js');
      if (path.resolve(next).toLowerCase() !== path.resolve(__filename).toLowerCase() && fs.existsSync(next)) {
        const rest = argv.slice(1).filter((a) => a !== '--dev');
        const r = spawnSync(process.execPath, [next, 'update', '--no-deploy', '--project', project, ...rest.filter((a, i, all) => a !== '--project' && all[i - 1] !== '--project')], { stdio: 'inherit' });
        process.exitCode = r.status;
        return undefined;
      }
    }
    const { update, format, updateSettings, formatSettings, migrate, formatMigrate } = require('./update');
    const version = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8')).version;
    // 옛 승인 운영 정리(D-58): 승인 가드 훅·패키지 옛 역할 글. 역할 파일을 다시 만들기 전에
    say(formatMigrate(migrate({ project, dryRun: flag('--dry-run') }), flag('--dry-run')));
    say(format(update({ project, version, dryRun: flag('--dry-run') })));
    // settings.json 표준: 없는 키만 채우고 사용자가 적은 값은 그대로(init --yes와 같은 함수)
    say(formatSettings(updateSettings({ project, dryRun: flag('--dry-run') }), flag('--dry-run')));
    if (!flag('--dry-run')) extensionStep(null); // 새 설치본의 껍데기를 로컬·서버 쪽에(0.8.0 P1)
    say('다음: VS Code에서 "Developer: Reload Window"를 실행하세요.');
    return undefined;
  }
  if (cmd === 'gen') {
    // 역할 파일·pm-ops 스킬 다시 만들기(.claude/ops 원본을 고친 뒤). 생성기가 lock도 함께 맞춘다
    const project = projectRoot();
    for (const script of ['gen-agents.js', 'gen-skill.js']) {
      const g = spawnSync(process.execPath, [path.join(PKG, script), '--root', project], { encoding: 'utf8' });
      process.stdout.write(g.stdout || '');
      if (g.status !== 0) throw new Error(`${script} 실패: ${(g.stderr || '').trim()}`);
    }
    return undefined;
  }
  if (cmd === 'export') {
    const project = projectRoot();
    // 이전 전 점검: 커밋 안 된 변경·푸시 안 된 커밋은 묶음에 들어가지 않는다(git으로 옮길 것)
    const pending = gitPending(project);
    for (const line of pending) say(`[주의] ${line}`);
    say('역할 세션이 하던 일이 있으면 먼저 진행 상태를 저장하게 하세요(pm이 세션 교체 준비를 지시 → 각 세션이 인수인계 저장).');
    say('묶음은 지금 시점의 사본입니다. 동기화가 아니므로 묶은 뒤 원래 PC에서 바뀐 것은 옮겨지지 않습니다.');
    if (pending.length && !confirm('그래도 묶을까요?')) return say('묶지 않았습니다');
    const include = flag('--no-settings') ? { settingsLocal: false } : {};
    const r = require('./transfer').exportState({ project, out: opt('--out') ? path.resolve(opt('--out')) : undefined, include });
    say(`개인 이전 묶음: ${r.file} (파일 ${r.files.length}개)`);
    for (const s of r.skipped || []) say(`  뺌 ${s.kind}/${s.rel} — ${s.reason}`);
    say('\n개인 USB나 드라이브로만 옮기고, 옮긴 뒤 지우세요.');
    say('비밀값 검사는 이름표가 붙은 토큰·키 모양만 잡습니다. 이름표 없는 비밀값(비밀번호만 적힌 줄 등)은 메모리에 적지 마세요.');
    return undefined;
  }
  if (cmd === 'import') {
    const zipFile = argv[1] && !argv[1].startsWith('--') ? path.resolve(argv[1]) : null;
    if (!zipFile) throw new Error('import에는 묶음 파일이 필요합니다: install.ps1 import <zip> [--project <폴더>]');
    const r = importStep(projectRoot(), zipFile, flag('--no-settings') ? { settingsLocal: false } : {});
    if (!r) return undefined;
    say('\n새 PC에서 다시 할 일(묶음으로 옮기지 않음):');
    for (const t of NEW_PC_TODO) say(`  - ${t}`);
    return undefined;
  }
  if (cmd === 'restore') return void restoreCmd();
  if (cmd === 'host') {
    // 원격 호스트 준비(lib/host.js, 0.8.0 P3). 관리자 PowerShell에서. 끝나면 원격 창용 껍데기 확장도 깔아 둔다(P1)
    // OpenSSH 서버 설치(winget)·선택적 기능 제거는 몇 분 걸려 run의 180초 제한을 넘을 수 있다 → 30분. host가 부르는 것은 모두 .cmd 래퍼가 아님
    const hostRun = (cmd, args = []) => {
      const x = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 30 * 60 * 1000 });
      return { status: x.error ? null : x.status, stdout: x.stdout || '', stderr: x.stderr || (x.error ? x.error.message : '') };
    };
    const r = require('./host').cli({
      argv, say, confirm, run: hostRun,
      afterApply: () => extensionStep(null, { server: 'force' }),
      writeTodos: (items) => {
        let root;
        try {
          root = store().rootFor(projectRoot()); // 관리자 창은 저장소 밖(system32)에서 열리기 쉽다 → 못 찾으면 출력으로만 안내
        } catch {
          return null;
        }
        const { writeTodo } = require('./todo');
        return items.map((t) => writeTodo(root, t)).filter((w) => w.written).map((w) => w.id);
      },
    });
    if (!r.ok) process.exitCode = 1;
    return undefined;
  }
  if (cmd === 'connect') {
    // 접속 PC 준비(lib/connect.js, 0.8.0 P4). folder 기본값은 프로젝트 설정 remote.hostFolder(접속 PC에 프로젝트가 없으면 없음)
    let ops = null;
    try {
      ops = require('../vscode/opsConfig').loadOpsConfig(projectRoot());
    } catch {
      ops = null;
    }
    const r = require('./connect').connect({ alias: argv[1] && !argv[1].startsWith('--') ? argv[1] : undefined, host: opt('--host'), user: opt('--user'), folder: opt('--folder') || (ops && ops.remote && ops.remote.hostFolder) || undefined, attach: opt('--attach') || undefined, wakeRelay: opt('--wake-relay') || undefined, passphrase: flag('--passphrase'), dryRun: flag('--dry-run'), yes: flag('--yes') }, { confirm, say });
    if (!r.ok) process.exitCode = 1;
    return undefined;
  }
  if (cmd === 'global' || cmd === 'setup') {
    setupStep(cmd === 'setup' ? projectRoot() : null, { redeploy: !flag('--no-redeploy') });
    return undefined;
  }
  say('사용법: install.ps1 quickstart [--project <폴더>] [--name <이름>] [--worktree|--no-worktree] | deploy | gate [--also <폴더>] [--out <json>] | global | setup [--no-redeploy] | init --name <이름> --prefix <XX-> [--stack <id>] [--count …] [--area …] [--no-principles] [--worktree|--no-worktree] | detect [--json] | detect --apply | projects | gen | update | doctor | rollback [버전] | rollback --list | cleanup-legacy | export [--out <zip>] | import <zip> [--dry-run] | restore <zip> | host [--dry-run] | host --add-key <공개키 줄|.pub 파일> | connect <별칭> --host <이름|IP> [--user <계정>] [--folder <호스트 폴더>] [--wake-relay <주소:포트>] [--passphrase] [--dry-run]  [--yes] [--no-settings] [--project <폴더>] [--skip-plugins] [--skip-extension]');
  process.exitCode = 64;
  return undefined;
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`실패: ${err.message}`);
    process.exit(1);
  }
}

module.exports = { run, installedStubHash, protectedPending, claudeTrusted };
