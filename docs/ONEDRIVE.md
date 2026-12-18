# 휴대폰에서 기존 OneDrive 금고 연결 — 3.3.0

Android Brave에서 로컬 파일을 계속 연결하는 API가 제공되지 않아도, **Microsoft 로그인 → OneDrive의 같은 암호화 파일 → 금고 잠금 해제**로 사용할 수 있습니다. 개인 저장소는 종전대로 브라우저 내부에 저장합니다. 팀 계정과 CLI는 각각 다른 OneDrive 파일을 연결합니다.

이번 연결은 **읽기 전용**입니다. PC에서 기존 공유 파일을 수정하고 OneDrive 업로드가 끝나면 휴대폰에서 최신 내용을 읽습니다. 휴대폰의 File System Access API 설정은 필요하지 않습니다. 실제 Microsoft 계정·회사 정책·갤럭시의 실행은 사용자의 환경에서 연결 확인이 필요합니다.

## 관리자 또는 앱 등록 담당자가 한 번 준비할 것

1. [Microsoft Entra 관리 센터](https://entra.microsoft.com/)의 **앱 등록 → 새 등록**에서 `OCI Companion` 앱을 만듭니다. 회사에서 기존 앱 등록을 제공하면 그것을 사용할 수 있습니다.
2. 회사 계정만 사용할 경우 해당 조직의 계정 유형을 선택합니다. **개요**에서 **애플리케이션(Client) ID**와 **디렉터리(Tenant) ID**를 확인합니다. 둘은 공개 식별자이며 Client Secret과 다릅니다.
3. **인증 → 고급 설정 → 공용 클라이언트 흐름 허용(Allow public client flows)**을 **예**로 저장합니다. 디바이스 코드 방식에는 Redirect URI가 필요하지 않습니다. 이 CRX를 위해 Client Secret을 만들거나 넣지 않습니다.
4. **API 사용 권한 → Microsoft Graph → 위임된 권한**에서 `Files.ReadWrite`를 준비합니다. 로그인 시 `offline_access`도 요청합니다. 회사의 사용자 동의 정책에 따라 관리자의 승인이 필요할 수 있습니다.
5. 앱의 Client ID와 Tenant ID를 사용자에게 전달합니다. 계정 비밀번호나 Client Secret을 전달하지 않습니다.

Microsoft의 공유 링크 조회 API가 요구하는 최소 위임 권한이 `Files.ReadWrite`여서 동의 화면에는 읽기/쓰기가 표시됩니다. **이 버전의 OneDrive 파일 요청은 GET만 구현하며 PUT/PATCH/DELETE는 수행하지 않습니다.** `Files.ReadWrite.All` 등 더 넓은 권한으로 자동 재시도하지 않습니다. Microsoft 계정 자체가 선택한 파일에 접근할 수 있어야 합니다.

앱 등록 권한이 없거나 회사에서 디바이스 코드 인증을 막으면 관리자 확인이 필요합니다. 확장이 그 정책을 바꾸거나 우회하지 않습니다. 개인 Microsoft 계정은 앱 등록의 지원 계정 유형도 개인 계정을 허용해야 합니다.

## 휴대폰에서 연결

1. 기존과 같은 서명 ID의 **3.3.0 Android test13 CRX**로 업데이트합니다. 금고 데이터가 있는 확장을 삭제해 업데이트하지 않습니다.
2. 전체 화면 옵션을 엽니다. 팀 계정은 **팀 파일 → OneDrive에서 연결**, CLI는 **CLI → OneDrive에서 연결**을 누릅니다. 팝업에서 시작하면 설정 탭으로 옮겨 Microsoft 로그인 중에도 창을 유지합니다.
3. Client ID, 조직의 Tenant ID, **기존 금고 파일의 OneDrive 공유 링크**를 입력합니다. 조직의 Tenant ID 대신 `organizations`, 개인 계정은 `consumers`, 둘 다 허용된 앱은 `common`을 사용할 수 있습니다. 단일 조직 앱은 실제 Tenant ID 사용을 권장합니다.
4. **OneDrive 연결**을 누르고 Microsoft 사이트 접근을 허용합니다. 최초 연결에는 짧은 인증 코드가 표시됩니다.
5. **Microsoft 로그인 열기**를 누릅니다. `microsoft.com/devicelogin`에서 표시된 코드를 입력하고 회사 계정과 앱 이름·권한을 확인해 로그인합니다.
6. 확장 설정 탭으로 돌아와 **인증 완료 후 연결**을 누릅니다. 인증이 아직 끝나지 않았다면 안내에 따라 잠시 후 다시 확인합니다.
7. 파일이 연결되면 별도로 **공유 금고 암호**를 입력합니다. Microsoft 로그인 암호와 금고 암호는 다릅니다.
8. 테넌시를 검색해 로그인합니다. CLI는 필수값을 입력하고 스크립트 복사 버튼을 사용합니다. OneDrive CLI를 처음 복사할 때 클립보드 쓰기 권한을 요청합니다. 거부하면 스크립트 보기에서 직접 복사할 수 있습니다.

최초 파일 연결에는 PC에서 이미 암호화한 금고를 선택합니다. 빈 파일·평문 계정 JSON·OneDrive의 HTML 공유 페이지를 금고로 받아들이지 않습니다. 팀 금고와 CLI 파일의 종류가 다르면 잠금 해제 시 거부합니다.

## 읽기·동기화 방식

공유 링크로 파일의 고유 Drive ID와 Item ID를 확인한 뒤 그 파일에 연결합니다. 이후 같은 파일의 메타데이터와 ETag를 읽고, 변경되면 암호화 본문을 다시 다운로드합니다. 파일을 읽는 중 버전이 바뀌면 다시 확인하도록 중지합니다. 서버가 요청 제한(429)을 반환하면 지정된 대기시간 동안 재요청을 막고 잠시 후 재시도를 안내합니다.

자동 로그인은 시작할 때와 각 입력 단계 전에 원본을 다시 검사합니다. 비밀번호·코드·인증 대상이 변경되면 진행하던 작업을 중지합니다. 인터넷 오류·권한 철회·로그인 만료에는 **옛 캐시로 로그인하지 않습니다.** PC에서 수정한 내용은 OneDrive 서버에 업로드된 뒤 보입니다. 파일을 삭제해 새로 만들었거나 새 Item ID가 생겼다면 공유 링크로 다시 연결합니다.

읽기 전용 연결에서는 계정·폴더·CLI 편집과 금고 암호 변경을 PC의 원본에서 진행합니다. 기존 PC의 로컬 파일 연결 방식은 계속 사용할 수 있습니다. 팀 파일을 읽는 것과 CLI 파일을 읽는 것은 별도 연결이며, 개인/팀/CLI 테마와 금고 키도 구분합니다.

## 저장과 인증 경계

- 브라우저의 IndexedDB에는 공개 앱 식별자, 파일의 고유 식별자/표시명, ETag, **암호화된 금고 본문**을 저장합니다. 금고 암호와 평문 계정 목록을 넣지 않습니다.
- 공유 링크 원문과 짧은 수명의 다운로드 URL을 연결 정보에 보관하지 않습니다. 다운로드 URL은 메모리에서만 사용하며 Microsoft 파일 호스트인지 검사합니다.
- Microsoft 액세스·새로고침 토큰과 디바이스 코드는 `chrome.storage.session` 메모리에만 둡니다. Microsoft 인증은 최대14시간이며 액세스 토큰 갱신으로 연장하지 않습니다. 만료 정리, 브라우저 재시작, 명시적 전체 잠금에서는 재인증합니다. 기기 잠금 감지는 브라우저가 보고하는 범위입니다.
- 금고의 복호화 키는 기존의 별도14시간 정책을 따릅니다. 인증 시점이 서로 다르므로 Microsoft 로그인과 금고 잠금 해제가 각각 필요할 수 있습니다.
- 파일 다운로드 호스트에는 Graph의 Bearer 토큰을 보내지 않습니다. 쿠키·리퍼러도 생략하며 다른 호스트로의 자동 리디렉션은 거부합니다. 다운로드 크기는1MiB, 메타데이터/인증 응답은64KiB로 제한합니다.
- 네트워크는 Microsoft 인증 서버, Graph와 Microsoft 파일 다운로드 호스트만 사용합니다. 개발자 서버를 경유하거나 OCI 비밀번호를 Microsoft 인증 요청에 보내지 않습니다.

Microsoft 앱 권한, 이미 잠금 해제된 기기/브라우저, 악성 로그인 페이지 코드, 기존 파일의 재생/백업은 기존 보안 모델의 별도 경계입니다. 암호화가 Microsoft 조직의 공유/동의 정책을 대신하지 않습니다.

## 검증 범위와 참고

암호화 금고·UI·Worker와 OAuth/Graph 합성 응답으로 인증 흐름, 캐시 검증, 토큰 갱신/잠금, 읽기 실패 시 중단, 일반 OCI 모의 로그인, CLI 분리를 검사합니다. 이 결과는 실제 Microsoft 조직의 앱 동의나 Android 실기기 검증을 의미하지 않습니다.

- [Microsoft 디바이스 코드 프로토콜](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-device-code)
- [공용 클라이언트 구성](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-configuration)
- [공유 항목과 최소 권한](https://learn.microsoft.com/en-us/graph/api/shares-get?view=graph-rest-1.0)
- [파일 메타데이터와 ETag](https://learn.microsoft.com/en-us/graph/api/driveitem-get?view=graph-rest-1.0)
- [파일 다운로드](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0)
