# Gallery

그래픽스 개념을 구현과 글로 정리해 두는 아카이브. 장 하나가 예제(scene) 하나와 설명 글 하나다. Vite + React + TypeScript, 렌더링은 raw WebGPU (WGSL).

글이 본문이고 scene 은 그 글의 그림이다. 넓은 화면에서는 `목차 | scene | 글`, 좁은 화면(860px 이하)에서는 위에 scene, 아래에 글이 놓이고 목차는 서랍으로 열린다. 글을 스크롤하면 읽는 단계에 맞춰 scene 상태가 바뀐다.

배포 주소: https://steampower33.github.io/gallery/

책과 따로 도는 게임(폭풍오리)이 `game/index.html`과 `src/game/`에 있다: https://steampower33.github.io/gallery/game/

## 로컬 실행

Node 20 이상 필요 (CI는 Node 24).

```bash
npm install
npm run dev        # http://localhost:5173/gallery/
npm run build      # 타입 체크(tsc --noEmit) + 프로덕션 빌드 → dist/
npm run typecheck  # 타입 체크만
npm run preview    # 빌드 결과 미리보기
```

WebGPU는 보안 컨텍스트에서만 동작한다. `localhost`는 괜찮지만, 같은 네트워크의 다른 기기에서 `http://192.168.x.x`로 열면 동작하지 않는다.

## 구조

```
vite-plugin-notes.ts   notes.md → HTML (Markdown, 수식, 단계 구역, 글 속 버튼)
vite-plugin-search.ts  모든 notes.md → 찾기 색인 (제목 단위)
tools/tts/             읽어주기 오디오 만들기 (대본 변환, 음성 합성)
src/
  gpu/device.ts        어댑터/디바이스 초기화, 캔버스 컨텍스트 설정
  gpu/runner.ts        리사이즈, rAF 루프, 예제 정리
  pages/Gallery.tsx    화면 배치 (목차, scene, 글), 임베드
  components/Notes.tsx 글 본문: 읽는 단계 추적, 글 속 버튼
  pages/Terms, Paths, Review.tsx  용어 사전, 읽는 길, 복습
  components/Search.tsx 찾기 창, components/Quiz.tsx 장 끝의 복습 문제
  book/                찾기, 용어(terms/<id>.json), 문제(quiz/<id>.json), 읽는 길(paths.ts), 복습 장부(review.ts)
  useWorkParams.ts     파라미터 값 (슬라이더, 글 속 버튼, 단계가 모두 여기를 거친다)
  components/Reader.tsx 글 읽어주기 (미리 만든 오디오 또는 브라우저 내장 음성)
  reading.ts           글에서 읽을 문단을 뽑는 규칙 (화면과 오디오 생성이 같이 쓴다)
  highlight.ts         글 속 코드 블록 색 입히기
  works/types.ts       예제 인터페이스 (WorkModule)
  works/index.ts       목차: 부(part)와 장(chapter). 제목, 설명, 썸네일, 불러오는 함수
  works/<id>/          장 하나 = 폴더 하나
```

## 찾기, 용어, 읽는 길, 복습

- **찾기** (`/` 또는 `Ctrl+K`): 장 제목, 용어, 본문을 한꺼번에 찾는다. 띄어쓰기는 따지지 않는다. 같은 것을 부르는 다른 이름은 `src/book/search.ts`의 `SAME`에 더한다.
- **용어**: 장마다 `src/book/terms/<id>.json`에 그 장이 가장 잘 설명하는 용어를 적는다 (`term`, `en`, `mean`, `step`).
- **복습**: 장마다 `src/book/quiz/<id>.json`에 네 문제를 적는다. 보기의 첫 번째가 정답이고 화면에서 섞인다. 틀린 문제는 1, 3, 7, 21일 뒤에 다시 나온다. 기록은 localStorage 에만 있다.
- **읽는 길**: `src/book/paths.ts`. 길을 따라가는 동안(`?path=<id>`)에는 이전/다음 장이 그 길의 순서를 따른다.
- 글의 한 자리로 바로 가는 주소: `#/works/<id>?at=<단계 id>`

## 글 읽어주기

글 영역 오른쪽 아래의 **듣기** 버튼을 누르면 화면에 보이는 문단부터 소리 내어 읽는다.

- 읽는 문단이 강조되고 글이 따라 스크롤된다. 단계형 글에서는 scene 도 같이 넘어간다.
- 읽는 중에 문단을 누르면 거기부터 읽는다. 속도 버튼(`1×`)은 누를 때마다 1 → 1.25 → 1.5 → 2 → 0.8 로 바뀐다.
- 코드 블록, 표, 가운데 정렬 수식, 글 속 버튼 줄, `::: silent` 구역(참고 자료 목록 등)은 건너뛴다.

읽는 방식은 두 가지이고 장마다 자동으로 정해진다.

| | 미리 만든 오디오 | 브라우저 내장 음성 |
|---|---|---|
| 언제 | 그 장에 `src/works/<id>/audio.json`이 있을 때 | 오디오가 없거나, 글을 고친 뒤 오디오를 다시 만들지 않았거나, 오디오 파일을 받지 못했을 때 |
| 음성 | Supertonic 3 (오픈 모델의 기본 목소리) | 기기의 한국어 음성 (없는 기기에서는 버튼이 안 보인다) |
| 폰 화면 꺼짐 | 계속 재생 | 대부분 멈춤 |

### 오디오 만들기

오디오는 PC 에서 만든다. CI 에서는 만들지 않는다.

**오디오 파일은 이 저장소에 넣지 않는다.** 글을 고칠 때마다 수 MB 파일이 git 기록에 쌓이기 때문이다. 별도 저장소 [gallery-audio](https://github.com/steampower33/gallery-audio)에 두고, 그 저장소의 GitHub Pages(`https://steampower33.github.io/gallery-audio/`)에서 받아 온다. 이 사이트와 같은 오리진이라 따로 설정할 것은 없다. 로컬에서는 이 저장소 옆에 `../gallery-audio` 폴더로 받아 둔다. 개발 서버가 그 폴더를 같은 경로로 내준다.

```bash
npm run audio:setup        # 처음 한 번: 모델(약 380MB)과 파이썬 가상 환경을 .tts/ 에 받는다. Python 3.11+ 필요
npm run audio              # 글이 바뀐 장만 다시 만든다
npm run audio -- bvh       # 그 장만
npm run audio -- --dry     # 오디오는 만들지 않고 대본만 뽑는다 (.tts/transcripts/<id>.txt)
```

- 결과는 `../gallery-audio/<id>.<해시>.mp3`(장 전체)와 `src/works/<id>/audio.json`(문단별 시작/끝 시각)이다. MP3 는 gallery-audio 저장소에, `audio.json`은 이 저장소에 커밋한다. **gallery-audio 를 먼저 푸시한다.** 순서가 바뀌면 그사이에 사이트가 아직 없는 파일을 찾다가 내장 음성으로 읽는다.
- gallery-audio 의 기록이 커지면 기록을 지우고 새로 올려도 된다. 그 저장소의 과거 기록에 기대는 것은 없다.
- 문단 음성은 `.tts/cache/`에 남으므로 글을 고치면 바뀐 문단만 새로 만든다. CPU 로 실제 길이의 절반쯤 걸린다.
- 목소리와 속도는 `tools/tts/config.json`에서 바꾼다 (`M1`~`M5`, `F1`~`F5`). 바꾸면 전부 다시 만든다.
- **대본 변환**: 모델은 숫자와 약어를 글자 그대로 읽으므로 `tools/tts/normalize.mjs`가 먼저 한국어 읽기로 푼다 (`29,954개` → `이만 구천구백오십사 개`, `BVH` → `비브이에이치`, `2~8` → `이에서 팔`). 어색하게 읽히는 낱말은 `tools/tts/lexicon.json`에 읽기를 추가한다. `--dry`로 뽑은 대본에는 바뀐 문단마다 원문이 `←` 뒤에 같이 나온다.
- 모델은 Supertone 의 Supertonic 3 이다 (코드 MIT, 모델 OpenRAIL-M, 개발이 끝나 보관된 저장소). 합성 음성이므로 재생 중에 "AI 음성"이라고 표시한다.

## 목차

`src/works/index.ts`의 `parts`가 책의 목차다. 부 아래에 장이 있고, 다룰 개념은 전부 미리 올려 두었다.

- `load`가 없는 장은 **예정** 장이다. 목차에 흐리게 자리만 잡고 열 수는 없다.
- `load`가 있으면 쓴 장이다. `draft: true`를 붙이면 "작성 중" 표시가 붙는다.
- 장의 코드와 글은 `load()`로 열 때 불러온다. 장이 늘어나도 첫 로딩 크기는 그대로다.
- 글을 끝까지 내린 장은 목차에 ✓가 붙는다 (브라우저 localStorage에 저장).
- 부 제목 옆의 `1 / 6`은 쓴 장 수 / 전체 장 수다.

## 새 장 추가

1. `src/works/<id>/index.ts`를 만든다. `<id>`는 URL에 쓰이므로 목차에 이미 적힌 id를 그대로 쓴다 (새 개념이면 영문 소문자와 `-`로 짓는다).

   ```ts
   import type { GpuContext } from '../types'

   export async function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext) {
     // 버퍼, 텍스처, 파이프라인 생성
   }
   export function frame(time: number) {
     // 매 프레임. time = init 이후 경과 초
   }
   export function dispose() {
     // 이벤트 리스너, 모듈 상태 정리
   }
   // 선택: 캔버스 픽셀 크기가 바뀔 때
   export function resize(width: number, height: number) {}
   ```

   선택으로 슬라이더와 설명 글을 붙일 수 있다.

   ```ts
   import type { ParamDef } from '../types'
   import notesHtml from './notes.md'

   // scene 위에 슬라이더 패널이 생긴다. 값이 바뀌면 setParam 이 불린다.
   export const params: readonly ParamDef[] = [
     { key: 'speed', label: '속도', min: 0, max: 2, step: 0.1, value: 1 },
   ]
   export function setParam(key: string, value: number) {}

   // scene 옆(좁은 화면에서는 아래)에 본문으로 나오는 글. notes.md 가 빌드할 때 HTML 문자열로 바뀌어 들어온다.
   export const notes = notesHtml
   ```

   **글은 Markdown 으로 쓴다** (`notes.md`). `vite-plugin-notes.ts`가 빌드할 때 HTML 로 바꾸므로 브라우저에는 변환기가 실리지 않는다. 표준 Markdown(표 포함)에 아래 문법을 더했다.

   ````md
   문장 속 수식 $E = mc^2$, 굵은 **핵심 용어**, `코드`.

   $$
   C = C_t + \frac{S(L)}{S(P)}\,N_L\,C_i
   $$

   ::: note
   덧붙이는 말. `tip`(요령), `warn`(주의), `lead`(도입 문단)도 같은 방식이다.
   :::

   ::: silent
   읽어주기가 건너뛰는 구역. 참고 자료 목록처럼 소리로 듣기 어려운 것을 감싼다.
   :::

   ```wgsl
   fn main() -> f32 { return 1.0; }   // 코드 블록에는 색이 입혀진다
   ```
   ````

   - 수식은 KaTeX 문법이다. 틀린 수식은 빌드 에러가 된다.
   - 굵은 글씨는 노란 강조색으로 보이므로 핵심 용어에만 쓴다.
   - 바깥 링크는 자동으로 새 탭에서 열린다. `[글자](#...)` 같은 페이지 안 링크는 쓰지 않는다 (해시 라우팅과 겹친다).
   - 줄 안에서 HTML 을 그대로 써도 된다.

   **단계형 글.** 글을 구역으로 나누고 구역마다 scene 상태를 정하면, 그 구역을 읽는 동안 scene 이 그 상태가 된다. 완성된 결과만 보여 주지 않고 개념을 한 단계씩 쌓아 갈 때 쓴다. `src/works/bvh`가 예시다.

   ```ts
   // 키 = 단계 id, 값 = 그 단계에서 기본값 대신 쓸 파라미터. 적지 않은 것은 기본값.
   export const steps = {
     plain: { boxes: 0 },
     boxes: { boxes: 1, depth: 3 },
   }
   ```

   ```md
   :::: step boxes 상자 씌우기

   ## 2. 상자 씌우기

   본문...

   ::: try
   깊이: [[1|depth=1]] [[3|depth=3]] [[끄기|boxes=0, depth=0]]
   :::

   ::::
   ```

   - `:::: step <id> <제목>`은 콜론 **네 개**다. 안에 `::: try`나 `::: note`(세 개)를 넣을 수 있게 하기 위해서다.
   - `[[라벨|key=값, key=값]]`은 누르면 파라미터를 바꾸는 버튼이다. 지금 값과 같으면 눌린 모양이 된다.
   - 글 영역 위에서 35% 지점을 지난 마지막 구역이 "읽는 단계"다. scene 오른쪽 위에 `2 / 5 · 상자 씌우기`처럼 표시된다 (제목을 생략하면 구역의 첫 `##` 제목).
   - 단계가 바뀌면 파라미터가 "기본값 + 그 단계의 값"으로 돌아간다. 슬라이더나 버튼으로 바꾼 값은 그 단계에 머무는 동안만 유지된다.
   - 단계 구역 밖의 글(참고 자료 등)은 직전 단계의 상태를 그대로 둔다. 그래서 마지막 단계는 보통 기본 상태(`{}`)로 둔다.

   **검증과 출처.** 책으로 읽을 글이므로 서술은 출처와 대조해서 쓴다. 데모가 돌아간다는 것은 알고리즘이 동작한다는 것만 보장하고, 인용, 연도, 다른 방법과의 비교는 보장하지 못한다.

   - 사실을 말하는 문장은 1차 출처(논문, 책, 명세)를 열어 확인한다. 데모에서 잰 숫자는 다시 잰다.
   - 확인하지 못한 서술은 빼거나 `::: warn` 상자로 그렇게 밝힌다.
   - 장 끝에 두 절을 둔다. `## 더 나아가기`는 이 장 다음에 갈 방향을 글로 설명하고 논문과 자료 링크를 단다. `## 근거와 참고 자료`는 검증한 날짜와, 본문의 어떤 서술을 어느 출처로 확인했는지를 적는다.
   - 링크 목록은 `::: silent`로 감싸 읽어주기에서 뺀다.

2. `src/works/index.ts`의 `parts`에서 알맞은 부에 항목을 더한다. `load`를 빼고 `{ id, title }`만 적으면 예정 장이 된다. `load`가 돌려주는 모듈이 인터페이스와 맞지 않으면 타입 에러가 난다.

   ```ts
   import myWorkThumbnail from './my-work/thumbnail.svg'

   {
     id: 'my-work',
     title: '제목',
     description: '목차에 보이는 한 줄 설명',
     thumbnail: myWorkThumbnail, // 선택. 목차에 올렸을 때 뜨는 미리보기
     load: () => import('./my-work'),
   },
   ```

   썸네일만 여기서 바로 import 하고, 나머지는 `load()`가 불릴 때 따로 받아 온다.

### 예제 실행 규칙

- 예제마다 새 `GPUDevice`가 만들어진다. 예제를 떠나면 `dispose()` 뒤에 `device.destroy()`가 호출되어 그 디바이스로 만든 GPU 리소스가 모두 해제된다.
- 한 번에 한 예제만 실행된다. 이전 예제의 정리가 끝나야 다음 `init`이 시작되므로 상태를 모듈 수준 변수에 둬도 된다.
- `init`이 호출될 때 캔버스는 이미 `navigator.gpu.getPreferredCanvasFormat()` 포맷, `alphaMode: 'opaque'`로 configure 되어 있다. 다른 설정이 필요하면 `init`에서 `gpu.context.configure()`를 다시 호출한다. 렌더 파이프라인의 color target format은 `gpu.format`을 쓴다.
- 캔버스의 실제 픽셀 수는 CSS px 의 2배까지다 (`gpu/runner.ts`의 `MAX_PIXEL_RATIO`). 픽셀 밀도가 3 이상인 폰에서도 2배로 그리고 늘려서 보여 준다.
- 좁은 화면에서 scene 은 16:9 로 작게 놓인다. 캔버스 위에 직접 얹는 글자판 등은 작은 크기에서도 가리지 않게 만든다.
- 캔버스가 화면 밖에 있거나 탭이 숨겨지면 루프가 멈추고, 그동안의 시간은 `time`에 더해지지 않는다.
- 검증 에러(셰이더 컴파일 에러 등)는 브라우저 콘솔에 `[WebGPU]`로 찍힌다.

### WGSL 파일 분리

Vite의 `?raw` import로 셰이더를 별도 파일에 둘 수 있다.

```ts
import shaderCode from './shader.wgsl?raw'
const module = device.createShaderModule({ code: shaderCode })
```

## 블로그에서 연결

```html
<!-- 링크 -->
<a href="https://steampower33.github.io/gallery/#/works/tv-static">TV Static</a>

<!-- 글을 접고 scene 만 크게 보이는 링크 (글은 기본으로 열려 있다) -->
<a href="https://steampower33.github.io/gallery/#/works/tv-static?notes=0">TV Static 크게 보기</a>

<!-- 임베드: ?embed=1 이면 목차와 글 없이 캔버스만. &controls=1 을 붙이면 슬라이더도 보인다 -->
<iframe src="https://steampower33.github.io/gallery/#/works/tv-static?embed=1"
        width="800" height="450" style="border:0" loading="lazy"></iframe>

<!-- 단계형 글의 특정 단계 상태로 임베드: &step=<단계 id> -->
<iframe src="https://steampower33.github.io/gallery/#/works/bvh?embed=1&step=traverse"
        width="800" height="450" style="border:0" loading="lazy"></iframe>
```

블로그(`steampower33.github.io`)와 같은 오리진이라 iframe 권한 설정은 필요 없다. Jekyll 저장소에 `gallery/` 폴더를 만들면 이 사이트와 경로가 겹치므로 피한다.

## 배포

`main`에 push하면 `.github/workflows/deploy.yml`이 빌드하고 GitHub Pages에 배포한다.
처음 한 번은 GitHub 저장소의 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿔야 한다.
