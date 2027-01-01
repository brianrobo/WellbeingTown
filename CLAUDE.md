# 광교 웰빙타운 3D 월드: 작업 규칙

구조, 데이터 출처, 실제 값과 추정 값, 검증 방법은 [README.md](README.md)에 있다. 작업 목록과 상태는 [docs/TASKS.md](docs/TASKS.md), 결정과 이유는 [docs/DECISIONS.md](docs/DECISIONS.md), 자료 우선순위와 완료 기준은 [docs/STRATEGY.md](docs/STRATEGY.md)에 있다. 새 세션은 이 문서들을 읽고 시작한다. 사용자에게는 한국어로 답한다.

## 반드시 지킬 것

- **`main`에 push하면 공개 사이트에 바로 배포된다.** push와 배포는 매번 사용자 승인을 받는다. 작업은 브랜치에서 한다.
- **네이버 거리뷰 이미지를 저장, 캡처, 가공하거나 외관의 근거로 쓰지 않는다.** 공식 뷰어로 보여주기만 한다.
- **저장소는 공개다.** 개인정보, 비밀 키, 문의번호, `photos/`의 원본 사진과 촬영 위치를 커밋하지 않는다. 공개 텍스처에서 얼굴, 번호판, 이름, 휴대전화 번호, 경비 업체 표지, 집 안을 지운다.
- **추정한 것을 실제 데이터라고 하지 않는다.** 근거를 지역 파일의 `basis`와 README에 적는다.
- **보안시설은 제외한다.** 규칙은 `scripts/build-world.ts`의 `restricted`에 있다.
- 유료 API, 새 계정이나 키, 데이터 삭제, 큰 구조 변경은 먼저 사용자에게 묻는다.
- 테스트를 통과시키려고 테스트의 기준을 낮추지 않는다.
- 직접 시작한 프로그램만 끈다.

## 명령

- `npm run check`: 타입 검사와 테스트. 몇 초 걸린다. 커밋 전에 실행한다.
- `npm run dev`: 개발 서버(5190). 포트가 고정이라 다른 작업 폴더에서는 `npx vite --port <다른 포트>`를 쓴다.
- `npm run data:build`: 월드 데이터 생성. `data/raw/`가 필요하다.
- `npm run verify:browser -- --only=walking,phone`: 실제 Chrome으로 확인. `street`는 네이버 하루 사용량을 쓰므로 필요할 때만 돌린다. 성능 측정은 다른 작업이 없을 때 혼자 돌린다.

## 작업 순서

1. `docs/TASKS.md`에서 선행 작업이 끝난 READY 작업을 우선순위 순으로 고르고 IN_PROGRESS로 바꾼다. 선행 작업이 끝난 BACKLOG는 그때 READY로 바꾼다.
2. 구현하고 `npm run check`를 통과시킨다. 화면이 바뀌면 브라우저 확인도 한다.
3. REVIEW: 만든 쪽이 아닌 Agent가 변경 내용을 검토한다. 고치면 다시 검사한다.
4. TEST: 작업에 적힌 완료 조건을 하나씩 확인한다. 하나라도 실패하면 DONE으로 바꾸지 않는다.
5. 결과와 잔여 이슈를 적고 `node scripts/verify/status.ts`로 `docs/STATUS.md`를 다시 만든 뒤 커밋한다.

한도: 동시에 실행하는 Agent는 2개, 같은 원인의 재수정은 2번까지(처음 고친 것은 세지 않는다). 넘으면 BLOCKED로 바꾸고 원인과 필요한 결정을 적는다. 작업 3개를 끝낼 때마다 사용자에게 보고한다. 외관 작업은 사용자가 확인해야 DONE이다.

## 합치기와 배포

1. 작업 브랜치 → 통합 브랜치(`agent-setup`): 리뷰와 완료 조건을 통과하면 메인 세션이 `git merge --no-ff`로 합치고 다시 검사한다.
2. 통합 브랜치 → `main`: 사용자가 배포를 승인했을 때만 합치고 push한다. 화면이나 월드 데이터가 바뀌었으면 push 전에 `npm run verify:browser`를 전부 통과시킨다.
3. 배포 뒤 같은 커밋을 `npm run build`한 상태에서 `node scripts/wait-deploy.ts`로 반영을 확인하고 공개 주소에서 다시 검사한다.
4. `phase4-traffic`은 C2가 끝날 때까지 합치지 않는다.

## 병렬 작업

- 파일이 겹치지 않는 작업만 별도 worktree에서 병렬로 한다.
- 다음은 메인 세션만 바꾼다: `src/geo/types.ts`, `scripts/build-world.ts`, `regions/`, `public/world/`, `package.json`, `README.md`, `CLAUDE.md`, `docs/`.
- `public/world/`는 생성된 파일이다. 충돌하면 손으로 합치지 말고 다시 생성한다.
- worktree에는 `photos/`가 없다. 사진이 필요한 작업은 메인 폴더에서 한다.
