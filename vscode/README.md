# 세션 현황 · 승인 센터 (VS Code 확장)

VS Code 사이드바에서 메모리, 프로세스 그룹별 사용량, Claude 역할 세션 상태를 본다. 작업창 탭 '승인 센터'에서는 세션이 올린 git 명령 요청(커밋·푸시·PM 결정)을 승인·거부하고, 결정 요청에 답하고, 권한 요청과 할 일을 처리한다. npm 의존성과 빌드 단계가 없다.

이 문서는 확장의 동작과 **카드 요청 파일 형식**(세션이 카드를 올릴 때 쓰는 규칙)을 적는다. 설치·사용법은 패키지의 `README.md`·`MANUAL.md`를 본다. 예시의 역할 이름은 접두사 `AB-`, 승인 namespace는 `my-project`로 가정한다.

## 개발본과 설치본

이 폴더(`vscode/`)는 개발본이다. VS Code에는 껍데기 확장(`wy-ops.wy-ops`)만 설치되고, 껍데기는 설치본 `~/.wy-tools/wy-ops/current/vscode`의 코드를 불러온다. 훅도 설치본의 스크립트를 쓴다. 그래서 개발 중인 파일이 쓰는 확장에 바로 실리지 않는다.

- 설치·갱신: 패키지 저장소에서 `install.ps1 global`(처음) 또는 `install.ps1 update`/`deploy`(갱신). 커밋본(HEAD)을 버전 폴더로 꺼내고 `current`를 바꾼다. 다른 사람의 미커밋 변경은 실리지 않는다. 그 뒤 `Developer: Reload Window`. 다시 설치할 필요는 없다.
- 작업 사본을 바로 써 보려면 `install.ps1 deploy --dev`(풀려면 `install.ps1 deploy`).
- 시험: `node vscode/test/<이름>.test.js`(가짜 vscode 모듈 `test/fakeVscode.js`, Extension Development Host 없이).
- 설치본의 `deployed.json`에 버전·커밋·시각·설치 원본이 남는다.

## 세션 현황(사이드바)

| 항목 | 출처 | 주기 |
|---|---|---|
| 전체·여유 메모리 | Node `os.totalmem`·`os.freemem` | 5초 |
| 프로세스 그룹 상위 5개 | `tasklist /fo csv /nh` | 15초 |
| 세션 | `claude agents --json --all` | 10초 |
| 끊긴 SSH 접속 묶음(SSH 원격 호스트만) | 설치본 `templates/connect/ssh-orphans.ps1 -Json` | 60초 |

- 패널이 보이지 않으면 폴링을 멈춘다. 위 오른쪽 새로고침 버튼으로 바로 갱신할 수 있다.
- 세션 표는 이 창 프로젝트의 세션만 보인다(D-15, `agentsReader.splitByProject`): 이름이 `rolePrefix`(없으면 `pmRole`)로 시작하고 cwd가 저장소(`.claude/wy-ops.json`이 있는 폴더)이거나 그 아래인 세션. 다른 프로젝트의 살아 있는 세션은 표 아래 한 줄로 폴더 이름별 세션 수·메모리(세션 pid와 자식 프로세스의 WorkingSet 합, `Win32_Process` 한 번 조회, 실패하면 수만)를 보인다. 이 폴더(그 아래 worktree 포함)의 이름 없는 세션은 '다른 프로젝트' 앞에 '이 폴더(이름 없음) N개'로 따로 보인다(D-18). 저장소는 본 저장소다: worktree 폴더로 연 창도 `.claude\worktrees\` 앞부분으로 본다. 승인 센터(커밋 세션 역할 누락·세션 끝남)·활동 탭 칩·메시지 가드 훅도 같은 기준으로 이 프로젝트 세션만 본다(MP-03). 설정이 없으면 모두 보인다.
- pm(`.claude/wy-ops.json`의 `pmRole`)은 세션 표에 넣지 않고 세션 표 바로 위 pm 줄에 따로 보인다(0.10.0, `pmControl.js`, 목업 `design/pm-control/`). 아래 'pm 줄'.
- 프로세스 블록은 제목을 눌러 접을 수 있다. 접어 두면 `tasklist`를 실행하지 않고, 접힘 상태는 패널을 다시 열어도 유지된다.
- 끊긴 SSH 접속 묶음(0.11.0, `orphanCleaner.js`): `install.ps1 host`를 한 PC(`HKLM\SOFTWARE\OpenSSH` DefaultShell이 Windows PowerShell)에서만 판정한다. 관리자 창(SSH 원격 창)이면 줄 옆 [정리]가 보이고(`ssh-orphans.ps1 -Stop -Json`, 결과 `stoppedChains` 한 줄), 후보를 보면 10분에 한 번까지 저절로 끈다(자동 정리용 판정은 사이드바가 떠 있는 동안 10분마다, 프로세스 블록을 접어도 돈다). 판정 규칙(30분·지금 서버·살아 있는 접속·에이전트 호스트 관리는 남김, 끄기 직전 다시 판정)은 스크립트 한 곳에 있다. 일반 권한 창은 줄만 보이고 자동 정리하지 않는다.
- 세션은 갱신 때마다 작업 중 → 대기(대기·입력 대기·승인 대기) → 멈춤 → 오류 → 없음 순으로 다시 정렬한다. 같은 그룹 안은 `.claude/wy-ops.json`의 역할 순서다. 실행하지 않은 역할은 '없음'으로 보여 준다. 워크스페이스 루트가 저장소여야 한다.
- 입력 대기는 할 일을 마치고 다음 지시를 기다리는 상태, 승인 대기는 권한·샌드박스·선택 대화상자 응답을 기다리는 상태다(`claude agents`의 `waitingFor`로 구분). 상태 위에 마우스를 올리면 기다리는 이유가 보인다.
- 대화 기록 위치(S4 WT-06): Claude Code는 세션 실행 폴더 경로의 영문·숫자 외 문자를 `-`로 바꾼 이름으로 `~/.claude/projects/<키>/`에 기록한다. 역할 worktree(`<저장소>/.claude/worktrees/<역할>`)에서 뜬 세션은 키가 `<저장소 키>--claude-worktrees-<역할>`이다. 세션 표의 토큰·멈춤 감지는 `claude agents`의 `cwd` 키에서 먼저 찾고 없으면 저장소 키를 본다(`contextSize.transcriptFile`). 활동 탭은 저장소 키와 `<저장소 키>--claude-worktrees-*` 폴더를 함께 읽는다(`sessionActivity.transcriptDirs`, 접두를 정확히 맞춰 `my-app2` 같은 다른 저장소는 섞지 않음).
- 여유 메모리가 1GB 미만이면 막대와 문구가 경고색으로 바뀐다. 막대 위의 세로선이 1GB 기준이다.
- 소형 화면 모드: 화면이 작은 PC의 VS Code 사용자 설정에 `"wyOps.compact": true`를 넣으면(설정 화면 User 탭의 'WY Ops') 세션 현황·승인 센터·활동 탭이 터치용으로 바뀐다(버튼 40px·승인/거부 44px, 글자 12px, 단축키 표시 숨김, 세션 표는 이름 아래 한 줄, 상태 이유를 글자로 표시). 기본은 꺼짐. 이 설정은 scope `application`이라 사용자 설정에만 두고, 그 PC에서 연 로컬 창과 원격 창(Remote-SSH, 호스트의 모든 프로젝트) 모두에 걸린다. 호스트의 Remote 설정·작업 영역 설정으로는 켜고 끌 수 없고, 설정 동기화(Settings Sync)로 다른 PC에 넘어가지 않는다. 바꾸면 리로드 없이 세 화면을 다시 그린다. 예전 방식 `.claude/wy-ops.local.json`(프로젝트별)의 `ui.compact: true`도 계속 동작한다: 사용자 설정이 꺼져 있거나 없으면 이 값을 따른다(이쪽은 바꾼 뒤 Reload Window 때 반영).

### pm 줄

| 버튼 | 하는 일 |
|---|---|
| [pm 시작] | `session.ps1 start-pm latest`(가장 최근 pm 인수인계). 뜨면 붙기 터미널을 연다. 60초 안에 백그라운드 pm이 안 뜨면 오류와 [다시 시도]·[기록 보기] |
| [붙기] / [붙어서 답하기] | 통합 터미널 `<pm> 붙기`에서 `session.ps1 attach <pm>`(살아 있으면 그 터미널을 다시 보여 줌). 누를 때마다 `pm-control.log`에 '붙기: <pm> <폴더>'. 패널을 거치지 않고 pm이 바뀌면(컨텍스트 훅의 `start-pm -Force` 등) 이 터미널이 열려 있을 때만 닫고 새 pm에 다시 붙는다(pm이 둘이면 이전 pm이 멈춘 뒤). 열려 있지 않으면 새로 열지 않는다 |
| [pm 교체] | 붙기 터미널에 교체 문구(`pmControl.ROTATE_TEXT`, 새로 연 터미널이면 5초 뒤)를 넣고 네 단계를 지켜본다: 하던 일 저장(그 뒤 생긴 `~/.claude/session-data/<날짜>-<pm>[-n]-session.tmp` 중 `**Worktree:**` 머리말이 이 저장소나 그 아래인 것(머리말 없는 옛 파일은 받음, MP-02) 또는 새 pm, 10분) → 새 pm 시작(다른 sessionId의 살아 있는 pm, 60초) → 이전 pm 멈춤(새 pm이 시작을 확인한 뒤 멈춤, 5분) → 새 터미널로 붙기. 진행은 workspaceState(`wyOps.pmRotation`)에 두어 창을 닫았다 열어도 이어서 보고, 그동안 세션을 3초마다 읽는다. 여유 메모리가 `memory.blockFreeMB` 미만이면 시작하지 않는다. [다시 시도]는 실패한 단계부터(저장: 문구 다시, 새 pm: `start-pm latest -Force`, 이전 pm 멈춤: `claude stop <id>`) |
| [멈춤] | 확인 창(취소가 기본: Enter·Esc는 아무것도 안 함) 뒤 `session.ps1 stop <pm>` |
| [이전 pm 멈춤] | pm이 둘 살아 있을 때 오래된 쪽을 `claude stop <id>` |

- 컨텍스트 막대는 세션 표·`session.ps1 health`와 같은 토큰(`contextSize.js`). 기준 선은 `rotation.contextTokens`(기본 10만), 막대 끝은 기준의 1.5배. 기준 이상이면 '교체 권장'.
- pm은 백그라운드로만 띄운다(대화형 pm은 지원하지 않음, D-36). 원격 창이면 이름 옆에 '호스트 <PC 이름>'.
- 멈춘 시각은 마지막 pm 대화 기록 파일의 수정 시각. 기록(start-pm 출력·교체 단계·붙기)은 확장 로그 폴더의 `pm-control.log`([기록 보기]).
- session.ps1 출력은 UTF-8로 받으려고 `powershell -Command "[Console]::OutputEncoding=…; & '<session.ps1>' …"`로 부른다.

### 세션 멈춤 감지

백그라운드 역할 세션이 도구 한 번(셸 명령 등)에 오래 묶여 있으면 그 세션 줄 아래에 '멈춤 의심 n분 · <명령 앞부분>'이 경고색으로 보인다. 묶인 동안 세션은 다른 세션의 메시지를 받지 못한다(예: 결정 파일을 포그라운드 until 루프로 기다리는데 카드가 형식 오류라 끝나지 않음).

- 근거: 대화 기록(`~/.claude/projects/<저장소>/<sessionId>.jsonl`, worktree 세션은 위 '대화 기록 위치') 끝에서 결과가 아직 없는 마지막 도구 호출과 그 시각. 살아 있고 일하는 중(권한 대기·입력 대기 아님)인 백그라운드 세션만 본다. 대화형 세션은 사람이 보고 있으니 보지 않는다.
- 기준: `.claude/wy-ops.json`의 `stuck.minutes`(기본 10분). 원래 오래 걸리는 것(빌드·테스트·설치·컨테이너: gradle·mvn·npm test/ci/install/run build·vitest·jest·playwright·pytest·cargo·go·dotnet·docker build/compose·make 등, 하위 에이전트 Agent·Task·Workflow)은 `stuck.longMinutes`(기본 30분)를 넘어야 보인다. 예: `"stuck": { "minutes": 10, "longMinutes": 30 }`.
- pm 역할에 한 번 알린다: 승인 폴더의 결정 로그에 한 줄을 붙인다(pm 역할이 이미 감시하는 곳, 아래 '결정을 받는 방법'). 같은 도구 호출로는 한 번만이다. 결정이 아니라 알림이다.
  `{"id":"stuck-<세션 앞 8자>-<호출 뒤 8자>","kind":"stuck","session":"AB-commit","relatedSessions":["AB-pm"],"decision":"stuck","minutes":12,"tool":"Bash","command":"until [ -f …","since":"…","notice":"AB-commit 세션이 도구 한 번(Bash until [ -f …)에 12분째 묶여 있습니다(멈춤 의심). …","decidedAt":"…"}`
- 사이드바가 닫혀 있어도 확장이 1분마다 세션 상태를 읽어 알린다(사이드바가 보이면 10초 폴링이 대신한다). VS Code가 꺼져 있으면 알리지 않는다.

## 승인 센터(작업창 탭)

상태 표시줄의 '승인 대기 N'을 누르거나 명령 팔레트에서 `WY: 승인 센터 열기`를 실행한다. VS Code를 다시 열면 탭이 되살아난다. N은 대기 중인 카드(git·결정·권한·할 일)를 합친 수이고, 마우스를 올리면 종류별로 나눠서 보인다.

새 카드가 들어오면 OS 기본 알림음을 한 번 낸다(탭이 닫혀 있어도). 여러 장이 5초 안에 몰려도 한 번이고, VS Code를 켤 때 이미 쌓여 있던 카드로는 울리지 않는다. 끄려면 설정 `wyOps.approvals.sound`를 끈다(소리·알림 모두). 창을 여러 개 열면 창마다 울린다.
원격 창(Remote-SSH, `vscode.env.remoteName`이 있음)에서는 확장이 호스트에서 돌아 여기서 소리를 내면 호스트 스피커로 나간다. 그래서 원격 창은 명령 `wyOps.playLocalSound`를 부르고, 접속 PC의 작은 확장 `wy-ops.wy-ops-local`(`local-ext/`, `extensionKind: ["ui"]`, `install.ps1 connect`가 설치)이 접속 PC에서 소리를 낸다(0.8.4). VS Code가 원격·로컬 확장 호스트 사이로 명령을 넘겨준다. 그 확장이 없으면 소리 없이 VS Code 알림(카드 제목과 `승인 센터 열기` 버튼)만 뜬다. 설정 `wyOps.approvals.alert`: `auto`(기본, 로컬 창 소리·원격 창 소리+알림) · `sound` · `notification` · `both`.
원격 창에서 이 확장이 보이려면 껍데기 확장이 호스트의 `~/.vscode-server/extensions`에도 있어야 한다(`extensionKind: ["workspace"]`). `install.ps1 setup`·`deploy`·`update`는 `~/.vscode-server`가 있는 PC면 그쪽에도 설치하고, `install.ps1 host`는 첫 접속 전에 폴더를 만들어 설치해 둔다. 원격은 선택 기능이라 `host`·`connect`를 실행하지 않은 PC는 `~/.vscode-server`가 없으면 로컬에만 설치된다(MANUAL 3-5). 원격 창 터미널에서 돌려도(`code`가 remote-cli) 호스트의 데스크톱 `code.cmd`를 찾아 로컬 확장도 갱신하고, 데스크톱 `code`가 없을 때만 '확장: 로컬 설치 건너뜀'을 알린다. 그때는 호스트 로컬 VS Code 터미널에서 `install.ps1 setup`(KI-10).

- **태스크 푸시 카드**(D-49·D-52): 승인 가드를 쓰지 않는 프로젝트에서 사람이 받는 git 카드는 거의 이것이다. 태스크 하나가 끝나 최종 커밋되면 시간과 상관없이 한 장 올라온다. 보통 푸시 카드(`kind: "push"`)와 형식이 같다: `commits`에 그 태스크의 커밋 목록(최대 200개, 푸시 카드는 목록이 처음부터 펼쳐짐), `detail`에 '결정 / 실패 / 손 필요(돈·외부 서비스 변경·영구 삭제처럼 AI가 미룬 일)'를 줄바꿈으로 나눠 담는다(최대 8000자, 줄바꿈 그대로 보임). 새 카드 종류가 아니다.
- **git 명령 카드**: 커밋·푸시(파랑)와 PM 결정(노랑: 병합·`gh pr merge`, 브랜치 생성·삭제, reset, 강제 푸시, rebase, 태그 삭제). 제목 바로 아래 큰 글씨 한 줄이 무엇이 바뀌고 어떻게 되돌리는지다(요청의 `effect`, 없으면 자동 문구). 매번 [승인] 또는 [거부]를 누른다. 자동 승인은 없다. 거부할 때는 사유를 적어야 한다. 승인 가드를 쓰는 프로젝트는 전환 전까지 커밋·병합마다 이 카드를 거친다.
- **결정 요청 카드**(보라): 질문 1~4개, 질문마다 선택지 2~4개(추천 표시), 하나만 또는 여러 개 고르기, '기타' 직접 입력, 메모. 모든 질문에 답해야 [응답 전송]이 된다.
- **권한 요청 카드**: 백그라운드 세션(`claude agents`의 kind=background)이 도구 실행 권한 요청에 대한 응답을 기다릴 때 훅이 올린다. 대화형 세션이나 종류를 알 수 없는 세션은 카드 없이 평소 터미널 권한 요청 창으로 간다. [허용]은 그 한 번만, [거부]는 사유가 세션에 전달된다. 15분 안에 결정이 없으면 거부로 닫힌다.
- **할 일 카드**: 사람이 직접 할 일(콘솔 작업, 설정 수정, 직접 실행). 방법 단계와 확인 방법을 보고 처리한 뒤 [완료]를 누르면 요청 세션이 이어 간다.
- **형식 오류 카드**: 요청 파일을 읽지 못했거나 필수 칸(아래 '요청 형식')이 빠졌거나 `kind`가 없는 값인 요청. 처리 버튼이 없다. 무엇이 틀렸는지와 "요청한 세션(이름)에 다시 올리라고 pm에 알리세요"를 사람 말로 보여 준다(예: `종류(kind) 'pr'는 없는 값 · … · PR 병합은 merge`).

### 파일(저장소 밖 `~/.claude/wy-approvals/<namespace>/`)

승인 폴더는 프로젝트마다 따로다. `<namespace>`는 프로젝트 설정 `.claude/wy-ops.json`의 `approvals.namespace`(예: `my-project` → `~/.claude/wy-approvals/my-project/`). 설정이 없는 프로젝트는 `~/.claude/wy-approvals/` 바로 아래를 쓴다(예전 방식). 승인 센터 탭과 가드 훅은 각각 VS Code 워크스페이스·명령 실행 위치(cwd)로 프로젝트를 찾으므로, 한 프로젝트의 승인을 다른 프로젝트에서 쓸 수 없다. 예전 바탕 폴더에 결정 안 된 요청이 남아 있으면 탭 위에 안내가 뜬다.

| 경로 | 쓰는 쪽 | 내용 |
|---|---|---|
| `requests/<id>.json` | 요청하는 세션 | 요청 하나 |
| `decisions/<id>.json` | 확장 | 그 요청의 결정. 요청과 같은 id |
| `decisions.log` | 확장 | 결정마다 JSON 한 줄을 덧붙인다(알림용). 멈춤 의심 알림(`kind: "stuck"`, '세션 멈춤 감지')도 여기에 한 줄 |
| `sessions/<sessionId>.stuck-<도구 호출 id>` | 확장 | 멈춤 의심을 pm에 알렸다는 표시(같은 도구 호출로는 창이 여럿이어도 한 번) |
| `decisions/trust/sigs/<id>.json` | 확장 | 결정 서명(쓴 기기의 Ed25519 키). 다른 기기의 승인 센터가 이 결정을 믿는 근거 |
| `../.trust/`(바탕 폴더 `~/.claude/wy-approvals/.trust/`) | 확장 | 기기 신뢰(출처 대조, 접속 기기 N대)의 기기 명부. 호스트에 하나뿐이고 모든 프로젝트가 함께 쓴다: `devices.json` 기기 명부(서명한 뿌리·보증·해제 진술), `join/<지문>.json` 새 기기 등록 요청. 개인키와 신뢰 기준(고정한 뿌리, globalState `wyApprovals.anchors@<호스트 이름>`, 호스트마다 하나)은 각 기기의 VS Code globalState에만 있어, 이 폴더만 고쳐서는 신뢰가 생기지 않는다. 0.12.0 전의 승인 폴더별 명부(`decisions/trust/devices.json`)는 전역 명부가 없을 때 승인 센터가 한 번 가져온다(이 기기가 뿌리인 명부 → 이 기기가 고정했던 뿌리의 명부 → 뿌리가 하나뿐일 때; 같은 뿌리 명부는 합침). 옛 파일은 지우지 않는다. 명부가 없으면 처음 승인 센터를 연 로컬 창 기기가 뿌리가 되고(원격 창은 뿌리가 되지 않는다. 아래 '기기 신뢰 뿌리 다시 만들기'), 다른 기기는 탭 위 '신뢰하고 등록 요청'(뿌리 지문 비교) → 등록된 기기의 '새 기기 등록 요청' 승인(새 기기 지문 비교)으로 들어온다. 머리의 '기기 n대'에서 목록·신뢰 해제 |
| `used/<id>.json` | 가드 훅 | 그 승인으로 명령을 한 번 실행했다는 표시 |
| `message-blocks.log` | 메시지 가드 훅 | 종료된 세션에 보내려다 거부된 메시지마다 JSON 한 줄(`at`·`from`·`fromSessionId`·`to`·`toSessionId`·`toState`, 본문 없음). 1MB를 넘으면 앞 절반을 버린다. 세션 현황의 '꺼진 뒤 메시지 옴' 경고가 읽는다 |

- id는 영문·숫자·`.`·`_`·`-`로 80자 이내, 요청을 쓰는 세션이 정한다. 겹치지 않게 `<날짜>-<시각>-<세션>-<짧은 설명>`을 권한다(예: `20261006-1530-AB-pm-p2-scope`).
- 요청 파일도 임시 이름으로 다 쓴 뒤 `<id>.json`으로 이름을 바꿔 둔다. 반쯤 쓴 파일은 형식 오류 카드로 보인다.
- 요청 파일은 결정 뒤에도 지우지 않는다(최근 결정 목록이 제목을 보여 줄 때 쓴다).

#### 기기 신뢰 뿌리 다시 만들기

뿌리는 호스트 PC의 로컬 VS Code 창이 맡는다. Remote-SSH 원격 창에서도 확장은 호스트에서 돌고(`extensionKind: workspace`) 명부도 호스트 것을 보지만, 키와 고정(globalState)은 접속 PC 쪽에 있어 접속 PC마다 키가 따로다(같은 접속 PC의 로컬 창과도 함께 쓴다, KI-09에서 확인). 그래서 원격 창은 명부가 없어도 뿌리를 만들지 않고 '호스트 로컬 창에서 먼저 여세요'를 띄운다. 접속 PC를 바꾸면 새 PC의 원격 창은 새 기기로 등록하고, 안 쓰는 옛 접속 PC는 '기기' 목록에서 신뢰 해제한다. 접속 PC에도 이 도구를 설치해 로컬 창을 연 적이 있으면 그 PC는 자기 로컬 명부의 뿌리로 자기를 고정해 두어, 호스트 원격 창에서 등록된 것처럼 보이고 등록 안내가 뜨지 않는다. 이때 승인 센터가 '고정한 뿌리가 기기 명부의 뿌리와 다릅니다' 경고와 [고정 초기화] 단추를 띄운다(아래 4~6단계와 같음). 고정은 호스트(명부)마다 따로 둔다(`wyApprovals.anchors@<호스트 이름>`, D-43). 그래서 한 접속 PC가 자기 로컬 창과 호스트 원격 창을 함께 써도 한쪽을 초기화하면 다른 쪽은 그대로다. 그 호스트 고정이 아직 없으면 옛 고정(기기 단위 `wyApprovals.anchors`, 승인 폴더별 `wyApprovals.anchors:<폴더>`) 중 지금 명부 뿌리와 지문이 같은 것만 이어받고, 다른 호스트의 고정은 보지 않는다. 옛 키는 지우지 않는다. 호스트 이름이 바뀌면 고정이 없는 새 호스트로 보여 다시 등록해야 할 수 있다. 뿌리만 가진 권한은 없다(등록 승인·해제는 등록된 기기면 어느 것이든). 뿌리를 신뢰 해제하면 사슬이 끊기므로 해제하지 않는다.

이미 다른 기기가 뿌리인 명부를 호스트 로컬 창 뿌리로 바꾸는 절차(대기 중인 카드가 없을 때):

1. Remote-SSH 원격 창을 모두 닫는다.
2. 사용자가 `~/.claude/wy-approvals/.trust/devices.json`을 지운다(보호 경로라 세션은 지울 수 없다). `join/`과 각 승인 폴더의 `sigs/`는 둔다. 옛 승인 폴더별 명부(`<namespace>/decisions/trust/devices.json`)가 남아 있으면 다시 가져오므로 그것도 지운다.
3. 호스트 로컬 창에서 Reload Window → 이 창이 새 뿌리가 된다.
4. 원격 창을 열고 명령 팔레트에서 'WY: 기기 신뢰 고정 초기화'(`wyApprovals.resetTrustAnchors`)를 실행해 확인 창에서 '초기화'를 누른다(이 호스트의 고정만 지운다). 옛 뿌리 고정이 남아 있으면 그 창은 등록된 것처럼 보이면서 새 뿌리의 결정을 출처 불명으로 띄우기 때문이다.
5. 원격 창 탭 위의 뿌리 지문이 호스트 창 '기기' 목록의 지문과 같은지 보고 '신뢰하고 등록 요청'.
6. 호스트 창의 '새 기기 등록 요청'에서 지문을 비교해 승인.
7. 등록 전 서로 쓴 결정으로 남은 출처 불명 경고는 '모두 확인함'으로 정리한다. 결정 서명은 기기 지문 기준이라 다시 등록된 기기의 옛 서명은 다시 유효해진다.

### 요청 형식

공통 필드: `kind`, `session`(요청 세션 이름, 결정을 전해 받을 곳), `createdAt`, `title`, `relatedSessions`(선택, 결정을 함께 알아야 할 세션), `detail`(선택).

카드만 보고 판단할 수 있게(OPS-03) 모든 종류에 아래 세 칸이 **필수**다. 하나라도 비어 있으면(공백만 있어도) 처리 버튼이 없는 형식 오류 카드("필수 칸 없음: what, why")로 올라간다. 요청 세션이 다시 써야 한다.

| 칸 | 필수 | 내용 |
|---|---|---|
| `what` | 예 | 무엇을: 실행할 일·고를 일을 한두 문장으로 |
| `why` | 예 | 왜: 이 요청이 지금 필요한 이유 |
| `onClick` | 예 | 누르면 무슨 일: 승인·거부(또는 고른 뒤·완료 뒤)에 세션이 하는 일 |
| `cost` | 아니오 | 대가(시간·위험·되돌리기 어려움). choice는 카드가 아니라 선택지마다 쓴다(아래) |

git 명령 요청(`kind`: `commit` `push` `force-push` `branch` `delete-branch` `merge` `reset` `rebase` `tag-delete` `worktree`):

```json
{
  "kind": "commit",
  "session": "AB-commit",
  "createdAt": "2026-10-06T15:30:00+09:00",
  "title": "feat(tools): 승인 센터 2단계",
  "what": "승인 센터 2단계 파일 1개를 feature/P1에 커밋한다",
  "why": "AB-backend2 작업이 끝나 검증을 통과했다",
  "onClick": "승인: AB-commit이 아래 명령을 한 번 실행한다. 거부: 실행하지 않고 사유를 요청 세션에 전한다",
  "cost": "되돌리려면 새 커밋이 필요하다(푸시 전)",
  "effect": "feature/P1에 커밋 1개 추가(파일 1개) · 푸시 전이라 되돌리기 쉬움",
  "branch": "feature/P1",
  "command": "git commit -F .git/AB_COMMIT_MSG",
  "files": ["vscode/approvalStore.js"],
  "commits": [{ "hash": "5795e03", "subject": "feat(tools): …" }],
  "verification": "node --check 통과, 가짜 vscode 로드 통과",
  "relatedSessions": ["AB-backend2"],
  "detail": "AB-backend2 요청분"
}
```

- `command`: 실제로 실행할 명령 그대로. 가드 훅은 공백만 정리해 실행 명령과 똑같은지 비교한다. 여러 명령을 `&&`로 이을 때는 잠금 대상 명령마다 요청을 하나씩 쓴다.
- push 요청은 `commits`에 올라갈 커밋을, commit 요청은 `files`(또는 `fileCount`)와 `verification`을 채운다.
- `effect`(선택): 무엇이 바뀌고 어떻게 되돌리는지 한 줄, 200자 이내. 카드 제목 바로 아래 큰 글씨로 보인다. 짧은 명사형·단문. 예: `main에 22개 커밋 합침 · revert로 되돌림`, `feature/P1에 커밋 1개 추가(파일 1개) · 푸시 전이라 되돌리기 쉬움`. 비우면 `kind`·`branch`·`commits`·`files`·`command`로 만든다(push → `원격 feature/P1에 3개 커밋 올림 · revert로 되돌림`, `gh pr merge` → `원격 main에 22개 커밋 합침 · revert로 되돌림`, `reset --hard` → `… 작업 중 변경도 지움 · 지운 변경은 되찾기 어려움`).
- `kind`는 위 값만. PR 병합(`gh pr merge`)도 `merge`다(`pr`은 형식 오류 카드).
- 요청 파일을 쓴 직후 `vscode/approvalStore.js`의 `readRequest(파일, id)`로 읽어 결과에 `broken`이 없는지 확인한다. `broken`이 있으면 형식 오류 카드로 올라간 것이니 그 내용대로 고쳐 다시 쓴다. 예: `node -e "const s=require(process.argv[1]); console.log(s.readRequest(process.argv[2], process.argv[3]).broken || 'ok')" <설치 폴더>/vscode/approvalStore.js <요청 파일> <id>`

결정 요청(`kind`: `choice`, AskUserQuestion과 같은 모양):

```json
{
  "kind": "choice",
  "session": "AB-pm",
  "createdAt": "2026-10-06T16:00:00+09:00",
  "title": "P2 시작 범위",
  "what": "P2를 시작할 시점과 먼저 할 영역을 정한다",
  "why": "P1 QA가 끝나 다음 지시를 내려야 한다",
  "onClick": "응답 전송: AB-pm이 답대로 역할 세션에 P2 작업을 지시한다",
  "background": "P1 QA가 끝났고 남은 결함 2건은 P2 첫 주에 고칠 수 있다.",
  "relatedSessions": ["AB-planner", "AB-backend1"],
  "questions": [
    {
      "header": "시작 시점",
      "question": "P2를 언제 시작할까요?",
      "multiSelect": false,
      "options": [
        { "label": "바로 시작", "description": "결함은 P2와 함께 고친다", "cost": "P2 첫 주 일정이 이틀 늘어난다", "recommended": true },
        { "label": "결함 먼저", "description": "남은 2건을 고친 뒤 시작한다", "cost": "P2 시작이 이틀 늦어진다", "onClick": "AB-pm이 결함 2건부터 배정한다" }
      ]
    },
    {
      "header": "먼저 할 일",
      "question": "P2에서 먼저 할 영역을 고르세요.",
      "multiSelect": true,
      "allowOther": true,
      "options": [
        { "label": "알림", "cost": "백엔드 2명 1주" },
        { "label": "통계", "cost": "백엔드 1명·프론트 1명 1주" },
        { "label": "모바일 화면", "cost": "프론트 2명 1주" }
      ]
    }
  ]
}
```

- `questions` 1~4개, 질문마다 `options` 2~4개(`label`은 질문 안에서 겹치지 않게). `header`는 짧은 라벨(24자 이내).
- `multiSelect`(기본 false), `allowOther`(기본 true: '기타' 직접 입력 칸을 보여 준다), `recommended`(선택지에 '추천' 표시).
- 선택지마다 `cost`(그 선택의 대가, 문자열)가 **필수**다. 빠지면 형식 오류 카드("필수 칸 없음: 1번 질문 선택지 cost(통계)")가 된다. 선택지별 `onClick`(그것을 고르면 하는 일)은 선택이고, 없으면 카드의 `onClick`을 보여 준다.

할 일 요청(`kind`: `todo`, 사람이 직접 할 일. OPS-02 ③):

```json
{
  "kind": "todo",
  "session": "AB-browser",
  "createdAt": "2026-10-07T10:00:00+09:00",
  "title": "호스팅 콘솔 2단계 인증 직접 처리",
  "what": "호스팅 콘솔의 2단계 인증을 사람이 직접 통과한다",
  "why": "자동화 브라우저로는 2단계 인증 코드를 받을 수 없다",
  "onClick": "완료: AB-browser가 도메인 설정을 이어 간다",
  "steps": ["전용 Chrome에서 콘솔 로그인 창을 연다", "휴대폰 인증 앱의 코드를 넣는다"],
  "check": "콘솔 대시보드의 프로젝트 목록이 보이면 된다"
}
```

- `steps`: 방법 단계(최대 20개). `check`(선택): 끝났는지 확인하는 방법.
- 카드의 [완료](메모 선택)를 누르면 결정 `decision: "done"`이 생긴다(`note`에 메모). 요청 세션은 아래 '결정을 받는 방법'대로 `decisions/<id>.json`을 기다렸다가 이어 간다. 대화창으로 따로 알릴 필요가 없다.
- 요청 세션이 이미 종료됐으면 카드에 '세션 종료됨'이 붙는다. [완료]는 눌러도 되지만, 이어 갈 세션이 없으니 pm 역할이 다시 배정한다.
- 권한 요청 카드(`permission`)와 분류기 거부 할 일 카드(`denied-<키>`)는 `hooks/wy-permission.js`가 쓴다. 세션이 직접 쓰지 않는다. 분류기 거부 카드는 세션 cwd가 본 저장소(worktree면 `.claude/worktrees/<이름>` 앞부분)와 다르면 `cwd` 칸과 '실행 폴더' 단계를 넣고, `command` 앞에 폴더 이동(Bash `cd '<cwd>' && `, PowerShell `Set-Location -LiteralPath '<cwd>'; `)을 붙인다(S5: worktree 세션의 `git merge`를 본 저장소에서 실행한 일).

### 결정 형식

`decisions/<id>.json`은 임시 파일에 다 쓴 뒤 이름을 바꿔 생긴다. 그래서 **파일이 보이면 완성된 결정**이고 `done: true`가 들어 있다(`*.tmp`는 무시한다).

```json
{
  "id": "20261006-1600-AB-pm-p2-scope",
  "kind": "choice",
  "session": "AB-pm",
  "relatedSessions": ["AB-planner", "AB-backend1"],
  "decision": "answered",
  "answers": [
    { "question": "P2를 언제 시작할까요?", "header": "시작 시점", "selected": ["바로 시작"], "other": null },
    { "question": "P2에서 먼저 할 영역을 고르세요.", "header": "먼저 할 일", "selected": ["알림"], "other": "로그인 화면 다듬기" }
  ],
  "note": "결함 2건은 AB-qa 재확인 후 닫기",
  "by": "user",
  "decidedAt": "2026-10-06T07:05:12.345Z",
  "done": true
}
```

- 할 일 결정은 `decision: "done"`과 `note`가 들어 있다.
- git 명령 결정은 `decision`이 `approved` 또는 `rejected`이고, `reason`(거부 사유)과 `command`(요청의 명령 그대로, 커밋 본문 줄바꿈 포함)가 들어 있다. 가드 훅은 이 값과 실행 명령의 공백을 정리해 비교한다.
- `decisions.log`에는 같은 결정이 한 줄로 붙는다: `{"id":"…","kind":"choice","session":"AB-pm","relatedSessions":[…],"decision":"answered","decidedAt":"…"}`

### 결정을 받는 방법(기다리지 않아도 되게)

요청한 세션은 요청 파일을 쓴 뒤 결정을 기다리며 멈춰 있을 필요가 없다. 결정 파일은 지워지지 않으니 나중에 읽어도 된다.

#### 자동으로 깨어남(0.7.2, Stop 훅 `wy-decision-wake.js`)

결정이 기록되면 그 결정의 `session`인 세션이 스스로 깨어 다음 턴을 시작한다. 감시(Monitor)를 걸 필요가 없고, 리로드·세션 교체 뒤에도 다음 턴부터 다시 동작한다.

- 동작: 매 턴이 끝날 때(Stop) Claude Code가 이 훅을 백그라운드로 띄운다(`async` + `asyncRewake`). 훅은 `decisions.log`를 2초마다 보다가 이 세션 앞 줄이 붙으면 한 줄 요약을 stderr에 쓰고 종료 코드 2로 끝난다. Claude Code는 그 요약을 system reminder로 보여 주며 쉬던 세션의 턴을 시작한다. 요약: `- <id> · <kind> · <decision> · <선택값·메모·거부 사유 앞부분>`. 자세한 내용은 `decisions/<id>.json`을 읽는다.
- 대상: 줄의 `session`이 이 세션 이름(`claude agents --json`의 name)인 결정. 멈춤 알림(`kind: "stuck"`)은 `relatedSessions`(pm 역할)를 깨운다. `relatedSessions`의 다른 결정은 깨우지 않는다(pm이 전한다).
- 한 번만: `sessions/<sessionId>.wake.json`에 로그를 어디까지 읽었는지 남긴다. 처음 뜬 세션은 로그 끝에서 시작해 지난 결정을 몰아 알리지 않는다. 깨운 턴 동안 들어온 결정은 그 턴이 끝난 뒤 다음 훅이 바로 알린다.
- 음성 요청(A4, D-55): 같은 대기가 `~/.claude/wy-ops-inbox/<namespace>/requests.log`(`session.ps1 ask`가 `{id,at,to,text,from}` 한 줄을 덧붙임)도 본다. `to`가 이 세션 이름이면 `- [음성 요청] <id> · <본문>`으로 깨운다. 읽은 위치는 `sessions/<sessionId>.wake-inbox.json`에 따로 두고, 한 번만·재알림 규칙은 결정과 같다. 세션이 처음 턴을 마치기 전에 들어온 요청은 알리지 않으므로 pm이 시작할 때 `.done` 없는 요청을 직접 읽는다(MANUAL 3-5b).
- 세션당 대기 1개: `sessions/<sessionId>.wake.lock`(대기 프로세스 pid). 살아 있는 대기가 있으면 새로 뜬 훅은 바로 끝난다. 세션이 끝나면(`claude stop`·창 닫기) Claude Code가 대기를 함께 끝낸다.
- 시간 상한: 훅 `timeout` 86400초(24시간). 24시간 동안 턴이 한 번도 없으면 대기가 끝나고, 다음 턴부터 다시 건다.
- 깨우지 못하는 경우: 세션이 꺼져 있음(결정 파일만 남고, pm이 `session.ps1 start`로 전한다), 설치 전 세션(`install.ps1 setup`이 settings.local.json에 훅을 넣은 뒤 새로 뜬 턴부터), 도구 하나에 오래 묶인 세션(그 도구가 끝난 뒤 알림을 본다).
- 실측(2026-10-09, Claude Code 2.1.295): 쉬는 interactive·백그라운드(`claude --bg`) 세션 모두 결정 1초 안에 새 턴 시작. 대기가 10분(훅 기본 시간 상한)을 넘어도 깨움.

아래 수동 방법은 훅이 없는 세션이나 다른 세션 앞 결정까지 보는 pm에게만 필요하다.

- **id 하나를 기다릴 때**(요청한 세션이 직접): `decisions/<id>.json`이 생길 때까지 확인한다. 예(Bash, Monitor의 until 루프):
  `until [ -f ~/.claude/wy-approvals/my-project/decisions/<id>.json ]; do sleep 5; done; cat ~/.claude/wy-approvals/my-project/decisions/<id>.json`
- **모든 결정을 감시할 때**(pm 역할): `decisions.log`에 새 줄이 붙는지 본다. 예:
  `tail -n 0 -F ~/.claude/wy-approvals/my-project/decisions.log`
  새 줄의 `session`·`relatedSessions`를 보고, 그 세션이 종료돼 있으면 재시작해서(`session.ps1 start <역할> "<결정 요약>"`) 결정 파일 경로와 요약을 전한다.
  `kind: "stuck"` 줄은 결정이 아니라 멈춤 의심 알림이다(결정 파일 없음, 세션을 재시작하지 않는다). `notice`대로 그 세션을 살핀다(사용자에게 `claude attach`를 권하거나, 막힌 원인을 풀거나, 필요하면 세션을 멈추고 다시 띄운다).
- 가드 훅은 승인 파일을 **읽는** 셸 명령(cat·ls·tail·test·감시 루프)은 통과시키고, **쓰는** 명령만 막는다.

### 세션별 사용 규칙(초안)

- **커밋 역할**(`wy-ops.json`의 `commitRole`): 가드를 쓰지 않는 프로젝트(D-49)는 작업마다 커밋·병합하고, 푸시만 태스크마다 푸시 카드로 받는다. 가드를 쓰는 프로젝트는 잠금 대상 git 명령마다 git 요청 파일을 쓰고 결정을 받은 뒤, approved면 `command`를 그대로 실행한다. rejected면 실행하지 않고 `reason`을 요청 세션과 pm 역할에 전한다. 승인은 결정 후 60분 안에 한 번만 쓸 수 있다. PM 결정 종류는 요청 전에 pm 역할에 알린다. 반드시 `--agent <커밋 역할>`로 실행한 세션이어야 한다(가드 훅이 agent_type을 본다).
- **pm 역할**(`pmRole`): 사용자에게 물을 결정은 choice 요청으로 올리고 `decisions.log`를 감시한다. 결정이 오면 `session`·`relatedSessions`에 전하고, 확정된 결정은 결정기록 문서(`wy-ops.json`의 `docs`) 담당 역할이 기록하게 한다.
- **다른 역할 세션**: git 명령 요청은 쓰지 않는다(커밋 역할에 커밋을 요청한다). 사용자 판단이 필요한 결정은 pm 역할에 `[결정 요청]`으로 보내고, pm 역할이 choice 요청으로 올린다.
- **모든 세션**: `decisions/`·`decisions.log`·`used/`·설치 폴더에 쓰지 않는다. 결정 파일은 Read 도구나 읽기 명령으로 본다. 확장을 고칠 때 가드 훅이 막는 셸 명령(보호 경로가 들어간 node·sed 스크립트 등)은 쓰지 말고 Edit 도구로 고친다.

## 승인 가드 훅

`hooks/wy-approval-guard.js`는 Bash·PowerShell 도구의 PreToolUse 훅이다.

D-49부터 이 도구 저장소는 가드를 등록하지 않는다. 커밋·병합은 커밋 역할이 작업마다 카드 없이 하고, 푸시는 태스크가 끝날 때 올리는 푸시 카드를 승인받은 뒤에만 한다(역할 규칙, D-52). 가드를 이미 등록해 쓰는 프로젝트는 전환할 때까지 아래 방식 그대로다. 그런 프로젝트들이 설치본의 이 파일을 직접 부르므로, 전환이 끝날 때까지 파일은 지우지 않는다. 가드가 없는 프로젝트에서는 승인 파일·설정 파일 보호가 settings의 Edit deny뿐이고, 셸로 쓰는 것은 역할 규칙으로만 막는다.

- 잠금 대상 git 명령(commit, push, 강제 푸시, 브랜치 생성·삭제, merge·`gh pr merge`, reset, rebase, 태그 삭제)은 `--agent <커밋 역할>`로 실행한 세션만 실행할 수 있다. agent_type이 없는 세션도 거부한다. 조회 명령(status, log, diff 등)은 누구나 쓴다.
- 같은 일을 하는 다른 하위 명령도 그 종류로 잠근다: pull → merge 또는 rebase(`--rebase`/`--no-rebase`는 마지막 것, 없으면 `-c pull.rebase`), cherry-pick·revert·am·commit-tree·quiltimport·subtree add/merge/pull(split은 `--rejoin`·`-b`일 때) → commit, update-ref·symbolic-ref 쓰기·fetch의 `a:b` 대상(`--stdin`·`--refmap` 포함)·fast-import → branch(`-d`는 브랜치 삭제), send-pack·http-push·subtree push → push, filter-branch·history·replay → rebase, worktree add/remove/prune/move/unlock/repair → worktree(add `-b`·`-B`·`--orphan`은 branch). worktree list·lock은 통과.
- git을 감싸 실행해도 같은 판정이다: env·exec·sudo·time·nohup·nice·timeout·stdbuf·xargs·Start-Process(saps)·start·call, `bash`/`sh -c`·`cmd /c`·`powershell -c`/`-EncodedCommand`·iex의 명령 문자열.
- git 별칭(`-c alias.*`·`GIT_CONFIG_*` 환경 변수·`git config`로 쓴 별칭)과 내장이 아닌 하위 명령(`git lfs`·`git flow` 등), 실행 설정(`-c core.pager=…` 등)이 붙은 git, 셸 별칭(alias·Set-Alias·doskey)으로 git을 부르는 것은 무엇을 실행할지 판단할 수 없어 모든 역할(커밋 역할 포함)에서 거부한다. 정식 하위 명령을 따로 쓴다. git lfs를 쓰는 저장소는 아직 지원하지 않는다.
- 가드는 실수를 막는 안전띠다. 명령 문자열을 분석해 판정하므로, 이 방식으로 못 막는 형태가 남아 있다(D-41, 가드는 S3 배포 뒤 동결).
- 커밋 역할이라도 같은 종류·같은 명령의 승인 결정(결정 후 60분 이내, 아직 안 씀)이 없으면 거부하고, 요청 파일을 쓰라는 사유를 돌려준다.
- `merge --abort`, `rebase --abort`처럼 되돌리는 명령은 잠그지 않는다.
- 승인 파일(모든 namespace의 decisions·decisions.log·used·sessions·message-blocks.log), 설치 폴더(`~/.wy-tools`), 프로젝트 설정(`.claude/wy-ops.json`·`wy-ops.local.json`·`settings.local.json`)에 쓰는 셸 명령을 막는다: 그 경로로의 리다이렉트(`>`·`>>`), 쓰기 명령(cp·mv·rm·tee·Set-Content·Out-File·Remove-Item 등, `sed -i`, `find -delete`/`-exec`), 그 경로가 나오는 명령 안의 다른 리다이렉트·쓰기 명령(변수 경로 우회 방지), 쓰기 API(writeFileSync·appendFile·rename·unlink, open(…, 'w'/'a'), os.remove, Set-Content 등)나 난독화(eval·계산된 이름·getattr 등)를 쓰는 인터프리터 코드. 읽기 API(readFileSync·require·JSON.parse, json.load(open(…)), Get-Content·ConvertFrom-Json)만 쓰는 node·python·PowerShell 코드와 cat·ls·tail·test·`git add/diff` 같은 읽기, 설정을 안에서 읽는 스크립트 실행(`session.ps1`, `gen-agents.js`, `deploy.js`)은 통과한다. 판단할 수 없는 코드는 막는다. 설정 변경은 내용을 pm 역할에 보내 사용자가 직접 고친다.
- node·python 등의 코드(`-e`·`-c` 인자와 `<<EOF` 본문)는 쓰기 호출(writeFileSync·renameSync·rmSync, open(…, 'w'/'a'), Path(…).write_text, os.replace, shutil.* 등)마다 대상 경로를 풀어 본다(문자열·`+`·`/`·path.join·os.path.join·Path·홈 디렉터리·코드 안에서 정한 변수). 대상이 모두 보호 경로 밖이면 내용에 보호 경로 이름이 들어 있어도 통과한다(예: 결정기록 문서에 덧붙이는 python). 대상을 풀 수 없거나(반복문 변수·환경 변수·인자), 알아보지 못한 쓰기 API(별칭·subprocess)가 남으면 막는다. `cat`·`tee`의 here-doc 본문은 데이터라 명령으로 보지 않는다(bash 등 셸의 본문은 명령으로 본다).
- 요청 폴더(`requests/`)는 보호 대상이 아니다. 셸에서 임시 이름(`<id>.json.part`)으로 쓰고 `mv`·renameSync·os.replace로 `<id>.json`으로 바꾸는 절차, `cd …/requests` 뒤 상대 경로로 쓰는 것도 통과한다(`..`로 거슬러 오르면 막는다).
- 승인 폴더는 명령의 cwd가 속한 프로젝트 것을 쓴다(위 '파일' 참고).
- 훅은 오류·시간 초과 때 통과시키는 특성이 있어서, 이 스크립트는 판단하지 못하면 종료 코드 2로 막는다. 다만 설정에 적힌 스크립트 경로가 없거나 `node`를 못 찾으면 Claude Code가 훅을 건너뛴다(통과).
