<!-- TV Static 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다. 끝의 코드 자리표시자에는 static.wgsl 전체가 들어간다 (index.ts). -->

::: lead
아날로그 TV 노이즈가 실제로 왜, 어떻게 생기는지 정리하고, 이를 WebGPU(WGSL) 프래그먼트 셰이더로 옮긴 방법을 적었다. 옆 화면의 파라미터를 움직이면 각 요소가 화면에 어떻게 드러나는지 바로 볼 수 있다.
:::

## 1. 진짜 TV 노이즈의 정체

방송 신호가 없는 채널에 아날로그 TV를 맞추면, 자동 이득 조절(AGC) 회로가 튜너와 중간주파(IF) 증폭단의 이득(gain)을 최대로 올린다. AGC는 신호가 약할수록 더 크게 증폭하는 회로이기 때문이다. 그러면 안테나와 회로가 받아들이는 온갖 잡음이 그대로 화면 밝기로 그려진다. 이것이 "snow(눈)"라고 부르는 지지직 화면이다.

- **대부분은 수신기 자체의 열잡음(thermal noise)**이다. 특히 안테나가 연결된 첫 번째 증폭 트랜지스터에서 많이 나온다.
- 그 밖에 대기 잡음, 주변 전자기기가 내는 전파 같은 외부 잡음도 섞인다.
- **아주 작은 일부는 우주 배경 복사(CMB)**, 즉 빅뱅의 잔광이다. 1964년 펜지어스와 윌슨이 안테나에서 지워지지 않는 잡음을 쫓다가 CMB를 발견한 일화와 이어진다 (논문은 1965년).

::: warn
CMB가 "약 1%"라는 수치는 대중 과학 기사에서 자주 인용되지만, 측정이나 계산 근거를 제시한 1차 출처는 찾지 못했다. "아주 작은 일부" 정도로만 받아들이는 것이 안전하다.
:::

### 시각적 특징 (구현할 때 참고할 사실들)

| 특징 | 이유 |
| --- | --- |
| **거의 흑백**이다 | 컬러 TV는 컬러 버스트(color burst) 신호가 없으면 *color killer* 회로가 색 신호 처리를 꺼 버린다. 그래서 대부분 회색 알갱이로 보인다. 이 회로가 동작하지 않으면 잡음이 색색의 알갱이로 나타난다. |
| 프레임마다 **완전히 새로 바뀐다** | 열잡음은 거의 백색 잡음이라 시간적으로 상관이 없다. 직전 프레임과 관계없는 패턴이 나온다. |
| 알갱이가 **가로로 조금 길다** | 아날로그 영상은 주사선을 따라 가로 방향으로 연속 신호인데, 대역폭이 제한되어 가로 방향의 세밀함에 한계가 있다. 세로는 주사선 단위로 끊긴다. (알갱이가 가로로 길어 보인다는 것은 여기서 끌어낸 추론이다.) |
| 밝기 분포가 **가우시안**에 가깝다 | 열잡음의 진폭은 정규분포에 가깝다. 균일 분포 난수를 그대로 쓰면 "너무 디지털"해 보이니, 여러 개를 평균내 대략적인 종 모양 분포를 흉내 낸다. 3개 평균은 꼬리가 없는 거친 근사다. |
| **주사선**이 보인다 | NTSC는 525줄(보이는 건 약 480줄), 약 60필드/초(컬러는 59.94) 인터레이스다. 줄 사이의 어두운 틈이 질감을 만든다. |
| 가끔 **흐르는 띠**나 **가로 흔들림**이 있다 | 동기 신호를 잃으면 그림이 위아래로 굴러가거나(roll) 가로로 찢어진다. 다만 순수한 노이즈에는 굴러갈 그림이 없다. 이 예제의 롤링 띠와 가로 흔들림은 약한 신호가 섞인 "고장 난 TV" 느낌을 내는 연출이다. |
| "쉬이이" 하는 **소리** | 소리도 잡음이 된다 (라디오가 빈 주파수에서 내는 소리와 같다). 화면과 같이 내면 체감이 크게 좋아진다. |

## 2. 화면 요소 분해 → 셰이더 구현 대응

| 요소 | 셰이더 구현 | 우선순위 |
| --- | --- | --- |
| 기본 노이즈 | (셀 좌표, 프레임 번호)를 정수 해시에 넣어 0~1 난수. 셀 크기로 알갱이 크기를 조절한다. | 필수 |
| 가우시안 분포 | 난수 3개를 평균내 대비를 다시 늘린다. (정확히 하려면 Box–Muller) | 높음 |
| 가로 번짐 | 셀을 가로로 1.5~2배 넓게 잡는다. 또는 x 방향으로 이웃 샘플과 섞는다. | 높음 |
| 프레임 레이트 고정 | `frame = floor(time * fps)`. 144Hz 모니터에서도 30~60fps처럼 보이게 한다. | 높음 |
| 주사선 | `cos(y * π / 줄높이)`로 밝기를 살짝 낮춘다. 주기가 줄높이의 2배라서 알갱이 두 줄에 한 번 어두워진다. | 중간 |
| 롤링 띠 | `fract(uv.y + time * speed)`로 굴러가는 밝은/어두운 띠를 만든다. | 중간 |
| 줄 단위 가로 흔들림 | (줄 번호, 프레임) 해시로 줄마다 x 오프셋을 준다. | 중간 |
| 약한 색 얼룩 | 다른 시드로 뽑은 RGB 난수를 아주 조금 섞는다. 0이면 완전 흑백이다. | 낮음 |
| 비네팅 / 화면 곡률 | 가장자리 어둡게, uv를 배럴 왜곡한다. | 낮음 |
| 인광 잔상 | 이전 프레임 텍스처와 섞는다 (ping-pong). 텍스처 2장이 필요하다. | 선택 |

## 3. GPU에서 난수 만들기

셰이더에는 `rand()`가 없고 이전 프레임 상태도 없으니, **입력 좌표 → 난수**인 해시 함수를 쓴다. 입력은 `(셀 x, 셀 y, 프레임 번호)`다.

### 흔한 함정: `fract(sin(dot(p, …)) * 43758.5453)`

인터넷 셰이더에 가장 많이 보이는 한 줄 난수지만, `sin`의 정밀도가 GPU/드라이버마다 달라서 기기에 따라 줄무늬 패턴이 생기거나 결과가 달라진다. WGSL 명세가 `sin`에 요구하는 정확도는 입력이 $[-\pi, \pi]$ 안일 때 절대 오차 $2^{-11}$ 이하뿐이고, 그 밖의 입력에는 기준이 없다. 여기에 43758.5453을 곱하면 허용된 오차가 ±21쯤으로 커지므로 소수 부분은 사실상 구현마다 다르다. 그래서 입력(좌표, 시간)이 커질수록 더 믿을 수 없다. Dave Hoskins의 "Hash without Sine"(2014)은 `sin`을 쓰지 않는 대안이다.

### 추천: 정수 해시 PCG (pcg3d)

Jarzynski & Olano의 논문 *Hash Functions for GPU Rendering*(JCGT 2020)은 100개가 넘는 해시 변형(기본 해시 약 30종)을 품질(TestU01 BigCrush에서 실패한 검정 수)과 속도로 비교했다. 결론은 "모든 용도에 맞는 해시는 없다"이고, 속도와 품질의 균형이 좋은 해시들을 용도별로 제시한다. 그중 3·4차원 입력/출력에는 **pcg3d**와 **pcg4d**를 고품질 기본 선택으로 권한다. WGSL은 `u32` 곱셈과 덧셈이 오버플로 시 래핑되므로 그대로 옮길 수 있다.

```
fn pcg3d(v_in: vec3u) -> vec3u {
var v = v_in * 1664525u + 1013904223u;
v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
v ^= v >> vec3u(16u);
v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
return v;
}
// 0..1 실수로: vec3f(pcg3d(...)) / 4294967295.0   (f32 정밀도 때문에 1.0 도 나올 수 있다)
```

입력이 `(x, y, frame)` 세 개라 pcg3d가 딱 맞는다. 출력도 3개라서 그대로 평균내 가우시안 근사에 쓰거나, RGB 색 얼룩으로 쓸 수 있다.

::: note
좌표를 `u32`로 바꾸기 전에 음수가 되지 않게 오프셋을 더한다. WGSL에서 실수를 정수로 바꾸면 대상 타입의 범위로 잘린 뒤 0 쪽으로 내림되므로, 음수 `f32`는 전부 `0u`가 되어 같은 값이 반복된다.
:::

## 4. 갤러리 예제 구조로 옮기기

이 저장소의 예제는 `WorkModule`(`init`, `frame(time)`, `dispose`, 선택적 `resize`)을 export 한다. 지지직 효과는 정점 버퍼 없이 **전체 화면 삼각형 하나 + 유니폼 버퍼 하나**로 충분하다.

1. `src/works/tv-static/index.ts`와 `thumbnail.svg`를 만들고 `src/works/index.ts`의 목차에 등록한다.
2. `init`: 셰이더 모듈, 렌더 파이프라인(`format`은 넘겨받은 `gpu.format`), 48바이트 유니폼 버퍼, 바인드 그룹을 만든다. 캔버스 크기는 `canvas.width/height`에서 읽는다.
3. `frame(time)`: 해상도, 시간, 파라미터를 `queue.writeBuffer`로 올리고 `draw(3)`을 한 번 호출한다.
4. `resize`: 해상도는 매 프레임 유니폼으로 보내므로 따로 다시 만들 리소스가 없다. 캔버스 참조만 들고 있으면 된다.

```
// src/works/tv-static/index.ts (뼈대)
import type { GpuContext } from '../types'
import shaderCode from './static.wgsl?raw'   // Vite의 ?raw 로 문자열 import

let device: GPUDevice | null = null
let context: GPUCanvasContext | null = null
let canvas: HTMLCanvasElement | null = null
let pipeline: GPURenderPipeline
let uniformBuffer: GPUBuffer
let bindGroup: GPUBindGroup
const uniforms = new Float32Array(12)

export function init(c: HTMLCanvasElement, d: GPUDevice, gpu: GpuContext) {
canvas = c; device = d; context = gpu.context
const module = d.createShaderModule({ code: shaderCode })
pipeline = d.createRenderPipeline({
  layout: 'auto',
  vertex: { module, entryPoint: 'vs' },
  fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format }] },
})
uniformBuffer = d.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
bindGroup = d.createBindGroup({
  layout: pipeline.getBindGroupLayout(0),
  entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
})
}

export function frame(time: number) {
if (!device || !context || !canvas) return
uniforms.set([canvas.width, canvas.height, time, /* grain */ 1.5, /* scan */ 0.35,
              /* roll */ 0.5, /* chroma */ 0.1, /* fps */ 30, devicePixelRatio, /* jitter */ 0.2])
device.queue.writeBuffer(uniformBuffer, 0, uniforms)
const encoder = device.createCommandEncoder()
const pass = encoder.beginRenderPass({ colorAttachments: [{
  view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store',
  clearValue: { r: 0, g: 0, b: 0, a: 1 } }] })
pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup); pass.draw(3); pass.end()
device.queue.submit([encoder.finish()])
}

export function dispose() { device = null; context = null; canvas = null }
```

아래는 이 예제가 실제로 쓰는 셰이더(`static.wgsl`) 전체다.

```
{{shader}}
```

## 5. 주의할 점

- **알갱이 크기는 CSS 픽셀 기준으로.** 러너가 캔버스를 `CSS 크기 × devicePixelRatio`로 맞추므로, 셀 크기에 `dpr`을 곱하지 않으면 레티나/4K에서 노이즈가 너무 잘아져 회색 면처럼 보인다.
- **프레임 레이트를 고정한다.** 노이즈를 rAF마다 갱신하면 고주사율 모니터에서 너무 빨라 오히려 평평한 회색으로 보인다. 실제 TV는 초당 약 60필드로 노이즈가 바뀐다. 30~60 사이에서 고르면 되고, 이 예제는 덜 번쩍이는 30을 기본으로 했다.
- **밝기 기준.** 선호 캔버스 포맷(플랫폼에 따라 `bgra8unorm` 또는 `rgba8unorm`)은 셰이더 출력값을 변환 없이 저장하고, 캔버스는 그 값을 sRGB로 인코딩된 값으로 해석한다. 그래서 별도 감마 처리 없이 0~1을 "보이는 밝기"로 다루면 된다. 캔버스 자체는 `-srgb` 포맷으로 설정할 수 없고 `viewFormats`로 `-srgb` 뷰를 만들어야 하는데, 그 뷰에 쓰면 선형 → sRGB 인코딩이 적용되어 같은 값이 더 밝게 보인다.
- **해시 입력의 정밀도.** 실수 기반 해시는 입력의 아주 작은 차이도 크게 증폭한다. Phaser 4 개발기에는 정지한 노이즈 패턴이 Chrome에서 가끔 다른 상태로 깜빡였다는 사례가 있다 (작성자는 브라우저가 렌더링 장치를 바꾸는 탓으로 추정했다). 이런 기기 의존성을 피하려면 `floor`로 셀 정수 좌표를 만든 뒤 `u32` 정수 해시를 쓴다. 정수 연산은 기기에 관계없이 결과가 같다.
- **광과민성.** 웹 접근성 지침(WCAG 2.3.1)은 1초에 3번 넘게 번쩍이는 것을 피하라고 한다. 잘고 고른 노이즈 알갱이는 예외로 보지만, 화면 넓은 영역의 밝기가 바뀌는 롤링 띠는 해당할 수 있다. 띠의 밝기 변화를 과하게 주지 말고, 필요하면 블로그 임베드에서는 강도를 낮춘다.
- **시간 값.** 러너의 `time`은 초 단위 누적값이다. 프레임 번호를 담는 `u32` 자체는 30fps로 4년 넘게 버티지만, 이 예제는 프레임 번호를 `f32`로 계산하므로 $2^{24}$ 프레임(30fps로 약 6.5일)을 넘으면 정밀도가 떨어져 프레임 번호가 건너뛴다. 오래 켜 둘 화면이라면 CPU에서 정수 프레임 번호를 계산해 `u32` 유니폼으로 넘긴다.

## 6. 확장 아이디어

- **채널 전환**: 클릭하면 노이즈가 걷히고 약한 신호(테스트 패턴, 희미한 이미지)가 비쳐 보이도록 `signal` 값을 섞는다. 약한 신호 + 노이즈가 "잡히다 말다 하는" 느낌을 준다.
- **소리**: Web Audio로 무작위 샘플을 채운 `AudioBuffer`를 반복 재생하고, 밴드패스 필터로 TV 스피커 느낌을 낸다. 브라우저 자동재생 정책 때문에 사용자 클릭 이후에만 시작할 수 있다.
- **CRT 질감**: 배럴 왜곡, RGB 섀도 마스크/어퍼처 그릴, 블룸. Timothy Lottes의 CRT 셰이더가 널리 쓰이는 참고 자료다.
- **인광 잔상**: 렌더 타겟 텍스처 2장을 번갈아 쓰며 `mix(prev, cur, 0.6)`. 노이즈가 조금 부드러워지고 아날로그 느낌이 강해진다.
- **VHS 계열**: 테이프 주름, 트래킹 노이즈, 색 번짐(chroma bleed)까지 가면 VCR 왜곡 셰이더들(FMS_Cat, Ryk)을 참고한다.

## 7. 더 나아가기

이 장은 "좌표를 넣으면 난수가 나오는 해시"까지 다뤘다. 여기서 갈 수 있는 방향은 세 가지다. 첫째는 해시 위에 **노이즈 함수**(value, Perlin, simplex, Worley, fBm)를 쌓는 것이다. 둘째는 백색 잡음보다 눈에 덜 거슬리는 **블루 노이즈와 저불일치 수열**로, 레이 트레이싱의 샘플링과 바로 이어진다. 셋째는 이 화면을 더 진짜처럼 만드는 **CRT/VHS 후처리**다.

::: silent
**노이즈 함수**

- [Ken Perlin — Improving Noise (SIGGRAPH 2002)](https://mrl.cs.nyu.edu/~perlin/paper445.pdf): 그래디언트 노이즈의 1차 출처. 보간 함수와 그래디언트 집합을 고친 개선판
- [Stefan Gustavson — Simplex noise demystified (2005)](https://github.com/stegu/perlin-noise/blob/master/simplexnoise.pdf): simplex 노이즈를 코드와 함께 풀어 쓴 설명
- [The Book of Shaders — Noise](https://thebookofshaders.com/11/), [More noise](https://thebookofshaders.com/12/): 백색 잡음에서 value, 그래디언트, simplex, 셀룰러 노이즈까지 직접 만져 보며 따라가는 글
- [Inigo Quilez — fBm](https://iquilezles.org/articles/fbm/): 옥타브를 쌓을 때 허스트 지수와 게인이 결과를 어떻게 바꾸는지
- [Gustavson & McEwan — psrdnoise](https://github.com/stegu/psrdnoise): WGSL 포팅이 들어 있는 실전용 노이즈 구현

**해시와 난수의 배경**

- [Melissa O'Neill — PCG: A Family of Simple Fast Space-Efficient Statistically Good Algorithms for Random Number Generation (2014)](https://www.pcg-random.org/paper.html): pcg3d의 바탕이 된 PCG의 원 논문

**블루 노이즈와 저불일치 수열**

- [Christoph Peters — Free blue noise textures (2016)](https://momentsingraphics.de/BlueNoise.html): CC0 블루 노이즈 텍스처와 void-and-cluster 구현
- [Wolfe 외 — Scalar Spatiotemporal Blue Noise Masks (2021)](https://arxiv.org/abs/2112.09629): 시간 방향으로도 고르게 퍼지는 블루 노이즈. 프레임마다 바뀌는 노이즈에 바로 해당한다
- [Heitz 외 — A Low-Discrepancy Sampler that Distributes Monte Carlo Errors as a Blue Noise in Screen Space (2019)](https://perso.liris.cnrs.fr/david.coeurjolly/publication/heitz-19/): 블루 노이즈와 저불일치 수열을 잇는 논문
- [Physically Based Rendering 4판, 8장 Sampling and Reconstruction](https://pbr-book.org/4ed/Sampling_and_Reconstruction): 샘플링 이론과 저불일치 샘플러의 교과서적 설명
- [Jorge Jimenez — Next Generation Post Processing in Call of Duty: Advanced Warfare (SIGGRAPH 2014)](https://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare/): 값싼 화면 공간 노이즈인 interleaved gradient noise의 출처

**CRT, VHS, 필름 그레인**

- [Timothy Lottes — CRT 셰이더 (libretro 사본)](https://github.com/libretro/glsl-shaders/blob/master/crt/shaders/crt-lottes.glsl): 섀도 마스크, 주사선, 화면 곡률을 읽기 좋은 코드로. [Shadertoy 원본](https://www.shadertoy.com/view/MsjXzh)
- [Libretro Docs — CRT Shaders](https://docs.libretro.com/shader/crt/): crt-royale, crt-geom 등 CRT 셰이더 목록
- [WebGPU Fundamentals — Post Processing: Basic CRT Effect](https://webgpufundamentals.org/webgpu/lessons/webgpu-post-processing.html): 인광 잔상이나 CRT 효과에 필요한 "텍스처에 그린 뒤 후처리" 구조를 WebGPU로
- [ntsc-rs](https://github.com/valadaptive/ntsc-rs): 색 번짐, 트래킹 노이즈, 테이프 열화를 신호 수준에서 흉내 내는 구현
- [Ryk — VCR distortion (Shadertoy)](https://www.shadertoy.com/view/ldjGzV), [FMS_Cat — VCR distortion (Shadertoy)](https://www.shadertoy.com/view/MdffD7): VHS 계열 셰이더
- [Godot Shaders — VHS and CRT monitor effect](https://godotshaders.com/shader/vhs-and-crt-monitor-effect/): 롤링 띠 파라미터(roll speed, roll size) 예시
- [Newson 외 — Realistic Film Grain Rendering (IPOL 2017)](https://www.ipol.im/pub/art/2017/192/): 물리 기반 필름 그레인. TV 노이즈의 필름판
:::

## 8. 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. 물리 쪽 서술은 대부분 위키백과에 기대고 있고 교과서급 출처는 확인하지 못했다. 근거를 찾지 못한 서술은 본문에 그렇게 적었다.

::: silent
**TV 노이즈의 원인**

- [Noise (video) — Wikipedia](https://en.wikipedia.org/wiki/Noise_\(video\)): 수신기 열잡음, 첫 단 트랜지스터, 대기 잡음과 주변 기기 전파
- [Automatic gain control — Wikipedia](https://en.wikipedia.org/wiki/Automatic_gain_control), [Analog television — Wikipedia](https://en.wikipedia.org/wiki/Analog_television): 약한 신호에서 이득이 최대가 되는 AGC, 동기 신호를 잃었을 때의 roll과 찢어짐, 영상 대역폭
- [Johnson–Nyquist noise — Wikipedia](https://en.wikipedia.org/wiki/Johnson%E2%80%93Nyquist_noise): 열잡음이 거의 백색이고 진폭이 가우시안에 가깝다는 것
- [Color killer — Wikipedia](https://en.wikipedia.org/wiki/Color_killer): 컬러 버스트가 없으면 색 처리를 끄는 회로
- [NTSC — Wikipedia](https://en.wikipedia.org/wiki/NTSC): 525줄, 60필드/초, 59.94
- [Discovery of cosmic microwave background radiation — Wikipedia](https://en.wikipedia.org/wiki/Discovery_of_cosmic_microwave_background_radiation): 1964년 펜지어스와 윌슨의 발견
- [Universe Today — The switch to digital switches off Big Bang TV signal](https://www.universetoday.com/articles/the-switch-to-digital-switches-off-big-bang-tv-signal): "약 1% 이하"라는 수치가 나오는 기사. 근거는 제시하지 않는다

**해시**

- [Jarzynski & Olano — Hash Functions for GPU Rendering (JCGT 2020)](https://www.jcgt.org/published/0009/03/02/): 해시 비교와 pcg3d. [PDF](https://www.jcgt.org/published/0009/03/02/paper.pdf)
- [Nathan Reed — Hash Functions for GPU Rendering (2021)](https://reedbeta.com/blog/hash-functions-for-gpu-rendering): 논문 요약과 PCG 사용 시 주의점
- [Dave Hoskins — Hash without Sine (Shadertoy, 2014)](https://www.shadertoy.com/view/4djSRW): `sin`을 쓰지 않는 해시
- [munrocket — WGSL Noise Algorithms (gist)](https://gist.github.com/munrocket/236ed5ba7e409b8bdf1ff6eca5dcdc39): WGSL로 옮긴 해시와 노이즈 모음
- [Pngine — Procedural noise 샘플](https://hugodaniel.com/pages/pngine/docs/samples/procedural-noise/): 프래그먼트 셰이더 해시 노이즈와 시간 유니폼
- [Phaser 4 Dev Log: Noise, Cellular Noise, and Hash Functions (2026)](https://phaser.io/news/2026/03/phaser-4-noise-cellular-noise-devlog): 정지 노이즈가 Chrome에서 깜빡인 사례

**명세와 문서**

- [WGSL 명세](https://www.w3.org/TR/WGSL/): 정수 오버플로 래핑(6.2.3), 내장 함수 정확도와 `sin`(15.7.4), 실수 → 정수 변환(15.7.6)
- [WebGPU 명세](https://www.w3.org/TR/webgpu/): 선호 캔버스 포맷, 캔버스에 `-srgb` 포맷을 쓰는 방법
- [MDN — devicePixelRatio](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio), [MDN — Web Audio 모범 사례](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices): CSS 픽셀과 실제 픽셀, 사용자 동작 뒤에 오디오 시작
- [WCAG 2.3.1 Three Flashes or Below Threshold](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html): 번쩍임 기준
:::
