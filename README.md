# 광교 웰빙타운 3D 월드

실제 공개 지도 데이터로 만든 광교 웰빙타운을 브라우저에서 걸어 다니는 프로젝트입니다. PC, 태블릿, 폰에서 실행됩니다. 지역 설정 파일만 바꾸면 다른 동네도 같은 방식으로 생성하도록 설계했습니다.

공개 주소: https://wellbeingtown.ryun2018.workers.dev

현재 단계: **Phase 1, 2, 3 완료**

## 실행

Node.js 22.18 이상이 필요합니다. API 키는 필요 없습니다.

```bash
npm install
npm run dev
```

- PC: http://localhost:5190
- 폰·태블릿: PC와 같은 Wi-Fi에 연결하고, 터미널에 표시되는 `Network` 주소(예: `http://192.168.x.x:5190`)를 엽니다. 열리지 않으면 Windows 방화벽에서 Node.js의 개인 네트워크 접근이 허용되어 있는지 확인합니다.
- iPhone은 Safari가 전체 화면 버튼을 지원하지 않습니다. 공유 메뉴의 "홈 화면에 추가"로 열면 전체 화면이 됩니다.

배포용 빌드는 `npm run build`로 만들며, `dist/`는 정적 파일이라 어느 웹 서버에나 올릴 수 있습니다.

## 조작

| 동작 | PC | 폰·태블릿 |
|---|---|---|
| 이동 | WASD, 방향키 | 화면 왼쪽을 누르고 끌기 |
| 시점 | 화면 클릭 후 마우스 (Esc로 해제) | 화면 오른쪽을 끌기 |
| 달리기 | Shift | 달리기 버튼 (켜고 끄기) |
| 점프 | Space | 점프 버튼 |
| 자전거 | B, 페달·제동 W/S, 조향 A/D | 자전거 버튼, 왼쪽 끌기로 페달·조향 |
| 1인칭·3인칭 | V | 시점 버튼 |
| 전체 지도 | N 또는 미니맵 클릭 | 미니맵 누르기 |
| 비행 | F, 상승 E, 하강 Q | 비행, 상승, 하강 버튼 |
| 메뉴 | M | 메뉴 버튼 |

메뉴에서 시간대, 날씨(맑음·흐림·비·눈·안개), 장소 이동(동 번호 검색 가능), 그래픽 품질, 건물 높이 출처 보기를 쓸 수 있습니다.

## 데이터

| 출처 | 용도 | 라이선스 |
|---|---|---|
| OpenStreetMap (Overpass API) | 건물, 도로, 하천, 토지 이용, 가로등, 장소 이름 | ODbL 1.0. 출처 표시, 파생 데이터베이스 동일 조건 공유 |
| Overture Maps Buildings | OSM에 없는 건물만 보충 (원자료 Zenodo 8174931) | 해당 원자료 CC BY 4.0 |
| Copernicus DEM GLO-30 | 지형 고도 (30 m 해상도) | 무료, 출처 표시 |

사용하지 않은 출처: **VWorld, 공공데이터포털, 국토지리정보원**은 인증키나 회원 신청이 필요해 접근하지 않았습니다. 키를 발급받으면 건물 높이와 지형 정확도를 크게 높일 수 있습니다.

### 실제 값과 추정 값

실제 데이터:
- 건물 위치와 외곽선, 동 번호, 도로 중심선과 이름, 하천, 산책로, 공원, 가로등 위치
- OSM에 높이 또는 층수가 적힌 건물의 높이

추정한 것:
- 높이 정보가 없는 건물의 높이. 메뉴의 "건물 높이 출처 보기"에서 색으로 구분되며, 데이터에는 건물마다 `hs` 필드로 기록됩니다. 건물 수로는 추정이 다수이고, 웰빙타운 아파트 단지는 대부분 실제 값입니다.
- 도로 폭(차로 수와 도로 등급으로 계산), 보도, 차선
- 외벽 무늬와 색, 창문, 나무의 위치와 종류
- 다리 아래의 높이 차와 하천 폭
- 차도 안에 놓이는 가로등은 도로 가장자리로 옮겼습니다.

### 지형의 한계

Copernicus DEM은 건물과 나무 높이가 섞인 표면 모델입니다. 건물 주변 값을 버리고 주변 지면으로 메운 뒤 부드럽게 처리하므로 언덕의 흐름은 맞지만, 옹벽, 계단, 단지 사이의 단차는 나타나지 않습니다. 터널과 지하차도는 그리지 않습니다.

### 제외한 시설

공개용 월드이므로 군사·정보기관 구역과 발전·변전·급수 시설은 OSM 태그와 이름으로 찾아 제외하고 빈 땅으로 둡니다. 구역 안의 건물, 내부 도로, 가로등, 장소 이름이 모두 빠집니다. 규칙은 `scripts/build-world.ts`의 `restricted`에 있습니다.

## 배포 (Cloudflare Workers)

`main` 브랜치에 올리면 Cloudflare가 자동으로 빌드하고 배포합니다. 설정은 `wrangler.jsonc`에 있습니다.

- 빌드 명령: `npm run build`
- 배포 명령: `npx wrangler deploy`

빌드된 월드 데이터(`public/world`)는 저장소에 들어 있어 배포할 때 다시 내려받지 않습니다.

## 구조

기술은 TypeScript, Vite, Three.js입니다.

- **CesiumJS, MapLibre 제외**: 지구 전체 뷰어와 2D 지도에 맞춰져 있어 걸어 다니는 게임 카메라, 물리, 청크 관리와 역할이 겹칩니다.
- **React 제외**: 화면 UI가 작아서 일반 DOM으로 충분합니다. UI가 커지면 `src/ui`만 바꾸면 됩니다.
- **Rapier 제외**: 지금은 움직이는 물체가 플레이어뿐이라 외곽선 기반 충돌이 더 가볍고 정확합니다. 차량을 넣는 Phase 4에서 다시 검토합니다.

| 모듈 | 위치 |
|---|---|
| Geo Data Engine | `scripts/fetch-*.ts`, `scripts/build-world.ts`, `src/geo` |
| Terrain Engine | `scripts/lib/terrain-build.ts`, `src/terrain` |
| Building Generator | `src/buildings` |
| Road Generator | `src/roads` (지형 텍스처에 도로를 그리고, 다리는 메시로 생성) |
| World Streaming Engine | `src/streaming` (250 m 청크, Web Worker) |
| Physics Engine | `src/physics` |
| Player Controller | `src/player` |
| Environment Engine | `src/environment` |
| UI Engine | `src/ui` |
| Traffic Engine | 없음 (Phase 4) |

성능 처리: 거리 기반 청크 로딩과 해제, 먼 건물과 지형의 저해상도 대체물, 나무 2단계 LOD, 인스턴싱, 프러스텀 컬링, FPS에 따른 해상도 자동 조절.

## 다른 지역 만들기

`regions/<이름>.json`을 추가하고 중심 좌표와 크기를 적은 뒤 실행합니다.

```bash
npm run data:fetch -- <이름>
npm run data:build -- <이름>
```

`http://localhost:5190/?region=<이름>`으로 엽니다. `halfExtent`의 2배는 `chunkSize`와 `farCell`로, `chunkSize`는 `terrainCell`과 50으로 나누어떨어져야 하고, `farHalfExtent - halfExtent`는 `farCell`의 배수여야 합니다.

## 검증

```bash
npm test                 # 좌표 변환, 충돌, 지형, 데이터 무결성
npm run verify:browser   # 개발 서버를 켠 상태에서 Chrome으로 조작, 화면, FPS 확인
npm run verify:map       # 3D 건물과 OSM 공식 지도 비교 (verify:browser 다음에 실행)
```

결과 이미지는 `artifacts/`에 저장됩니다. 지도 비교는 좌표, 축척, 방향 처리가 맞는지를 확인하는 것이며, OSM 자체의 측량 오차는 확인하지 못합니다.

## 진행 상황

구현됨
- [x] Phase 1: 데이터 수집, 실제 건물·도로·지형, 자동 생성, 브라우저 실행
- [x] Phase 2: 걷기·달리기·점프, 1인칭·3인칭, 자전거(경사·제동·기울기), 비행, 충돌, 경사, 미니맵, 전체 지도, 도로명, 속도, 장소 검색과 이동
- [x] Phase 3: 태양 위치와 그림자, 시간대, 구름, 비와 젖은 도로, 서서히 쌓이는 눈, 안개, 야간 창문과 가로등 불빛, 외벽·옥상·동 번호 표기, 바람에 흔들리는 나무
- [x] 폰·태블릿 터치 조작

미구현
- [ ] 보행자, 차량, 신호등, 소리
- [ ] 옹벽·계단 등 세부 지형, 터널과 지하차도 내부
- [ ] 단지별 실제 외벽 디자인
