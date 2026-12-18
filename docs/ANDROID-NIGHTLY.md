# OCI Companion 3.3.0 — 갤럭시·안드로이드 Brave 설치

확인일: 2026-12-18. **현재 확인한 경로는 최신 Android Brave Nightly의 실험적 확장 지원입니다.** 설치 경로가 있다는 것과 OCI Companion의 실제 휴대폰 로그인이 검증됐다는 것은 구분합니다. 실기기 설치·OCI 인증·팀 파일 동기화는 아직 미검증입니다.

## OneDrive의 기존 파일을 사용할 때

3.3.0은 팀/CLI 화면에 **OneDrive에서 연결**을 제공합니다. 현재 휴대폰에서 로컬 파일 연결 API가 제공되지 않으면 이 방식을 사용합니다. Microsoft 앱 등록의 공개 Client ID와 공유 링크가 한 번 필요하며, Microsoft 로그인 후 별도로 금고를 잠금 해제합니다. 기존 파일을 읽는 방식이고 편집은 PC에서 진행합니다. [설정·권한·저장 방식](ONEDRIVE.md)을 먼저 확인하세요.

## 1. Brave Nightly에서 확장 기능 켜기

[Google Play의 Brave Nightly](https://play.google.com/store/apps/details?id=com.brave.browser_nightly)를 설치하거나 업데이트합니다. 기존 일반 Brave와 별도 앱으로 설치되며 데이터도 별도입니다.

Nightly 주소창에 `brave://flags/#brave-android-extensions`를 입력하고 **Brave Android Extensions → Enabled → Relaunch**를 누릅니다. 항목이 없으면 설치된 앱이 Nightly인지, 최신 버전인지 먼저 확인합니다. 이 안내가 일반 Brave의 모든 버전에도 적용된다는 뜻은 아닙니다.

Brave의 공식 구현은 1.102 계열부터 MV3/MV2와 CRX 설치를 실험 지원합니다. 2026-12-18 확인한 정식 최신 릴리스는 1.101.66입니다. 폰용 **메뉴 → 확장 프로그램**과 설정 화면도 후속 구현에 추가됐지만, 설치된 빌드에 따라 보이는 항목이 다릅니다.

## 2. OCI Companion CRX 다운로드

[서명된 3.3.0 시험 CRX 다운로드](https://github.com/jja6312/oci-login-companion/releases/download/android-nightly-v3.3.0-test13/OCI-Companion-3.3.0-Android-Nightly-test13.crx)

파일명: `OCI-Companion-3.3.0-Android-Nightly-test13.crx`

이 파일은 브라우저 확장입니다. Windows Install.cmd나 APK를 실행하는 단계는 없습니다. 기존 시험 설치와 같은 서명 ID를 유지하며, 이미 같은 ID로 설치했다면 먼저 기존 목록·암호화 파일을 보존하세요. 앱/확장 삭제로 업데이트하지 않습니다.

## 3. 갤럭시 분할 화면에서 파일 끌어놓기

Brave 개발자가 안내한 CRX 설치 방법은 **파일 앱에서 brave://extensions 페이지로 드래그 앤 드롭**입니다. 단순히 CRX를 다운로드하거나 파일 앱에서 눌렀다고 설치가 완료되는 것은 아닙니다.

1. Nightly 주소창에서 `brave://extensions`를 열고 **개발자 모드**를 켭니다.
2. 갤럭시의 최근 앱 화면에서 앱 아이콘을 눌러 **분할 화면으로 열기**를 선택합니다. 다른 영역에는 **내 파일** 또는 **Files**를 엽니다. 메뉴 이름은 One UI와 파일 앱에 따라 다를 수 있습니다.
3. 파일 앱에서 다운로드한 `.crx`를 길게 누른 뒤, Nightly의 확장 관리 페이지 쪽으로 끌어놓습니다.
4. 확장 이름과 권한을 확인하고 표시된 추가 확인을 직접 승인합니다.
5. 확장 목록에 **OCI Login Companion**이 표시되고 사용 설정이 켜지는지 확인합니다.

[Brave 개발자의 설치 설명과 분할 화면 시연](https://github.com/brave/brave-browser/issues/59354#issuecomment-7313063126)

이전 안내의 전용 ‘Install CRX’ 버튼은 모든 빌드에 존재하는 기능이 아니었습니다. 버튼을 찾지 못했다면 위 드래그 방식으로 진행합니다. 분할 화면이나 파일 드래그가 해당 기기/파일 앱에서 지원되지 않으면 이 설치 경로를 아직 완료하지 못한 상태입니다. ZIP/폴더 선택 메뉴가 없는 빌드에서 압축해제 폴더 로드를 반복할 필요는 없습니다.

## 4. 휴대폰에서 OCI Companion 열기

일반 웹페이지를 연 뒤 Nightly의 **⋮ → 확장 프로그램 → OCI Login Companion**을 누릅니다. 메뉴 진입점이 없거나 팝업 표시가 불편하면 확장 카드의 **세부정보 → 확장 프로그램 옵션**을 사용합니다.

CRX 설치 후에는 주소창에 아래 주소를 직접 붙여 넣어 전체 화면을 열 수도 있습니다.

`chrome-extension://gkcmncngbkfoenlcpbgnipcobinahoii/options.html`

정상적으로 열리면 북마크해 다음부터 바로 접근합니다. 이 ID는 위 서명된 CRX 기준이며, 압축해제 방식으로 별도 등록한 확장에는 적용되지 않을 수 있습니다. 아직 설치하지 않은 상태에서 주소만 입력하면 열리지 않습니다.

## 5. 계정 준비와 첫 로그인

먼저 **개인 저장소 → 금고 암호 설정**을 사용합니다. PC 개인 목록은 자동으로 휴대폰에 전송되지 않습니다. PC에서 암호화 내보내기를 한 경우 휴대폰의 설정 → 데이터 → 가져오기로 선택할 수 있습니다. 내보낸 `.vault.json`은 원래 금고 암호로 엽니다.

테넌시·고객사명을 검색하고 계정을 터치한 뒤 **로그인**을 누릅니다. 최초 Oracle 사이트 접근은 직접 승인합니다. 현재 코드는 선택한 테넌시의 `https://cloud.oracle.com/?tenant=...`로 시작하며, 아이디·비밀번호·Bypass Code는 URL에 넣지 않습니다. 휴대폰에서는 단축키 대신 화면 버튼을 사용합니다.

설치·금고 열기·새 탭 이동·OCI 폼 입력이 모두 성공하는지는 실기기에서 차례로 확인해야 합니다. 실제 휴대폰 자동 로그인 성공을 확인한 배포로 표시하지 않습니다.

## 6. 팀 파일·시크릿 모드의 범위

팀 파일은 브라우저 파일 선택/쓰기 API와 Android 문서 공급자 양쪽의 지원이 필요합니다. OneDrive에서 내려받은 사본을 가져오는 것과 공유 원본 파일에 계속 연결하는 것은 다릅니다. 휴대폰에서 파일 재열기·편집·OneDrive 양방향 동기화는 미검증입니다. 개인 저장소의 암호화 가져오기를 확인한 뒤 팀 연결을 검토하세요.

Brave는 최근 Android 시크릿 탭 접근 API 오류를 수정하고 있습니다. 시크릿 허용만 켰다고 모든 빌드에서 작동한다고 보장할 수 없습니다. 우선 일반 Nightly 창에서 확인하며, 모바일 시크릿 지원은 별도로 검증합니다.

현재 3.3.0 코드의 금고 정책은 인증 시점부터 최대 **14시간**, 브라우저 재시작·수동 잠금·브라우저가 보고하는 기기 잠금 시 다시 인증입니다. 이전 안내의 ‘5분 미사용’ 문구는 현재 코드와 달라 정정했습니다. Android의 프로세스 종료·기기 잠금 보고와 실제 금고 키 수명은 실기기에서 미검증입니다.

## 확인한 증거

- [Brave의 Android 확장 지원 구현](https://github.com/brave/brave-browser/issues/59354): 기능 플래그, MV3/MV2, CRX 경로.
- [개발자의 CRX 설치 시연](https://github.com/brave/brave-browser/issues/59354#issuecomment-7313063126): 파일 앱과 분할 화면에서 끌어놓기.
- [폰용 확장 설정 화면](https://github.com/brave/brave-core/pull/42295): 2026-12-02 병합. 병합과 각 기기에 배포된 버전은 구분합니다.
- [정식 1.101.66 릴리스](https://github.com/brave/brave-browser/releases/tag/v1.101.66): 2026-12-16 공개.
- [Android 시크릿 탭 API 오류](https://github.com/brave/brave-browser/issues/62890): 수정 이력. 특정 기기 빌드 적용 여부는 별도입니다.
- [OCI Companion 시험 배포](https://github.com/jja6312/oci-login-companion/releases/tag/android-nightly-v3.3.0-test13): PC와 동일한 48개 런타임, Chromium CRX3 패키징과 독립 OpenSSL 서명/변조 거부 검사. 고객 계정·금고·서명 개인키 미포함.

문제가 생기면 Nightly 버전과 설치/옵션 열기/로그인 중 어느 단계인지만 확인합니다. 비밀번호나 Bypass Code를 보내지 마세요.
