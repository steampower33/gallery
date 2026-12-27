<!-- 무게중심 좌표 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 math.ts 전체가 들어간다. -->

::: lead
3차원 모델은 삼각형으로 이루어져 있고, 색이나 텍스처 좌표 같은 값은 **꼭짓점에만** 적혀 있다. 삼각형 안쪽의 수많은 픽셀은 저마다 값을 어디서 얻을까. 세 꼭짓점의 값을 **섞어서** 얻는다. 얼마씩 섞을지를 정하는 것이 무게중심 좌표다. 이 장은 그 세 숫자가 무엇이고 어떻게 구하는지를 다룬다.
:::

:::: step lerp 두 점

## 1. 먼저 두 점부터

두 점 A와 B 사이에 점 P가 있다. P를 끌어서 움직여 보자.

P의 위치는 "A에서 B 쪽으로 몇 퍼센트 갔는가"로 적을 수 있다. 그 비율을 $t$라고 하면

$$P = (1 - t)\,A + t\,B$$

A의 몫이 $1 - t$고 B의 몫이 $t$다. 두 몫을 더하면 늘 1이다. P가 A에 가까울수록 A의 몫이 크다.

그림에서 몫을 읽는 법이 조금 엇갈려 있다. **A의 몫은 P에서 B까지의 조각(빨강)** 의 길이 비고, B의 몫은 A에서 P까지의 조각(초록)의 길이 비다. 자기 쪽이 아니라 **맞은편** 조각이 자기 몫이다. P가 A에 붙으면 맞은편 조각이 선분 전체가 되어 A의 몫이 1이 된다.

P를 선분 밖으로 끌어내면 한쪽 몫이 음수가 된다. 식은 여전히 맞는다.

같은 값을 섞는 데도 쓴다. A가 빨강이고 B가 파랑이면 P의 색은 같은 비율로 섞은 색이다. 이것이 선형 보간이다.

::::

:::: step three 세 점

## 2. 세 점으로 넓히기

점을 하나 더해서 삼각형을 만들었다. 이제 P는 **세 꼭짓점을 섞은 것**이다.

$$P = u\,A + v\,B + w\,C, \qquad u + v + w = 1$$

$u$, $v$, $w$가 **무게중심 좌표**다. 화면 위쪽에 지금 값이 적혀 있다. P를 끌어서 움직여 보자. 어느 꼭짓점에 가까이 가면 그 꼭짓점의 몫이 커진다.

이름의 유래는 이렇다. 세 꼭짓점에 무게가 $u$, $v$, $w$인 추를 올려놓으면 전체의 무게중심이 P에 온다.

세 숫자지만 자유로운 것은 둘이다. 합이 1이어야 하므로 둘을 정하면 나머지는 정해진다. 평면 위의 점을 적는 데 숫자 둘이면 되는 것과 맞아떨어진다.

::::

:::: step area 넓이

## 3. 넓이의 비

세 몫은 그림에서 **넓이**로 읽을 수 있다. P에서 세 꼭짓점으로 선을 그으면 삼각형이 작은 삼각형 셋으로 나뉜다. 각 조각을 색칠했다.

$$u = \frac{\text{삼각형 } PBC \text{의 넓이}}{\text{삼각형 } ABC \text{의 넓이}}$$

**A의 몫은 A의 맞은편에 있는 조각의 넓이 비다.** 두 점일 때와 같은 엇갈림이다. 빨간 조각이 A의 몫, 초록 조각이 B의 몫, 파란 조각이 C의 몫이다.

P를 A 쪽으로 끌어 보자. 빨간 조각이 커지고 나머지 둘이 줄어든다. P가 A에 닿으면 빨간 조각이 삼각형 전체가 된다.

세 조각을 합치면 원래 삼각형이므로 세 몫의 합은 1이다.

넓이는 [벡터 장](#/works/vectors)의 2차원 외적으로 구한다. 선분 하나와 점 하나로 만드는 이 값을 **변 함수**라고 부른다.

$$E_{AB}(P) = (B_x - A_x)(P_y - A_y) - (B_y - A_y)(P_x - A_x)$$

변 함수 셋을 삼각형 전체의 값으로 나누면 무게중심 좌표 셋이 나온다. 꼭짓점을 끌어서 삼각형의 모양을 바꿔도 같은 식이 통한다.

::::

:::: step special 특별한 자리

## 4. 꼭짓점, 변, 한가운데

P를 한가운데에 놓았다. 세 조각의 넓이가 같고 세 몫이 모두 3분의 1이다. 이 점이 삼각형의 무게중심이다.

특별한 자리에서는 몫도 특별한 값이 된다.

| P의 자리 | 무게중심 좌표 |
| --- | --- |
| 꼭짓점 A | $(1, 0, 0)$ |
| 변 BC 위 | $u = 0$ (A의 몫이 없다) |
| 한가운데 | $(\tfrac13, \tfrac13, \tfrac13)$ |

P를 변 위로 끌어 보자. 맞은편 조각이 납작해져서 넓이가 0이 된다. 변 위에서는 그 변의 두 끝점만 섞인다. 1단계의 두 점 보간으로 돌아간 것이다.

::::

:::: step outside 안과 밖

## 5. 음수가 있으면 밖이다

P를 삼각형 밖으로 내보냈다. 몫 하나가 **음수**가 되었다. 보라색으로 칠한 조각이 그 몫이다.

P가 변 BC를 넘어가면 조각 PBC가 뒤집힌다. 꼭짓점이 도는 방향이 반대가 되고, 부호가 있는 넓이가 음수가 된다. 합은 여전히 1이다. 다른 두 몫이 그만큼 커진다.

P를 여기저기 끌어 보자. 어느 변을 넘었는지에 따라 음수가 되는 몫이 달라진다. 꼭짓점 너머의 구석으로 가면 둘이 음수가 된다.

여기서 **안팎 검사**가 나온다.

$$\text{안에 있다} \iff u \ge 0,\ v \ge 0,\ w \ge 0$$

나눗셈도 필요 없다. 변 함수 셋의 부호가 삼각형 전체의 부호와 같은지만 보면 된다. [광선과 도형의 교차 장](#/works/ray-intersection)에서 광선이 삼각형에 맞았는지 가릴 때 쓴 것이 이 검사다. 그 장의 Möller–Trumbore 방법이 돌려주는 두 숫자가 바로 무게중심 좌표다.

::::

:::: step color 값 섞기

## 6. 꼭짓점의 값을 섞는다

세 꼭짓점에 빨강, 초록, 파랑을 주었다. 삼각형 안의 모든 점이 자기 무게중심 좌표대로 세 색을 섞은 색이 되었다.

$$\text{P의 색} = u \cdot \text{빨강} + v \cdot \text{초록} + w \cdot \text{파랑}$$

P를 끌면 흰 테두리 안의 색이 그 자리의 색으로 바뀐다. 한가운데에서는 세 색이 고르게 섞여 회색에 가깝다.

**GPU가 삼각형을 그릴 때 하는 일이 이것이다.** 정점 셰이더가 꼭짓점마다 값을 내놓으면, GPU가 삼각형 안의 픽셀마다 무게중심 좌표를 구해서 값을 섞고, 그 결과를 프래그먼트 셰이더에 넘긴다. 색만이 아니다. 텍스처 좌표, 법선, 세계 좌표, 깊이가 모두 이렇게 꼭짓점에서 안쪽으로 퍼진다.

이 그림도 그렇게 그렸다. 꼭짓점마다 색을 다르게 준 삼각형 하나를 그렸을 뿐이다. 안쪽의 색은 GPU가 채웠다.

::::

:::: step pixels 픽셀 칠하기

## 7. 삼각형을 픽셀로 칠하기

안팎 검사와 값 섞기를 합치면 삼각형을 화면에 칠할 수 있다. 화면을 굵은 픽셀로 나눴다. 흰 점이 픽셀의 한가운데다.

방법은 이렇다. 픽셀마다 **한가운데의 점**에서 무게중심 좌표를 구한다. 셋 다 0 이상이면 칠하고, 같은 숫자로 색을 섞는다.

::: try
픽셀 크기: [[굵게|grid=5]] [[보통|grid=3]] [[잘게|grid=1]]
:::

꼭짓점을 끌어서 삼각형을 움직여 보자. 삼각형의 변이 픽셀을 지나가더라도 한가운데의 점이 밖에 있으면 그 픽셀은 칠해지지 않는다. 그래서 가장자리가 계단 모양이 된다. 픽셀을 잘게 하면 계단이 고와진다.

이 방법은 픽셀마다 따로 계산할 수 있어서 GPU에 잘 맞는다. Juan Pineda가 1988년에 내놓았고, 지금의 GPU가 삼각형을 칠하는 방법의 바탕이다.

::::

:::: step free 직접 만져 보기

## 8. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 보기를 바꾸고, 꼭짓점과 P를 끌어 보자.

::: try
[[두 점|view=0]] [[넓이|view=1]] [[안과 밖|view=2]] [[색 섞기|view=3]] [[픽셀|view=4]]
:::

- 넓이 보기에서 꼭짓점 하나를 끌어 삼각형을 뒤집어 보자. 모든 넓이의 부호가 함께 뒤집히므로 몫은 그대로다.
- 꼭짓점 셋을 거의 한 줄로 놓으면 삼각형의 넓이가 0에 가까워지고 몫이 크게 요동친다.

::::

## 정리

- 삼각형 안의 점은 세 꼭짓점을 섞은 것이고, 섞는 비율 셋이 무게중심 좌표다. 합은 1이다.
- 각 비율은 맞은편 작은 삼각형의 넓이 비고, 2차원 외적(변 함수)으로 구한다.
- 셋 다 0 이상이면 삼각형 안이다.
- 꼭짓점에 적힌 값은 이 비율로 섞여 삼각형 안쪽으로 퍼진다.

| 쓰는 곳 | 무게중심 좌표가 하는 일 |
| --- | --- |
| 삼각형 칠하기 | 픽셀이 삼각형 안에 있는지 가린다 |
| 값 보간 | 꼭짓점의 색, 텍스처 좌표, 법선을 픽셀마다 섞는다 |
| 광선과 삼각형의 교차 | 맞은 자리가 삼각형 안인지 가리고, 그 자리의 값을 구한다 |

## 주의할 점과 한계

- **화면에서 구한 비율로 섞으면 원근이 틀린다.** 원근 투영을 거친 삼각형은 화면에서의 한가운데가 실제 표면의 한가운데가 아니다. 화면의 무게중심 좌표로 텍스처 좌표를 그대로 섞으면 무늬가 휜다. GPU는 깊이를 써서 이것을 바로잡는다. 원근 보정 보간이라고 하고, 뒤의 장에서 다룬다.
- **변 위에 정확히 걸친 픽셀은 따로 규칙이 필요하다.** 이웃한 두 삼각형이 변을 함께 쓸 때, 그 변 위의 픽셀을 둘 다 칠하면 두 번 그려지고 둘 다 안 칠하면 구멍이 난다. Direct3D는 어느 쪽이 칠할지를 왼쪽 위 규칙으로 정해 두었다. WebGPU 명세는 변 위의 픽셀을 포함할지 정해 두지 않았다.
- **넓이가 0인 삼각형에서는 구할 수 없다.** 꼭짓점 셋이 한 줄에 놓이면 나누는 값이 0이다.
- **"안"에는 변도 들어간다.** 셋 다 0 이상이라는 조건은 변 위의 점을 포함한다. 변을 빼려면 0보다 커야 한다고 해야 한다.

## 이 예제의 구현

```
{{code}}
```

## 더 나아가기

이 장은 래스터화 파이프라인 부로 가는 다리다. 삼각형 칠하기, 깊이 버퍼, 원근 보정 보간이 모두 여기서 출발한다. 무게중심 좌표는 Möbius가 1827년에 내놓았다. [행렬 변환 장](#/works/transforms)의 동차 좌표가 나온 것과 같은 책이다. 더 넓히는 방향도 있다. 사면체에서는 숫자가 넷이 되어 3차원 공간의 점을 적는다. 꼭짓점이 넷 이상인 다각형으로 넓힌 것이 일반화된 무게중심 좌표고, 모양을 변형하는 데 쓴다.

::: silent
- [Scratchapixel — Rasterization: The Rasterization Stage](https://www.scratchapixel.com/lessons/3d-basic-rendering/rasterization-practical-implementation/rasterization-stage.html): 변 함수에서 무게중심 좌표까지, 코드와 함께
- [Scratchapixel — Perspective Correct Interpolation and Vertex Attributes](https://www.scratchapixel.com/lessons/3d-basic-rendering/rasterization-practical-implementation/perspective-correct-interpolation-vertex-attributes.html): 원근을 바로잡는 법
- [Fabian Giesen — The barycentric conspiracy (2013)](https://fgiesen.wordpress.com/2013/02/06/the-barycentric-conspirac/): 변 함수가 곧 무게중심 좌표인 이유
- [Fabian Giesen — Triangle rasterization in practice (2013)](https://fgiesen.wordpress.com/2013/02/08/triangle-rasterization-in-practice/): 채우기 규칙과 정수 계산
- [Microsoft — Rasterization Rules](https://learn.microsoft.com/en-us/windows/win32/direct3d11/d3d10-graphics-programming-guide-rasterizer-stage-rules): 왼쪽 위 규칙의 정의
- [WebGPU 명세 23.2.5절](https://www.w3.org/TR/webgpu/): 명세에 적힌 무게중심 좌표
- [Möller–Trumbore intersection algorithm — Wikipedia](https://en.wikipedia.org/wiki/M%C3%B6ller%E2%80%93Trumbore_intersection_algorithm): 광선 교차에서 나오는 무게중심 좌표
- [Barycentric coordinate system — Wikipedia](https://en.wikipedia.org/wiki/Barycentric_coordinate_system): 역사와 일반화
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. Pineda의 1988년 논문은 열리지 않아 Scratchapixel이 소개한 것으로만 확인했다.

::: silent
- [Barycentric coordinate system — Wikipedia](https://en.wikipedia.org/wiki/Barycentric_coordinate_system): 정의, 넓이의 비, 안팎의 조건과 변을 포함하는지의 구분, 꼭짓점과 변과 무게중심에서의 값, Möbius 1827, 사면체와 일반화
- [WebGPU 명세 23.2.5절](https://www.w3.org/TR/webgpu/): 합이 1이고 넓이의 비라는 정의, 변 위의 픽셀을 포함할지는 정해 두지 않았다는 것, 원근 보정 보간
- [Scratchapixel — The Rasterization Stage](https://www.scratchapixel.com/lessons/3d-basic-rendering/rasterization-practical-implementation/rasterization-stage.html): 변 함수의 식, Pineda 1988, 변 함수를 전체로 나누면 무게중심 좌표라는 것, 값을 섞는 식
- [Fabian Giesen — The barycentric conspiracy](https://fgiesen.wordpress.com/2013/02/06/the-barycentric-conspirac/): 변 함수 셋이 곧 무게중심 좌표라는 것
- [Scratchapixel — Perspective Correct Interpolation](https://www.scratchapixel.com/lessons/3d-basic-rendering/rasterization-practical-implementation/perspective-correct-interpolation-vertex-attributes.html): 화면의 무게중심 좌표로 섞으면 원근이 틀린다는 것
- [Microsoft — Rasterization Rules](https://learn.microsoft.com/en-us/windows/win32/direct3d11/d3d10-graphics-programming-guide-rasterizer-stage-rules): 왼쪽 위 규칙
- [Möller–Trumbore intersection algorithm — Wikipedia](https://en.wikipedia.org/wiki/M%C3%B6ller%E2%80%93Trumbore_intersection_algorithm): 교차 계산이 무게중심 좌표를 돌려준다는 것
:::
