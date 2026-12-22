# Firebase 무료 요금제(Spark)로 학급 실시간 멀티플레이 운영하기

이 안내서는 **Land Board Game(분기점)** 을 `Co-op-games`와 동일한 **Firebase Realtime Database + 익명 인증** 구조로 연결해, 별도의 유료 백엔드 서버 없이 GitHub Pages만으로 교사 1명 + 대형 전광판 1대 + 학생 최대 30명이 실시간으로 함께 플레이하는 방법을 설명합니다.

---

## 1. 동작 구조 (Co-op-games와 동일한 무서버 실시간 아키텍처)

1. **교사 제어 콘솔 브라우저**가 게임 규칙(`JunctionEngine`)을 계산하는 권위 서버 역할을 합니다.
2. **Firebase Realtime Database**는 교사 브라우저, 교실 대형 전광판, 학생 스마트폰 사이에서 암호화·압축된 상태와 행동을 실시간으로 전달합니다.
3. **교실 대형 전광판**은 별도의 전자칠판·프로젝터 기기에서도 6자리 방 코드만으로 접속할 수 있으며, 오직 `pub`(공개 보드)만 구독합니다.
4. **비밀 정보 보호**:
   - 학생의 1:1 비공개 제안·지갑 잔액·예약 크레딧·다음 목적지 미리보기·개인 정산 영수증은 `priv/{uid}`에만 저장되며, 보안 규칙으로 **본인 기기만** 읽을 수 있습니다.
   - 방 전체 복구 스냅숏(`snap`)은 방을 연 **교사 기기만** 읽을 수 있습니다.
   - `pub`에는 거래액·지갑·비밀 제안이 절대 포함되지 않습니다.
5. **Spark 무료 요금제 절약 설계**:
   - 동시 연결 한도 100개 → 교사(1) + 전광판(1) + 학생(30) = 32개로 넉넉합니다.
   - 전송 페이로드는 `zlib` 압축(`fflate`) + `base64`로 약 1/4 크기로 줄입니다.
   - `priv/{uid}`에는 공용 보드(`publicBoard`)를 중복 저장하지 않고, 1초 카운트다운은 `timerEndsAt` 기준으로 각 기기에서 로컬 계산하여 불필요한 DB 쓰기를 90% 이상 줄였습니다.
   - 하루가 지난 방은 새 방 개설 시 자동 정리됩니다.

---

## 2. 설정 방법 (2가지 중 선택)

### 방법 A: 기존 `Co-op-games` Firebase 프로젝트 재사용하기 (가장 빠름 · 3분)

`Land-Board-Game`은 Realtime Database 경로로 `lbgRooms`, `lbgRoomIndex`를 사용하므로, `Co-op-games`의 `mbRooms`, `mbRoomIndex`와 **전혀 충돌하지 않습니다**.

1. [Firebase 콘솔](https://console.firebase.google.com)에서 기존 `Co-op-games` 프로젝트를 엽니다.
2. **Realtime Database → 규칙(Rules)** 탭을 엽니다.
3. 기존 `mbRoomIndex`, `mbRooms` 블록은 그대로 두고, [firebase/database.rules.json](../firebase/database.rules.json) 안의 `lbgRoomIndex`, `lbgRooms` 두 블록을 `"rules": { ... }` 안에 추가한 뒤 **게시(Publish)** 합니다.
4. `Co-op-games` 저장소에 등록해 둔 5개의 GitHub 시크릿 값을 `Land-Board-Game` 저장소의 **Settings → Secrets and variables → Actions**에 동일하게 등록합니다.

| GitHub 시크릿 이름 | 설명 |
| :--- | :--- |
| `VITE_FIREBASE_API_KEY` | 웹 앱 `apiKey` (필수) |
| `VITE_FIREBASE_DATABASE_URL` | Realtime Database URL (필수) |
| `VITE_FIREBASE_AUTH_DOMAIN` | 웹 앱 `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | 웹 앱 `projectId` |
| `VITE_FIREBASE_APP_ID` | 웹 앱 `appId` |

### 방법 B: 새 Firebase 프로젝트 만들기

1. [Firebase 콘솔](https://console.firebase.google.com)에서 새 프로젝트(Spark 무료 요금제)를 생성합니다.
2. **Realtime Database → 데이터베이스 만들기** → **잠금 모드(Locked mode)**, 위치 **싱가포르(asia-southeast1)** 선택.
3. **규칙(Rules)** 탭에 [firebase/database.rules.json](../firebase/database.rules.json) 전체 내용을 붙여넣고 **게시(Publish)** 합니다.
4. **Authentication → 로그인 방법**에서 **익명(Anonymous)** 로그인을 켭니다.
5. **프로젝트 설정 → 내 앱 → 웹 앱(`</>`)** 등록 후 발급된 설정값 5개를 `Land-Board-Game` 저장소의 **Settings → Secrets and variables → Actions**에 등록합니다.

---

## 3. GitHub Pages 배포 및 확인

1. `Land-Board-Game` 저장소의 **Settings → Pages**에서 Source를 **GitHub Actions**로 설정합니다.
2. **Actions** 탭에서 **Deploy Land Board Game to GitHub Pages** 워크플로를 실행합니다(`main` 푸시 시 자동 실행).
3. 배포된 주소에 접속해 상단에 **`연결 방식: Firebase 실시간 연결`** 배지가 표시되는지 확인합니다.
4. **교사 방 개설하기** → **교실 전광판 열기** → 스마트폰으로 QR을 찍어 입장하면 실시간으로 동기화됩니다.

---

## 4. 수업 중 운영 팁

- **교사 제어 콘솔 탭 유지**: Firebase 모드에서는 교사 탭이 게임 서버입니다. 수업 중에는 탭을 닫지 마세요.
- **교사 새로고침 복구**: 실수로 새로고침하거나 탭을 닫아도 같은 컴퓨터·브라우저에서 다시 열면 방 코드·점수·협상 내역이 그대로 복구됩니다.
- **4자리 PIN 재입장**: 학생 휴대폰 배터리가 꺼지거나 기기를 바꾼 경우, 교사 콘솔의 4자리 PIN으로 재입장하면 새 기기로 즉시 이어받으며 옛 기기 세션은 자동 해제됩니다.

---

## 5. 개발자 테스트

- 단위·WebSocket 테스트: `npm test`
- Firebase 에뮬레이터 통합 테스트 (학생 30명 동시 입장, 보안 규칙 15건, 목적지·퀴즈·턴 진행, 전광판 격리, 끊김 감지, 교사 새로고침 복구, PIN 재입장):
  ```bash
  npm run test:firebase
  ```
- 로컬 개발 시 에뮬레이터 연결: `.env.local`에 `VITE_FIREBASE_API_KEY=demo-key`, `VITE_FIREBASE_DATABASE_URL=http://127.0.0.1:9000?ns=demo-landboardgame-default-rtdb`, `VITE_FIREBASE_EMULATOR=127.0.0.1`을 설정합니다.
