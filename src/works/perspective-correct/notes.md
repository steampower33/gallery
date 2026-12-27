<!-- 원근 보정 보간 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 math.ts 전체가 들어간다. -->

::: lead
[무게중심 좌표 장](#/works/barycentric)에서 꼭짓점의 값을 삼각형 안쪽으로 섞는 법을 봤고, 끝에 숙제를 하나 남겼다. 화면에서 구한 비율로 그대로 섞으면 **원근이 틀린다**는 것이다. 이 장은 왜 틀리는지, 그리고 GPU가 어떻게 바로잡는지를 다룬다. 답은 나눗셈 한 번이다.
:::

:::: step warp 휘는 무늬

## 1. 그대로 섞으면 무늬가 휜다

바닥이 멀리 뻗어 있다. 사각형 하나고, 삼각형 둘로 되어 있다. 노란 선이 삼각형의 테두리다. 네 꼭짓점에 텍스처 좌표를 주고 체크무늬를 입혔다.

픽셀마다 화면에서 무게중심 좌표를 구하고, 그 비율로 텍스처 좌표를 **그대로** 섞었다. 결과가 이상하다.

- 칸의 크기가 멀리 가도 줄지 않는다. 화면에서 같은 간격으로 놓였다.
- 두 삼각형이 만나는 대각선에서 무늬가 꺾인다.

::: try
[[그대로 섞기|mode=0]] [[원근 보정|mode=1]]
:::

원근 보정을 누르면 우리가 아는 바닥이 된다. 먼 칸이 작아지고 대각선이 사라진다. 두 그림의 꼭짓점은 똑같다. 다른 것은 안쪽을 채우는 방법뿐이다.

화면에서 그대로 섞는 방법을 **아핀 보간**이라고 한다.

::::

:::: step side 옆에서 보면

## 2. 옆에서 본 그림

왜 틀리는지 보려고 장면을 옆에서 봤다. 왼쪽에 카메라가 있고, 세로선이 화면이다. 아래에 바닥이 A에서 B까지 뻗어 있다. 바닥은 **같은 길이**의 칸 여덟 개로 나뉘어 있다.

카메라에서 칸의 경계마다 선을 그어 화면과 만나는 자리를 찍었다. 화면에 맺힌 칸들을 보자. 가까운 칸은 화면에서 길고, 먼 칸은 짧다. 맨 앞 칸 하나가 화면에서 차지하는 길이가 뒤쪽 칸 여러 개를 합친 것보다 길다.

원근 투영이 원래 하는 일이다. 같은 크기라도 멀면 작게 보인다. 그러니 **바닥에서 고른 간격은 화면에서 고르지 않다.** 거꾸로도 마찬가지다. 화면에서 고른 간격은 바닥에서 고르지 않다.

::::

:::: step half 화면의 절반

## 3. 화면의 절반은 표면의 절반이 아니다

노란 점은 화면에서 A와 B의 **딱 가운데**다. 이 픽셀의 값을 구하려고 한다.

아핀 보간은 이렇게 생각한다. "화면에서 절반 왔으니 A의 값과 B의 값을 반씩 섞자." 빨간 고리가 그 자리, 바닥의 50퍼센트 지점이다.

그런데 카메라에서 노란 점을 지나는 선을 그어 보면 바닥의 훨씬 앞쪽에 닿는다. 초록 점이다. 이 픽셀이 실제로 보고 있는 곳은 바닥의 20퍼센트 지점이다.

화면의 노란 점을 끌어서 움직여 보자.

::: try
[[25%|t=0.25]] [[50%|t=0.5]] [[75%|t=0.75]] [[95%|t=0.95]]
:::

화면에서 75퍼센트를 가도 바닥에서는 아직 절반에 못 미친다. 화면의 위쪽 끝 조금이 바닥의 뒤쪽 절반을 다 담고 있다. 아핀 보간은 이 쏠림을 모르고 먼 쪽의 값을 너무 일찍 가져온다.

::::

:::: step recip 고르게 변하는 것

## 4. 화면에서 고르게 변하는 것은 따로 있다

그렇다면 화면에서 그대로 섞어도 되는 양은 없을까. 있다. **거리의 역수**다.

화면 위쪽의 마지막 줄을 보자. A와 B와 지금 점에서의 "1 나누기 거리"가 적혀 있다. 노란 점을 화면의 25퍼센트 자리에 놓았다. 그 값은 A의 값과 B의 값 사이를 정확히 25퍼센트 간 값이다. 다른 자리로 옮겨도 늘 그렇다.

까닭은 투영의 식에 있다. 화면의 좌표는 원래 좌표를 거리로 나눈 것이다. 평평한 면 위에서는 좌표와 거리가 일차식으로 얽혀 있어서, 거리로 나누고 나면 **1/거리가 화면 좌표의 일차식**이 된다.

같은 까닭으로, 어떤 값이든 **거리로 나눈 것**은 화면에서 고르게 변한다. 텍스처 좌표를 $u$, 거리를 $w$라고 하면 $u$를 $w$로 나눈 값이 그렇다.

여기서 방법이 나온다.

1. 꼭짓점마다 $u$를 $w$로 나눈 값과 $w$의 역수를 구한다.
2. 이 둘을 화면의 무게중심 좌표로 **그대로** 섞는다. 둘 다 화면에서 고르게 변하니 섞어도 된다.
3. 픽셀에서 앞의 것을 뒤의 것으로 **나눈다**.

$$u = \frac{b_0\,\dfrac{u_0}{w_0} + b_1\,\dfrac{u_1}{w_1} + b_2\,\dfrac{u_2}{w_2}}{b_0\,\dfrac{1}{w_0} + b_1\,\dfrac{1}{w_1} + b_2\,\dfrac{1}{w_2}}$$

$b$가 화면의 무게중심 좌표다. 여기서 $w$는 [좌표계 변환 장](#/works/coordinate-spaces)의 클립 좌표 넷째 성분이다. 원근 투영에서는 카메라에서 잰 거리가 들어 있다.

::::

:::: step correct 원근 보정

## 5. 픽셀마다 나눗셈 한 번

그 식으로 다시 그렸다. 칸이 멀수록 작아지고, 삼각형의 경계가 보이지 않는다.

이것이 **원근 보정 보간**이다. 지금의 GPU는 따로 말하지 않아도 모든 값을 이렇게 섞는다. 정점 셰이더가 내놓은 위치에 $w$가 들어 있으므로 GPU는 필요한 것을 다 갖고 있다.

같은 일을 다르게 볼 수도 있다. 무게중심 좌표 자체를 고치는 것이다. 각 몫을 그 꼭짓점의 $w$로 나누고, 합이 1이 되게 다시 맞춘다. **먼 꼭짓점의 몫이 줄어든다.** 아핀 보간이 먼 쪽의 값을 너무 일찍 가져오던 것을 바로잡는 셈이다.

값마다 나눗셈이 필요한 것은 아니다. $w$의 역수를 한 번 섞고 그 역수를 구해 두면, 나머지 값은 곱셈으로 된다.

::::

:::: step flat 마주 보면

## 6. 차이가 없는 경우

면을 세워서 카메라를 **똑바로 마주 보게** 했다. 보간은 다시 아핀이다. 그런데 무늬가 멀쩡하다.

::: try
[[그대로 섞기|mode=0]] [[원근 보정|mode=1]]
:::

둘을 오가도 그림이 같다. 모든 꼭짓점의 거리가 같으면 식의 $w$가 위아래에서 약분되어 아핀 보간과 같아진다.

::: try
뒤로 뻗은 길이: [[0 (마주 봄)|depth=0,mode=0]] [[2|depth=2,mode=0]] [[5|depth=5,mode=0]] [[10|depth=10,mode=0]]
:::

길이를 늘려 보자. 삼각형 안에서 **거리의 차이가 클수록** 아핀 보간이 많이 틀린다. 멀리 있는 작은 삼각형은 거의 안 틀리고, 카메라 바로 앞에서 멀리까지 뻗은 큰 삼각형이 가장 심하다. 바닥과 벽이 딱 그런 삼각형이다.

::::

:::: step subdivide 잘게 나누기

## 7. 나눗셈이 비쌌던 시절

픽셀마다 나눗셈을 하는 것은 옛 기계에는 큰 부담이었다. 1994년에 나온 첫 플레이스테이션은 텍스처를 아핀으로만 입혔다. 그 시절 게임의 바닥과 벽이 카메라가 움직일 때 울렁거린 까닭 가운데 하나다.

그때 쓰던 해법이 **잘게 나누기**다. 사각형을 가로세로 넷으로 쪼갰다. 보간은 여전히 아핀이다.

::: try
[[1 × 1|sub=1]] [[2 × 2|sub=2]] [[4 × 4|sub=4]] [[8 × 8|sub=8]]
:::

삼각형이 작아지면 삼각형 하나 안에서 거리의 차이가 줄어든다. 꼭짓점의 자리는 정확하므로, 오차는 꼭짓점 사이에서만 생기고 그 폭이 줄어든다. 여덟으로 나누면 거의 맞아 보인다. 대신 삼각형이 64배가 된다.

1996년의 Quake는 소프트웨어로 그리면서 다른 절충을 했다. 가로줄을 따라 **16픽셀마다** 한 번씩만 나눗셈을 해서 정확한 값을 구하고, 그 사이는 그대로 섞었다.

::::

:::: step free 직접 만져 보기

## 8. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

::: try
[[바닥, 그대로 섞기|view=1,mode=0,sub=1]] [[바닥, 원근 보정|view=1,mode=1,sub=1]] [[옆에서 보기|view=0]]
:::

- 옆에서 보기에서 뒤로 뻗은 길이를 늘리면, 화면의 절반이 바닥의 몇 퍼센트인지가 점점 줄어든다.
- 원근 보정을 켠 채로 잘게 나눠 보자. 그림이 변하지 않는다. 맞는 방법은 삼각형을 어떻게 나누든 같은 답을 낸다.

::::

## 정리

- 화면에서 구한 무게중심 좌표로 값을 그대로 섞으면(아핀 보간) 원근이 틀린다. 화면에서 고른 간격이 표면에서는 고르지 않기 때문이다.
- 값을 거리로 나눈 것과 거리의 역수는 화면에서 고르게 변한다. 이 둘을 섞은 뒤 나누면 맞는 값이 나온다.
- 삼각형 안에서 거리의 차이가 클수록 아핀 보간의 오차가 크다. 모든 꼭짓점의 거리가 같으면 오차가 없다.
- 지금의 GPU는 기본으로 원근 보정 보간을 한다.

WGSL에서는 값마다 보간 방법을 고를 수 있다.

| 적는 법 | 뜻 |
| --- | --- |
| `@interpolate(perspective)` | 원근 보정 보간. 아무것도 적지 않으면 이것이다 |
| `@interpolate(linear)` | 화면에서 그대로 섞는다. 원근 보정을 하지 않는다 |
| `@interpolate(flat)` | 섞지 않는다. 꼭짓점 하나의 값을 삼각형 전체가 쓴다 |

## 주의할 점과 한계

- **깊이는 보정이 필요 없다.** 깊이 버퍼에 들어가는 값은 이미 $w$로 나눈 값이라 화면에서 고르게 변한다. 그래서 [깊이 버퍼 장](#/works/depth-buffer)에서 깊이를 무게중심 좌표로 그대로 섞었다. 카메라에서 잰 거리 자체는 그렇지 않다. 고르게 변하는 것은 그 역수다.
- **일부러 보정을 끄는 경우가 있다.** 화면을 기준으로 한 값은 화면에서 고르게 변해야 맞다. 삼각형의 변까지의 화면상 거리로 철사 테두리를 그리는 기법이 그런 예다.
- **정수 값은 섞을 수 없다.** WGSL에서 정수 값은 `flat`으로만 넘길 수 있다.
- **플레이스테이션의 울렁임은 아핀 보간만의 탓이 아니다.** 꼭짓점 좌표에 픽셀보다 작은 단위가 없어서 꼭짓점이 픽셀 단위로 튀었던 것도 한몫했다.
- **이 예제의 화면은 굵은 격자다.** 먼 쪽의 칸이 픽셀보다 작아지면 무늬가 지저분해진다. 그것은 보간의 문제가 아니라 텍스처를 듬성듬성 읽어서 생기는 문제고, 밉맵 장에서 다룬다.

## 이 예제의 구현

```
{{code}}
```

## 더 나아가기

보간된 값을 받아 드디어 프래그먼트 셰이더가 돈다. 다음 부에서 다룰 텍스처 입히기는 여기서 구한 텍스처 좌표에서 시작한다. 표본의 자리를 고르는 설정도 있다. MSAA에서 픽셀의 한가운데가 삼각형 밖에 있을 때 값을 어디서 구할지 정하는 것으로, WGSL의 `centroid`와 `sample`이 그것이다.

::: silent
- [Kok-Lim Low — Perspective-Correct Interpolation (2002)](https://www.comp.nus.edu.sg/~lowkl/publications/lowk_persp_interp_techrep.pdf): 식을 처음부터 끝까지 유도한 짧은 글
- [Scratchapixel — Perspective Correct Interpolation and Vertex Attributes](https://www.scratchapixel.com/lessons/3d-basic-rendering/rasterization-practical-implementation/perspective-correct-interpolation-vertex-attributes.html): 숫자 예와 코드
- [Fabian Giesen — A trip through the Graphics Pipeline 2011, part 8](https://fgiesen.wordpress.com/2011/07/10/a-trip-through-the-graphics-pipeline-2011-part-8/): 실제 GPU가 값을 섞는 법, 표본 자리 고르기
- [Michael Abrash — Graphics Programming Black Book, 70장](https://github.com/jagregory/abrash-black-book/blob/master/src/chapter-70.md): Quake가 16픽셀마다 보정한 이야기
- [Rodrigo Copetti — PlayStation Architecture](https://www.copetti.org/writings/consoles/playstation/): 첫 플레이스테이션의 그래픽 구조와 한계
- [WGSL 명세 — Interpolation](https://www.w3.org/TR/WGSL/#interpolation): 보간 방법과 표본 자리의 정의
- [NVIDIA — Solid Wireframe (2007)](https://developer.download.nvidia.com/whitepapers/2007/SDK10/SolidWireframe.pdf): 원근 보정을 끄고 쓰는 예
- Jim Blinn, "Hyperbolic Interpolation", IEEE Computer Graphics and Applications 12(4), 1992: 이 계산에 쌍곡 보간이라는 이름을 붙인 글
:::

## 근거와 참고 자료

2026년 12월 28일에 본문의 서술을 아래 출처와 대조했다. Blinn의 1992년 글과 Heckbert와 Moreton의 1991년 글은 원문을 읽지 못해 근거로 쓰지 않았다. 옆에서 본 그림의 숫자는 이 예제의 식으로 직접 계산한 것이다.

::: silent
- [Kok-Lim Low (2002)](https://www.comp.nus.edu.sg/~lowkl/publications/lowk_persp_interp_techrep.pdf): 거리의 역수가 화면에서 일차식으로 변한다는 것, 값을 거리로 나눠 섞은 뒤 되돌리는 식
- [Scratchapixel — Perspective Correct Interpolation](https://www.scratchapixel.com/lessons/3d-basic-rendering/rasterization-practical-implementation/perspective-correct-interpolation-vertex-attributes.html): 같은 결과, 화면의 가운데가 표면의 가운데가 아니라는 예
- [Vulkan 명세 — Rasterization](https://docs.vulkan.org/spec/latest/chapters/primsrast.html): 무게중심 좌표와 w로 쓴 원근 보정 보간의 식, 깊이는 그대로 섞는다는 것
- [WGSL 명세](https://www.w3.org/TR/WGSL/): `perspective`, `linear`, `flat`의 뜻, 기본값이 `perspective`라는 것, 정수 값은 `flat`이어야 한다는 것
- [Fabian Giesen — A trip through the Graphics Pipeline 2011, part 7](https://fgiesen.wordpress.com/2011/07/08/a-trip-through-the-graphics-pipeline-2011-part-7/): 깊이는 이미 w로 나눈 값이라 그대로 섞는다는 것
- [Texture mapping — Wikipedia](https://en.wikipedia.org/wiki/Texture_mapping): 첫 플레이스테이션이 아핀 보간만 지원했다는 것, 잘게 나누면 왜곡이 준다는 것
- [Rodrigo Copetti — PlayStation Architecture](https://www.copetti.org/writings/consoles/playstation/): 아핀 텍스처 매핑, 픽셀보다 작은 단위가 없었다는 것
- [Michael Abrash — Black Book, 70장](https://github.com/jagregory/abrash-black-book/blob/master/src/chapter-70.md): Quake가 16픽셀마다 정확한 값을 구하고 사이를 그대로 섞었다는 것
- [NVIDIA — Solid Wireframe](https://developer.download.nvidia.com/whitepapers/2007/SDK10/SolidWireframe.pdf): 변까지의 거리를 원근 보정 없이 섞는다는 것
:::
