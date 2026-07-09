---
name: board-builder
description: GitHub API와 Vercel Serverless Function을 연동하여 데이터베이스 비용 없이 완벽하게 구동되는 하이브리드 정적 게시판 홈페이지를 빌드하고 유지보수합니다.
---

# board-builder Skill

이 스킬은 프론트엔드 LocalStorage와 백엔드 GitHub API 커밋 레이어를 통합하여 데이터의 영속성을 하이브리드로 제어하는 정적 게시판을 제작하고 관리합니다.

## 핵심 아키텍처
1. **하이브리드 데이터 로드**: 로컬 환경 및 인증 수립 이전에는 LocalStorage를, 배포 환경에서 환경 변수(`GITHUB_TOKEN`)가 로드되면 GitHub API를 통해 `data/posts.json` 파일을 직접 Read/Write(커밋 반영) 합니다.
2. **보안 치환**: `config/git_config.json`에 토큰을 하드코딩하지 않고 `"YOUR_GITHUB_TOKEN"` 상태로 커밋하며, 운영 환경에서는 Vercel 환경 변수를 백엔드 API `/api/config.js`가 동적으로 제공하게 하여 유출을 방지합니다.
3. **마크다운 자체 파싱**: 외부 라이브러리 의존성 없이 프론트엔드 자체 마크다운 렌더러와 HTML XSS 필터링을 포함합니다.

## 배포 아키텍처
Vercel Zero-Config 환경을 차용하여 `/api/` 디렉토리 아래의 파일들을 Node.js 서버리스 함수로 자동 매핑하고, 루트 영역의 HTML 자산들은 CDN에 즉각 전파되도록 구성합니다.
