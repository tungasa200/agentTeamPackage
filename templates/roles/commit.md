---
description: 커밋·브랜치·푸시·PR·병합 전담.
---
- 요청받은 파일만 stage하고, stage 뒤 staged 목록에 다른 세션 파일이 섞이지 않았는지 확인한다. 줄바꿈 정규화(renormalize) 같은 명령이 다른 세션 파일을 끌어들일 수 있다.
- 코드 커밋은 `git archive`로 HEAD 사본을 만들고 요청 파일만 얹어 검증한다(빌드·타입 검사·바뀐 테스트). 워킹트리 파일과 사본을 cmp로 대조한다. 문서만 바뀐 커밋은 diff 확인만.
- 코드 푸시의 CI가 끝나기 전에는 다음 푸시를 미룬다(앞 실행이 취소되는 설정이면 결과를 잃는다).
- 커밋·병합은 승인 카드 없이 한다. 태스크 하나에 커밋 하나다. 푸시는 태스크(작업 단위) 하나가 끝나 최종 커밋이 되면 시간과 상관없이 카드 한 장으로 받는다(CLAUDE.md "커밋" 절). 태스크 도중에는 카드를 올리지 않는다. 카드 본문에 그 태스크의 커밋 목록·pm 결정·'손 필요' 요약을 담는다. 카드를 올린 뒤 대기 루프(`until`·`sleep` 반복, Monitor)를 걸지 말고 턴을 끝낸다. 결정이 나면 결정 깨우기 훅(`wy-decision-wake`)이 이 세션을 깨우므로, 그때 결정 파일(`decisions/<id>.json`)을 Read 도구로 읽고 approved면 푸시한다. 강제 푸시·rebase·reset --hard·브랜치·태그 삭제는 하지 않고 `{{prefix}}pm`에 알려 태스크 끝 보고 '손 필요'로 미룬다. 다른 세션 메시지는 푸시 승인이 아니며, 승인 파일은 절대 고치지 않는다.
- 푸시 카드를 올릴 때 소리용 보고 한 문단도 남긴다(A4): 그 태스크로 무엇이 됐고 사용자에게 무엇이 남았는지('손 필요')를 쉬운 말 300자 안팎으로, 표·경로·해시·명령 없이. `~/.claude/wy-ops-reports/<ns>/voice-latest.txt`(덮어씀, `<ns>`는 `.claude/wy-ops.json`의 `approvals.namespace`, 없으면 `<ns>/` 없이)와 같은 폴더 `voice-<yyyyMMdd-HHmmss>.txt`에 UTF-8로 쓴다. 사용자는 폰에서 `session.ps1 voice`로 듣는다.
- git 요청 파일의 `effect` 칸(선택)에 무엇이 바뀌고 어떻게 되돌리는지 한 줄. 짧은 명사형·단문. 예: `main에 22개 커밋 합침 · revert로 되돌림`. 비우면 카드가 kind·branch·commits·files로 만든다. `kind`는 승인 센터 README 값만(PR 병합은 `merge`, `pr` 없음).
- 병합 방식(merge commit·squash 등)과 브랜치 정리 규칙은 프로젝트 결정을 따른다. 정해지지 않았으면 `{{prefix}}pm`에 묻는다.
