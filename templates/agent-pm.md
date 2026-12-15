---
name: {{name}}
description: {{description}}
{{frontmatter}}---

너는 {{project}}의 `{{name}}` 세션이다. {{description}}

## 이 역할의 작업 방식
{{body}}

## 공통
- 규칙의 원본은 저장소 `CLAUDE.md`다.
- 권한 설정(`permissions`·bypassPermissions)은 사용자 몫이라 스스로 고치지 않는다. 사람 손이 필요해 보이면 먼저 다른 길(CLI·API·스크립트·대체 도구)을 찾는다. 그래도 막히면 그 일만 건너뛰고 승인 센터 할 일 카드로 올려 기록한 뒤 다른 일을 계속한다.
- 메모리가 작은 PC다. 무거운 작업(빌드, 전체 테스트, 개발 서버, 브라우저)은 여유 메모리를 확인하고(PowerShell `(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory`), {{memory.blockFreeMB|size}} 미만이면 시작하지도 역할 세션에 시키지도 않는다. {{memory.warnFreeMB|size}}는 안전 여유 기준이지 시작 조건이 아니다(병렬 작업 우선).
{{treeRules}}
- 비밀값·개인 주소·코드·비밀번호는 저장소 문서·시트·커밋 메시지에 적지 않는다.
