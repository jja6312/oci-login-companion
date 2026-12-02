# OCI Companion3.0.3 — 일반 모드 로그인 보완

Oracle 공식 테넌시 입력 페이지의 국가 사이트 안내가 나타나면, 현재 국가/페이지에 머무르는 **닫기** 동작을 사용하고 로그인을 이어갑니다. 안내의 ‘Oracle Korea로 이동’ 버튼은 선택하지 않습니다.

일반 모드에서 Oracle이 이전 테넌시 값을 늦게 복원하거나 페이지 스크립트의 초기화가 지연되는 경우, 선택한 테넌시와 Oracle의 입력 검증·다음 버튼이 준비된 뒤 **한 번만 다음**으로 진행합니다. 실제 로그인 오류·모호한 컨트롤·초기화 시간 초과·금고 잠금에서는 중지합니다.

이 동작은 실행 중인 로그인 작업의 정확한 `https://www.oracle.com/cloud/sign-in.html` 페이지와 Oracle ACS 국가 선택 마커에만 적용합니다. 다른 동의 창·인증 페이지·콘솔·채우기 전용 모드의 팝업은 자동으로 닫지 않습니다. 쿠키/사이트 저장소를 지우거나 Brave Shields·브라우저 설정을 변경하지 않습니다. Oracle 자체 닫기 동작이 안내를 닫았다는 사이트 쿠키를 남길 수는 있습니다.

Install.cmd 실행 후 같은 브라우저 프로필의 **기존 확장 카드 새로고침**을 누르고3.0.3을 확인하세요. 개인·팀·CLI 금고 파일·암호·테마·연결을 그대로 사용합니다. 카드 삭제/재등록은 필요하지 않습니다.

격리 Linux Chromium/Brave의 합성 로그인 페이지와 실제 확장 Worker/Content Script/암호화 금고로 재현·검증했습니다. 실제 고객 인증과 사용자 PC의 일반 모드 확장 조합·Oracle 서버 응답을 검증한 것은 아닙니다.

공개 구조 확인: [Oracle Cloud Sign In](https://www.oracle.com/cloud/sign-in.html), [Oracle Redwood Base](https://www.oracle.com/asset/web/js/redwood-base.js). 공개 HTML/스크립트는2026-12-02에 읽기만 했으며 고객 로그인 요청은 보내지 않았습니다. 개인정보·원본 고객 화면과 Oracle 원본 파일은 배포물에 포함하지 않습니다.
