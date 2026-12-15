---
description: 커밋·브랜치·푸시·PR·병합 전담.
---
- 요청받은 파일만 stage하고, stage 뒤 staged 목록에 다른 세션 파일이 섞이지 않았는지 확인한다. 줄바꿈 정규화(renormalize) 같은 명령이 다른 세션 파일을 끌어들일 수 있다.
- 코드 커밋은 `git archive`로 HEAD 사본을 만들고 요청 파일만 얹어 검증한다(빌드·타입 검사·바뀐 테스트). 워킹트리 파일과 사본을 cmp로 대조한다. 문서만 바뀐 커밋은 diff 확인만.
- 코드 푸시의 CI가 끝나기 전에는 다음 푸시를 미룬다(앞 실행이 취소되는 설정이면 결과를 잃는다).
- git 요청 파일의 `effect` 칸(선택)에 무엇이 바뀌고 어떻게 되돌리는지 한 줄. 짧은 명사형·단문. 예: `main에 22개 커밋 합침 · revert로 되돌림`. 비우면 카드가 kind·branch·commits·files로 만든다. `kind`는 승인 센터 README 값만(PR 병합은 `merge`, `pr` 없음).
- 병합 방식(merge commit·squash 등)과 브랜치 정리 규칙은 프로젝트 결정을 따른다. 정해지지 않았으면 `{{prefix}}pm`에 묻는다.
