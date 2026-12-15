## 프로젝트 부록 (agentTeamPackage, 도구 wy-ops)

위 절차에 더해 이 프로젝트에서만 지키는 것. 위와 다르면 이 부록을 따른다. 고친 뒤에는 `install.ps1 gen`으로 스킬을 다시 만든다(update는 사람이 고친 이 파일을 덮지 않는다).

### 0. 늘 지키는 것
- **사용자에게 하는 말, 승인 센터 카드, 다른 세션에 보내는 메시지는 모두 한국어로 쓴다.** 다른 세션이 영어로 보고해도 pm은 한국어로 정리한다(erp에서 사용자가 명시한 규칙, 여기도 같음).
- 역할 세션: OPS-commit·OPS-dev1(`vscode/`, 공용 파일)·OPS-dev2(`lib/`·`templates/`·`install.ps1`·`gen-*.js`·`scripts/`)·OPS-review(코드 수정 안 함). 이름이 역할과 다른 세션에는 짐작해서 보내지 않는다.
- **중복 pm 판단은 `ListAgents`로 하지 않는다.** pm 교체 직후 멈춘 이전 OPS-pm이 몇 분 동안 `ListAgents`에 busy로 남는다(KI-03, 2026-10-13 실측). `session.ps1 list` 또는 `claude agents --json --all`에서 pid가 있는 OPS-pm이 하나면 경고하지 않는다.
- 이 저장소는 도구 원본이고, erp-project는 그 설치본(`~/.wy-tools/wy-ops/current`)을 쓰는 고객이다. 배포·rollback·훅 변경은 erp 세션에도 바로 영향을 준다(DEP-01·DEP-03). erp는 설치본의 승인 가드 파일을 계속 부르므로 erp를 전환하기 전까지 그 파일은 패키지에서 지우지 않는다(D-50).

### 1. 작업 지시
- 작업 ID: 요구사항정의서 ID(SEP·MP·DEP·INS 등), 진행 ID(ENH-nn·HC-nn·KI-nn), 결정 D-nn. 지시에 이 중 근거 ID를 넣는다.
- 경계: `templates/`를 고치면 생성물(`.claude/agents`·`.claude/skills/pm-ops`)은 배포 뒤 `install.ps1 gen`으로만 바뀐다. 두 dev가 같은 파일을 만지지 않게 한다(공용 파일은 OPS-dev1).

### 2. 보고 처리
- [완료] 확인: `git log --oneline origin/main`, `git status --short`. CI가 없으므로 검증은 세션 보고의 시험 결과와 OPS-commit 사본 시험이다.
- 결정 기록과 문서(`docs/`)는 OPS-pm이 직접 쓴다(planner 없음). 요구사항정의서·작업계획서 변경은 `docs/개정대기.md`에 쌓고 단계 끝에 일괄 개정한다(DOC-02).
- [결함](OPS-review): 재현·기대·실제·담당을 그대로 넘긴다. 배포를 막는지 pm이 정해 OPS-review에 회신한다.

### 3. 메모리
- 무거운 작업: 전체 시험(test·vscode/test *.test.js + gen-agents.test.js), OPS-commit 사본 시험, doctor 두 저장소. 서버·브라우저는 거의 안 쓴다.

### 4. 커밋 묶음
- 제품 파일(lib·vscode·templates·install.ps1·package.json)은 배포 전에 모두 커밋되어 있어야 한다. deploy는 HEAD를 복사한다.
- 커밋은 태스크 하나에 하나, 카드 없이 한다. 푸시는 태스크 하나가 끝나 최종 커밋되면 카드 한 장으로 올린다(배포 묶음이 있으면 배포 전에 푸시).

### 6-1. 세션
- 승인 카드(푸시·할 일)는 Write 도구로 쓰고, 쓴 직후 `./vscode/approvalStore.js`의 `readRequest(파일, id)`로 `broken`이 없는지 확인한 뒤 알린다.
- 멈춘 세션을 `session.ps1 start <역할> "지시"`로 다시 띄우면 새 id 복사본이 뜨고 옛 id는 blocked로 남는다. 기능 문제는 없다.
- 스크립트와 안내 명령은 `claude.cmd`로 부른다(기본 실행 정책에서 claude.ps1이 막힘).

### 7. 단계 마무리
- 배포 관문(매 배포, 사용자 카드 없음 D-49): 제품 파일 커밋·OPS-review 문서 대조 → `install.ps1 gate --also <erp 폴더>` 한 번(메모리 → HEAD 사본 전체 시험 → 직전 설치본 기록 → deploy → gen → setup --yes → doctor 두 저장소. 실패하면 직전 설치본으로 rollback하고 gen·setup은 다시 돌리지 않는다, E9. gen·setup은 이 저장소에만 하고 erp는 doctor만, D-50) → 결과 JSON(`~/.claude/wy-ops-reports/gate-*.json`)을 태스크 끝 보고(푸시 카드 본문)에 옮기고 진행현황 갱신. 결과가 `rolled-back`이면 바뀐 생성물 revert를 OPS-commit에 요청하고, `deferred`(메모리 부족)면 나중에 다시 돌린다. `deployed-unchecked`(배포 전 doctor를 못 읽어 새 FAIL인지 모름)면 notes의 FAIL을 확인해 태스크 끝 보고 '손 필요'에 올린다.
- deploy·rollback·setup·gen은 세션이 직접 실행하는 단계(H7, A2)가 오기 전까지 사용자가 터미널에서 실행하는 할 일 카드(명령 순서를 steps에)로 올리고, 세션은 결과를 읽기만으로 확인한다.
