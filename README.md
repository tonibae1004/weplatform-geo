# Weplatform GEO — AI 검색 최적화(SEO / GEO / AEO) 플랫폼

웹사이트 URL을 입력하면 SEO · GEO(생성형 AI 검색) · 네이버 · AEO를 자동 진단하고, 개선 작업(이미지→HTML 변환, 프롬프트 가시성 테스트, 전략 보고서, 광고주 공유 링크, 성과 추적)까지 지원하는 대시보드입니다.

## 메뉴 구성

| 메뉴 | 기능 |
|---|---|
| 대시보드 | URL 입력 즉시 진단, 평균 점수·추이·자주 발견되는 개선 과제 |
| 프롬프트 | AI 검색에서 브랜드가 추천·인용되어야 하는 질문 관리, AI/템플릿 자동 생성 |
| 실행 | 상품 정보 이미지 업로드 → 텍스트 추출 → 시맨틱 HTML + Product/FAQ JSON-LD 생성 |
| 분석 | 브랜드 가시성(AI 답변 내 언급·순위·인용·감성), Off-site 언급(네이버·Bing), On-site 페이지 점수, 콘텐츠 사각지대, 개선 전략 보고서, 광고주 공유 링크(`/r/<token>`) |
| 성과추적 | URL별 AI 인용 준비도 + 프롬프트 답변 내 인용 여부 추적, 추이 스파크라인 |
| 프로젝트 설정 | 광고주 / 프로젝트(브랜드, 키워드, URL, 경쟁사) 관리 |
| 연동 관리 | Claude API 키, Google Search Console OAuth, 네이버 서치어드바이저 안내 |

## 진단 엔진

- `src/crawler.js` — robots.txt(AI 봇/검색 봇 허용 여부), sitemap.xml, llms.txt, HTTP→HTTPS, 동일 도메인 최대 15페이지 BFS 크롤링, 페이지 구조 파싱(메타, 헤딩, JSON-LD, 이미지 alt, 텍스트 비율, 질문형 소제목, 수치/표 등)
- `src/engines/seo.js` — 기술/온페이지 SEO 23개 항목
- `src/engines/geo.js` — AI 크롤러 허용, llms.txt, 텍스트 기계가독성, 이미지 의존 정보, 스키마(Organization/Product/FAQ), 인용 가능성(질문형 구조·수치·표·E-E-A-T), 브랜드·키워드 일관성
- `src/engines/naver.js` — 서치어드바이저 소유확인, Yeti 허용, 사이트맵/RSS, OG, 한국어 lang/타이틀, iframe, 본문 충분성
- `src/engines/aeo.js` — 질문형 제목, FAQPage/HowTo, 답변 문단 길이, 표, 브레드크럼
- `src/engines/index.js` — 가중 종합 점수(GEO 40% · SEO 30% · 네이버 15% · AEO 15%), 페이지별 점수, 콘텐츠 사각지대, 우선 개선과제

### 데이터 영구 저장 (Neon 무료 Postgres)

환경변수 `DATABASE_URL`이 있으면 `src/db.js`가 Postgres 테이블 `weplatform_docs`(collection, id, data JSONB)에 문서 단위로 저장하고, 없으면 `data/db.json` 파일에 저장한다. Render 무료 플랜은 재배포 때 파일이 초기화되므로 운영에서는 `DATABASE_URL`을 쓴다.

1. https://neon.com 에서 무료 가입 후 프로젝트 생성 → Connection string 복사 (`postgresql://...sslmode=require`)
2. Render 대시보드 → weplatform-geo → Environment → `DATABASE_URL`에 붙여넣고 저장 (서비스가 재시작됨)
3. 연동 관리 화면의 "데이터 저장소"가 "Postgres 연결됨"인지 확인

DB에 연결하지 못하면 서버는 빈 데이터로 뜨지 않고 종료한다. 보관 정책: 진단 이력 사이트별 최근 10건, 분석 결과 종류별 최근 5건, 추적 실행 URL별 30건 (공유 리포트는 정리하지 않음).

### 경쟁사 비교·등급 근거·보완 방안·운영 제안 (2026-12-08 추가)

- `src/services/compare.js` — 경쟁사 사이트(최대 3곳)를 자사와 같은 엔진·표본 크기·키워드로 진단하고, 모든 사이트에 공통인 항목만으로 점수를 다시 계산해 비교. 부족한 항목마다 자사·경쟁사 현황, 의미(`src/engines/impact.js`), 종합 점수 영향, 권장 조치를 제시하고 규칙 기반 종합 의견을 만든다.
- `src/engines/grade.js` — 등급별 판정 조건·의미·권장 대응, 구간을 나눈 이유, 결격 조건(noindex·검색 봇 차단 → 최대 D, HTTPS 미적용·AI 크롤러 3개 이상 차단 → 최대 C), 다음 등급까지 필요한 개선 항목(계산상 변화).
- `src/services/proposals.js` — 콘텐츠 노출 실행안, 기사 노출 실행안, SEO/GEO 운영 제안(목적·범위·주요 업무·월간 사이클·KPI). 현재 상태는 진단 데이터, 일정·주기는 제안값.
- `src/render.js` — 위 내용을 분석 화면과 공유 리포트(PDF)에 같은 HTML로 출력.

### 채널·유입 분석 (2026-11-17 추가)

대시보드와 프로젝트 설정에서 Instagram·YouTube·TikTok·네이버 블로그·기타 채널 링크를 입력하면 사이트 진단과 함께 실행된다.

- `src/platforms.js` — 채널 URL 판별(프로필만 인정, 공유 버튼·개별 게시물 제외)과 플랫폼별 수집 가능 범위 정의
- `src/services/channels.js` — 공개 데이터 수집과 유입 경로 점검(사이트→채널 링크, sameAs, 채널→사이트 링크, YouTube 영상 설명의 사이트 링크·UTM, 활동성). 채널 연결 점수는 종합 점수와 별개
- `src/ga4.js` — GA4 Data API로 최근 28일 채널 그룹·소스별 세션 조회 (Google OAuth 연결 + 프로젝트의 GA4 속성 ID 필요)

수집 범위: YouTube(구독자 표시값, 최근 15개 영상 조회수·설명)와 네이버 블로그(RSS)는 수집 가능, TikTok·카카오톡 채널은 존재 확인만, Instagram·Facebook·X는 로그인 벽·봇 차단으로 수집 불가. 수집할 수 없는 값은 비워 두며 추정하지 않는다. 실제 유입 수치는 GA4 연동 시에만 표시한다.

### 점수 산정 근거 (2026-11-16 기준)

- 항목 득점 = 배점 × (양호 1.0, 주의 0.5, 개선 0), 영역 점수 = 득점 합 ÷ 배점 합 × 100, 종합 = SEO 30% + GEO 40% + 네이버 15% + AEO 15%.
- 등급: A 90 이상, B 75 이상, C 60 이상, D 40 이상, F 40 미만.
- 가중치·배점·등급 구간은 자체 기준이며 업계 표준이 아니다. 항목마다 근거 수준(공식 가이드 / 업계 관행 / 연구 근거 / 자체 기준 / 제안 표준), 사용 데이터, 판정 기준을 `src/engines/meta.js`에 정의하고 진단 결과·공유 리포트에 그대로 표시한다.
- 진단 데이터는 진단 시점에 대상 사이트에서 직접 받은 응답(robots.txt, 사이트맵, llms.txt, 최대 15개 페이지의 서버 HTML, 모바일 UA 응답)뿐이다. 순위·트래픽·백링크 등 외부 데이터나 추정치는 쓰지 않는다. JavaScript는 실행하지 않는다.
- 브랜드 가시성과 성과추적의 AI 인용은 Claude 모델 1종에 웹 검색 없이 질문한 시뮬레이션이며 실제 ChatGPT·Perplexity·네이버 AI브리핑 측정값이 아니다.
- Off-site는 Bing·네이버 검색 결과 1페이지 표본에서 제목·요약에 브랜드명이 실제로 있는 페이지만 집계한다.

AI 기능(브랜드 가시성, 전략 보고서, 프롬프트 생성, 이미지 Vision 추출)은 Claude API 키가 있을 때 동작하며, 없으면 규칙 기반/템플릿/tesseract OCR로 대체됩니다.

## 로컬 실행

```bash
npm install
npm start
```

http://localhost:3000 → 기본 계정 `weplatform01 / 63262653` (환경변수 `ADMIN_ID`, `ADMIN_PW`로 변경).

환경변수는 `.env.example` 참고. 데이터는 `DATA_DIR`(기본 `./data`)의 `db.json`에 저장됩니다.

## 배포 (Render, 항상 접속 가능한 공개 URL)

1. 이 폴더를 GitHub 저장소로 push 합니다.
2. https://dashboard.render.com → **New → Blueprint** → 저장소 선택 (`render.yaml` 자동 인식).
3. 환경변수 입력: `ADMIN_PW`, `ANTHROPIC_API_KEY`(선택), `PUBLIC_BASE_URL`(예: `https://weplatform-geo.onrender.com`).
4. 배포 완료 후 `https://<서비스명>.onrender.com` 으로 접속. 공유 링크는 `https://<서비스명>.onrender.com/r/<token>` 형식으로 생성됩니다.
5. 커스텀 도메인(weplatform-geo.com)은 Render 서비스 Settings → Custom Domains에서 추가하고 DNS CNAME을 연결합니다.

> Free 플랜은 15분 미접속 시 슬립되고 재배포 시 파일 데이터가 초기화됩니다. 데이터 유지가 필요하면 Starter 플랜 + `render.yaml`의 `disk` 주석을 해제하세요(`DATA_DIR=/var/data`).

### Docker

```bash
docker build -t weplatform-geo .
docker run -p 3000:3000 -v geo-data:/data -e ADMIN_PW=비밀번호 weplatform-geo
```

## Google Search Console 연동

Google Cloud Console → OAuth 클라이언트(웹 애플리케이션) 생성 → 승인된 리디렉션 URI에 `https://<도메인>/api/integrations/gsc/callback` 등록 → 연동 관리 화면에 Client ID/Secret 입력 → Google 계정 연결.

## V2 업데이트

- **메뉴 순서**: 대시보드 → 프롬프트 → 분석 → 실행 → 성과추적 → 프로젝트 설정 → 연동 관리
- **대시보드**: 웹사이트 URL 최대 5개 입력, 경쟁사(국내/해외) 자동 도출, 흩어진 랜딩페이지를 광고 항목별로 자동 연결·분석, 랜딩 폼 GA4 이벤트 구현 예시(`form_field_valid/invalid`, `form_submit_attempt`, `generate_lead`)
- **프롬프트**: 핵심 기술/서비스(AI PLUS, EPP, EDR, XDR, SOAR, 보안관제서비스, AI보안솔루션 등)별 프롬프트 자동 생성
- **분석**: 국내/해외 경쟁사 비교, 채널 유입, 채널별 인용(뉴스·블로그·카페·웹사이트·체험단), AI 엔진별 인용 비교(Claude/GPT/Gemini/Perplexity/Grok), 경쟁사 키워드, 업종 수요(AI 추정)
- **실행**: 이미지(대제목/중제목/참고 이미지), 15초 숏폼 영상(1~4스텝), 블로그 자동 생성, 랜딩 HTML
- 타 AI 엔진 키(`OPENAI_API_KEY`, `GEMINI_API_KEY`, `PERPLEXITY_API_KEY`, `XAI_API_KEY`)가 없으면 해당 기능은 "키 필요" 상태로 표시됩니다.
