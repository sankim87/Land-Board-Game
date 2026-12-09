# 오디오 출처와 라이선스

두 게임(분기점, 컬러 아틀라스)에 들어간 모든 소리 파일의 출처표다.
모든 파일은 CC0 1.0 (퍼블릭 도메인 기증)이다.
CC0는 저작자 표시 의무가 없다. 그래도 출처 확인과 감사를 위해 모두 적는다.
라이선스 확인일: 2026-12-09.
다시 만들기: `python3 scripts/audio/build_audio.py` (ffmpeg 필요).

## 배경음악 (public/audio/music/)

작곡: Komiku. Komiku는 Free Music Archive와 OpenGameArt에 곡을 CC0 1.0으로 공개했다.

가공: 음량을 -18 LUFS로 맞추고, 앨범 표지를 지우고, 96 kbps 스테레오 MP3로 다시 인코딩했다.
`atlas-play`만 원곡 297초 중 앞 180초를 쓰고 끝 4초를 페이드아웃했다.

| 파일 | 곡 | 앨범 | 길이 | 크기 | 라이선스 확인 근거 |
|---|---|---|---|---|---|
| `junction-lobby.mp3` | Village, 2018 | Tale on the Late | 68초 | 793 KB | FMA 원본 파일 태그의 트랙 URL (https://freemusicarchive.org/music/Komiku/Tale_on_the_Late/), OpenGameArt 작곡가 게시물 (https://opengameart.org/content/village-2018) |
| `junction-play.mp3` | Down the river | It's time for adventure vol 2 | 115초 | 1342 KB | FMA 원본 파일 태그의 트랙 URL (https://freemusicarchive.org/music/Komiku/Its_time_for_adventure__vol_2/), OpenGameArt 작곡가 게시물 (https://opengameart.org/content/down-the-river) |
| `junction-tense.mp3` | Get Ready | Tale on the Late | 75초 | 879 KB | FMA 원본 파일 태그의 트랙 URL (https://freemusicarchive.org/music/Komiku/Tale_on_the_Late/) |
| `junction-result.mp3` | Friends, 2068 | Tale on the Late | 75초 | 875 KB | FMA 원본 파일 태그의 트랙 URL (https://freemusicarchive.org/music/Komiku/Tale_on_the_Late/), OpenGameArt 작곡가 게시물 (https://opengameart.org/content/friends-2068) |
| `atlas-lobby.mp3` | Champ de tournesol | It's time for adventure | 118초 | 1382 KB | FMA 원본 파일 태그의 트랙 URL (https://freemusicarchive.org/music/Komiku/Its_time_for_adventure_/), OpenGameArt 작곡가 게시물 (https://opengameart.org/content/champ-de-tournesol) |
| `atlas-play.mp3` | Big Person, Tiny cities (world map's theme) | It's time for adventure vol 3 | 180초 | 2110 KB | FMA 원본 파일 태그의 트랙 URL (https://freemusicarchive.org/music/Komiku/Its_time_for_adventure__vol_3/) |
| `atlas-tense.mp3` | Battle Theme | It's time for adventure vol 2 | 165초 | 1938 KB | FMA 원본 파일 태그의 트랙 URL (https://freemusicarchive.org/music/Komiku/Its_time_for_adventure__vol_2/), OpenGameArt 작곡가 게시물 (https://opengameart.org/content/battle-theme-3) |
| `atlas-result.mp3` | Poupi's Theme | Poupi's incredible adventures! | 52초 | 610 KB | FMA 원본 파일 태그의 트랙 URL (https://freemusicarchive.org/music/Komiku/Poupis_incredible_adventures_/), OpenGameArt 작곡가 게시물 (https://opengameart.org/content/poupis-incredible-adventures-full-album) |

원본 파일은 [SoundSafari/CC0-1.0-Music](https://github.com/SoundSafari/CC0-1.0-Music)의 `freemusicarchive.org/` 폴더에서 받았다.
이 미러는 FMA 원본 MP3를 그대로 보관한다. 각 파일의 ID3 태그에 FMA 트랙 URL이 남아 있다.

주의 1: 일부 Komiku 곡('Mall', 'Battle of Pogs')은 유튜브 Content ID 오인 신고 사례가 있다. 이 두 곡은 쓰지 않았다.
주의 2: 수업 영상을 유튜브에 올릴 때 다른 곡에도 오인 신고가 걸릴 수 있다. 그때는 이 문서의 CC0 근거로 이의 제기하면 된다.

## 효과음 (public/audio/sfx/)

출처: [SFX Kit by Wyzowl](https://github.com/wyzowl/sfx-kit), 커밋 `92780e7ab0cdfb557497a988089c47f46e8c7412`, 라이선스 CC0 1.0 (저장소 LICENSE 파일).
가공: 모노 44.1 kHz, 피크 -1 dBFS 제한, 96 kbps MP3로 다시 인코딩했다.

| 파일 | SFX Kit 원본 | 쓰는 곳 |
|---|---|---|
| `ui-tap.mp3` | `sounds/interface/click-tap-medium.wav` | 버튼 누름 |
| `ui-toggle.mp3` | `sounds/interface/click-toggle-on-medium.wav` | 외교 신호 변경 |
| `correct.mp3` | `sounds/notifications/notification-success-ding-ding.wav` | 퀴즈 정답 |
| `wrong.mp3` | `sounds/notifications/notification-failure-wobble.wav` | 퀴즈 오답 |
| `agree.mp3` | `sounds/notifications/notification-success-chime.wav` | 분기점 통과 조건 합의 |
| `pass.mp3` | `sounds/notifications/notification-success-soft.wav` | 통과 성공 |
| `blocked.mp3` | `sounds/notifications/notification-failure-thud.wav` | 분기점 막힘 |
| `coin.mp3` | `sounds/money/money-coin-drop.wav` | 분기점 통행료 영수증 |
| `coins-pour.mp3` | `sounds/money/money-coins-pour.wav` | 아틀라스 라운드 영수증 |
| `bloom.mp3` | `sounds/shimmers/shimmer-medium-sparkle.wav` | 분기점 광장 포위 |
| `fanfare.mp3` | `sounds/notifications/notification-success-fanfare.wav` | 배달 완료 |
| `tick.mp3` | `sounds/data/data-tick.wav` | 마지막 5~10초 |
| `tick-urgent.mp3` | `sounds/digital/digital-blip-clear.wav` | 마지막 3초 |
| `time-up.mp3` | `sounds/time/time-timer.wav` | 시간 종료 |
| `phase.mp3` | `sounds/logo-stings/sting-playful-short.wav` | 아틀라스 단계 전환 |
| `phase-big.mp3` | `sounds/logo-stings/sting-bold-short.wav` | 아틀라스 공개 단계 |
| `result.mp3` | `sounds/logo-stings/sting-bright-long.wav` | 최종 결산 |
| `whoosh.mp3` | `sounds/whooshes/whoosh-medium-soft.wav` | 단계 전환(학생 폰) |
| `join.mp3` | `sounds/pops/pop-medium-in.wav` | 로비 입장 |
| `leave.mp3` | `sounds/pops/pop-medium-out.wav` | 로비 퇴장 |
| `card-flip.mp3` | `sounds/appear-and-vanish/appear-flip-quick.wav` | 공개 때 뒤집힌 칸 |
| `capture.mp3` | `sounds/pops/pop-large-in.wav` | 공개 때 점령한 칸 |
| `crate.mp3` | `sounds/everyday-props/props-box-open.wav` | 언더독 보급 상자 |
| `mission.mp3` | `sounds/notifications/notification-success-sparkle.wav` | 비밀 미션 달성 |
| `sos.mp3` | `sounds/notifications/notification-alert-soft.wav` | 팀 SOS |
| `drone.mp3` | `sounds/bounce-spin-zoom/move-zoom-out.wav` | 보급 드론 |
| `lightning.mp3` | `sounds/cinematic-hits/cinematic-thunder-big.wav` | 번개 퀴즈 |
| `confetti.mp3` | `sounds/celebration/celebration-confetti.wav` | 결과 발표 |
| `applause.mp3` | `sounds/celebration/celebration-applause-small.wav` | 결과 발표 |
| `count-up.mp3` | `sounds/data/data-countup-medium.wav` | (예비) |

## 합성음

기차 기적(`playWhistle`)과 선로 덜컹(`playRailClack`)은 CC0 기차 샘플을 이 환경에서 받을 수 없어 기존 WebAudio 합성음을 유지했다.
샘플 파일을 못 받으면 다른 효과음도 같은 합성음으로 대신 난다.
