<!-- 클리핑과 백페이스 컬링 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 math.ts 전체가 들어간다. -->

::: lead
정점 셰이더가 내놓은 삼각형이 모두 화면에 그려지는 것은 아니다. 화면 밖으로 삐져나간 삼각형은 **잘라야** 하고, 등을 돌리고 있어서 어차피 안 보일 삼각형은 **버리면** 일이 준다. 앞의 것이 클리핑이고 뒤의 것이 컬링이다. 둘 다 래스터화 바로 앞에서 일어난다.
:::

:::: step outside 화면 밖

## 1. 화면 밖으로 나간 삼각형

네모가 화면이고, 삼각형이 오른쪽과 위로 삐져나가 있다. 꼭짓점을 끌어서 움직일 수 있다.

삼각형이 통째로 화면 안에 있으면 그대로 그리면 되고, 통째로 밖에 있으면 버리면 된다. 문제는 **걸쳐 있는** 삼각형이다. 보이는 부분만 남겨야 한다.

여기서 구분 하나를 해 두자.

- **컬링**: 삼각형을 **통째로** 버린다. 자르지 않는다.
- **클리핑**: 삼각형을 **잘라서** 일부만 남긴다.

::::

:::: step one 면 하나

## 2. 면 하나로 자르기

먼저 오른쪽 경계 하나로만 잘랐다. 노란 선이 그 경계다. 파란 부분이 남은 것이고, 붉은 부분이 잘려 나간 것이다.

방법은 다각형의 변을 하나씩 따라가는 것이다.

- 꼭짓점이 경계 안쪽에 있으면 남긴다.
- 변이 경계를 **건너면**, 건너는 자리에 새 꼭짓점을 만든다.

노란 점이 새로 생긴 꼭짓점이다. 삼각형의 꼭짓점 하나가 밖으로 나가 있으면, 그 하나가 사라지고 둘이 생겨서 사각형이 된다.

새 꼭짓점에는 자리만 필요한 것이 아니다. 색, 텍스처 좌표 같은 **딸린 값**도 있어야 한다. 변의 두 끝 사이 어디쯤에서 건넜는지의 비율로 두 끝의 값을 섞어서 만든다.

GPU는 삼각형만 칠할 수 있으므로, 잘린 다각형을 다시 삼각형으로 나눈다. 흰 선이 그렇게 나눈 자리다. 볼록한 다각형이라 한 꼭짓점에서 부채꼴로 선을 그으면 된다.

::::

:::: step all 차례로 자르기

## 3. 면마다 차례로

같은 일을 나머지 경계에도 되풀이한다. 앞에서 자른 결과를 다음 경계로 또 자른다.

::: try
[[안 자름|planes=0]] [[오른쪽|planes=1]] [[위까지|planes=2]] [[왼쪽까지|planes=3]] [[아래까지|planes=4]]
:::

하나씩 눌러 보자. 경계 하나를 지날 때마다 꼭짓점이 늘 수 있다. 꼭짓점을 끌어서 삼각형을 크게 만들면 칠각형까지도 나온다.

이 방법은 Sutherland와 Hodgman이 1974년에 내놓았다. 경계 하나로 자르는 단순한 일을 줄줄이 잇기만 하면 되고, 평면으로 바꾸면 3차원에서도 똑같이 통한다.

실제로는 화면이 아니라 **클립 공간**에서 자른다. [좌표계 변환 장](#/works/coordinate-spaces)에서 본 그 공간이다. 경계는 여섯이다. 좌우와 위아래, 그리고 가까운 면과 먼 면. 세 좌표를 그 점의 $w$와 견줘서 안팎을 가린다.

::: silent
$$-w \le x \le w, \qquad -w \le y \le w, \qquad 0 \le z \le w$$
:::

::::

:::: step behind 카메라 뒤

## 4. 왜 나누기 전에 자르는가

화면 좌표로 바꾼 다음에 자르면 더 쉬울 것 같다. 그런데 그러면 안 된다. 까닭을 보려고 장면을 옆에서 봤다.

카메라가 오른쪽을 보고 있고, 세로선이 화면이다. 선분 AB의 한쪽 끝 B가 **카메라 뒤**에 있다. B를 끌어서 움직일 수 있다.

원근 투영은 좌표를 $w$로 나눈다. $w$는 카메라에서 잰 거리다. 카메라 뒤의 점은 $w$가 **음수**다. 음수로 나누면 부호가 뒤집힌다. 위에 있던 B가 화면에서는 아래에 맺힌다. B에서 카메라를 지나 반대쪽으로 뻗은 선이 화면과 만나는 자리다.

그 결과가 빨간 선이다. A와 뒤집힌 B를 이으면, 실제로 보여야 할 곳과 **반대쪽**에 선이 그려진다. 실제 선분은 A에서 위쪽으로 화면 밖까지 뻗어야 한다.

B를 카메라 바로 옆으로 가져가 보자. $w$가 0에 가까워지면 화면의 자리가 끝없이 멀어진다. $w$가 정확히 0이면 나눌 수조차 없다.

::::

:::: step near 가까운 면

## 5. 가까운 면에서 먼저 자른다

그래서 **나누기 전에** 자른다. 가까운 면 뒤쪽, 곧 카메라에 너무 가깝거나 카메라 뒤에 있는 부분을 잘라 낸다.

노란 점이 선분이 가까운 면을 건너는 자리다. 여기서 잘랐다. 남은 부분은 $w$가 모두 양수라서 마음 놓고 나눌 수 있다. 초록 선이 화면에 그려지는 부분이다. A에서 위로 뻗어 화면 끝까지 간다.

::: try
가까운 면에서 자르기: [[끔|clip=0]] [[켬|clip=1]]
:::

여섯 경계 가운데 **꼭 잘라야 하는 것은 이것뿐**이다. 좌우와 위아래는 사정이 다르다. 화면 밖으로 조금 나간 삼각형은 자르지 않고 그대로 래스터화하면서, 화면 밖의 픽셀을 안 칠하기만 하면 된다. 실제 GPU는 화면보다 훨씬 넓은 여유 구역을 두고, 그 안에 들어오는 삼각형은 자르지 않는다. 가드 밴드라고 한다. 삼각형을 자르는 일은 번거롭고 느려서 될 수 있으면 피한다.

::::

:::: step winding 도는 방향

## 6. 삼각형에는 앞뒤가 있다

이제 컬링이다. 삼각형 하나가 돌고 있다. 꼭짓점에 0, 1, 2 번호가 붙어 있고, 노란 화살표가 그 순서를 따라간다.

삼각형이 이쪽을 볼 때는 화살표가 **반시계 방향**으로 돈다. 돌아서 등을 보이면 같은 화살표가 **시계 방향**으로 돈다. 꼭짓점의 순서는 바꾸지 않았다. 뒤에서 봤을 뿐이다.

GPU는 이것으로 앞뒤를 가린다. 화면에 놓인 세 꼭짓점이 어느 방향으로 도는지만 본다.

계산은 [무게중심 좌표 장](#/works/barycentric)의 변 함수와 같은 것이다. 화면에서의 **부호 있는 넓이**를 구한다. 양수면 반시계, 음수면 시계다. 화면 위쪽에 값이 나온다. 삼각형이 옆으로 설 때 0을 지나며 부호가 바뀐다.

::: try
[[돌리기|spin=1]] [[앞 (30도)|spin=0,angle=30]] [[옆 (90도)|spin=0,angle=90]] [[뒤 (150도)|spin=0,angle=150]]
:::

법선 벡터도, 카메라의 방향도 쓰지 않는다. 어느 쪽을 앞으로 볼지는 약속이다. WebGPU는 따로 정하지 않으면 반시계 방향을 앞면으로 친다.

::::

:::: step cull 뒷면 버리기

## 7. 뒷면은 그리지 않는다

상자다. 삼각형 열두 개로 되어 있고, 모든 삼각형을 **바깥에서 봤을 때 반시계 방향**이 되게 적어 두었다.

이렇게 약속해 두면, 화면에서 시계 방향으로 도는 삼각형은 상자의 반대편에서 등을 돌리고 있는 면이다. 닫힌 물체라면 그런 면은 앞쪽 면에 가려서 어차피 안 보인다. 그러니 **그리지 않는다**. 이것이 백페이스 컬링이다.

화면에 숫자가 나온다. 열두 개 가운데 절반쯤만 그렸다. 흐린 선이 버린 삼각형이다.

::: try
[[버리지 않음|cull=0]] [[뒷면을 버림|cull=1]] [[앞면을 버림|cull=2]]
:::

버리지 않아도 그림은 같다. 깊이 테스트가 가려 주기 때문이다. 하지만 버리면 래스터화와 색 계산을 하지 않아도 된다. 깊이 테스트보다 훨씬 앞에서, 꼭짓점 셋만 보고 끝난다.

앞면을 버리면 상자의 안쪽 벽이 보인다. 어둡게 칠한 면이 뒷면이다. 쓸모없어 보이지만 그림자 맵이나 스텐실 기법에서 일부러 쓴다.

::::

:::: step open 열린 물체

## 8. 열린 물체에서는 구멍이 난다

상자의 뚜껑을 뗐다. 뒷면 컬링은 켜 둔 채다.

안쪽 벽이 보여야 하는데 **뻥 뚫려 있다**. 안쪽 벽은 바깥쪽 벽과 같은 삼각형이고, 안에서 보면 뒷면이다. 그래서 버려졌다.

::: try
[[뒷면을 버림|cull=1]] [[버리지 않음|cull=0]]
:::

컬링을 끄면 안쪽이 보인다. 뒷면 컬링은 **닫힌 물체**라는 가정 위에 서 있다. 나뭇잎이나 풀처럼 두께 없이 양쪽에서 보이는 것을 그릴 때는 꺼야 한다.

모델을 불러왔는데 군데군데 구멍이 나 보이면 대개 이 문제다. 꼭짓점의 순서가 뒤집혔거나, 거울 변환으로 좌우가 바뀌면서 도는 방향이 뒤집힌 것이다.

::::

:::: step free 직접 만져 보기

## 9. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

::: try
[[자르기|view=0,planes=4]] [[카메라 뒤|view=1,clip=1]] [[도는 방향|view=2,cull=0,spin=1]] [[상자|view=3,cull=1,open=0,spin=1]]
:::

- 자르기 보기에서 삼각형을 화면 밖으로 완전히 끌어내 보자. 꼭짓점이 하나도 남지 않는다.
- 도는 방향 보기에서 뒷면 컬링을 켜면, 삼각형이 반 바퀴 동안 사라진다.

::::

## 정리

- 클리핑은 보이는 영역의 경계로 삼각형을 자른다. 경계 하나씩 차례로 자르고, 새 꼭짓점의 값은 변의 두 끝을 섞어 만든다.
- 클리핑은 $w$로 나누기 전에 클립 공간에서 한다. 카메라 뒤의 점은 나누면 뒤집히기 때문이다.
- 꼭 잘라야 하는 것은 가까운 면이다. 좌우와 위아래는 대개 자르지 않고 넘어간다.
- 삼각형의 앞뒤는 화면에서 꼭짓점이 도는 방향으로 가린다. 뒷면 컬링은 닫힌 물체의 안 보이는 절반을 일찍 버린다.

| WebGPU의 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `frontFace` | `ccw` | 어느 방향으로 도는 삼각형이 앞면인가 |
| `cullMode` | `none` | 어느 쪽을 버리는가. `back`, `front`, `none` |
| `unclippedDepth` | 꺼짐 | 켜면 깊이 방향으로 자르지 않는다. 별도 기능이 있어야 쓸 수 있다 |

## 주의할 점과 한계

- **WebGPU는 기본으로 컬링을 하지 않는다.** `cullMode`의 기본값이 `none`이다. 뒷면을 버리려면 직접 켜야 한다.
- **앞뒤는 화면에서의 넓이로만 정해진다.** 3차원의 법선과는 상관이 없다. 프레임버퍼 좌표는 아래로 갈수록 값이 커지지만, 명세의 넓이 식이 그것을 감안하고 있어서 "반시계"는 화면에서 본 그대로의 반시계다.
- **넓이가 0인 삼각형은 픽셀을 하나도 덮지 않는다.** 명세로는 뒷면으로 치지만, 컬링을 켜든 끄든 그려지는 것이 없다.
- **새 꼭짓점의 값을 섞는 방법은 보간 설정을 따른다.** 기본인 원근 보정 보간에서는 클립 공간에서 그대로 섞으면 맞다. [앞 장](#/works/perspective-correct)에서 본 다른 설정은 다르게 처리된다.
- **부채꼴로 나누는 것은 흔한 방법일 뿐이다.** 명세는 잘린 다각형을 어떻게 그릴지 정하지 않는다.
- **이 예제의 첫 그림은 화면에서 자른다.** 과정을 보이려고 평면에서 그렸다. 실제로는 클립 공간에서 여섯 평면으로 자른다.
- **여기서 다룬 것은 삼각형 단위의 일이다.** 물체를 통째로 버리는 시야 절두체 컬링과 가려진 물체를 버리는 오클루전 컬링은 응용 프로그램이 그리기 전에 따로 하는 일이다.

## 이 예제의 구현

```
{{code}}
```

## 더 나아가기

삼각형 하나를 버리는 것보다 물체를 통째로 버리는 쪽이 훨씬 이득이 크다. 물체를 감싸는 상자나 구가 시야의 여섯 평면 밖에 있으면 그 물체를 아예 그리라고 하지 않는다. 여섯 평면은 변환 행렬에서 바로 뽑아낼 수 있다. 감싸는 상자를 계층으로 묶으면 [BVH 장](#/works/bvh)의 구조가 여기서도 쓰인다.

::: silent
- [Fabian Giesen — A trip through the Graphics Pipeline 2011, part 5](https://fgiesen.wordpress.com/2011/07/05/a-trip-through-the-graphics-pipeline-2011-part-5/): 실제 GPU가 무엇을 자르고 무엇을 안 자르는지
- [Sim Dietrich — Guard Band Clipping in Direct3D](https://developer.download.nvidia.com/assets/gamedev/docs/Guard_Band_Clipping.pdf): 가드 밴드를 그림과 함께
- [Scratchapixel — The Projection Matrix: GPU rendering pipeline and clipping](https://www.scratchapixel.com/lessons/3d-basic-rendering/perspective-and-orthographic-projection-matrix/projection-matrix-GPU-rendering-pipeline-clipping.html): 클립 공간에서 자르는 까닭
- [일리노이 대학교 CS418 — Clipping](https://cs418.cs.illinois.edu/website/text/clipping.html): 동차 좌표에서 자르는 계산
- [Sutherland–Hodgman algorithm — Wikipedia](https://en.wikipedia.org/wiki/Sutherland%E2%80%93Hodgman_algorithm): 다각형 자르기의 절차와 한계
- [Gribb, Hartmann — Fast Extraction of Viewing Frustum Planes (2001)](https://www.gamedevs.org/uploads/fast-extraction-viewing-frustum-planes-from-world-view-projection-matrix.pdf): 행렬에서 시야의 여섯 평면을 뽑아내기
- [LearnOpenGL — Face culling](https://learnopengl.com/Advanced-OpenGL/Face-culling), [Frustum Culling](https://learnopengl.com/Guest-Articles/2021/Scene/Frustum-Culling): 직접 해 보기
:::

## 근거와 참고 자료

2026년 12월 28일에 본문의 서술을 아래 출처와 대조했다. Sutherland와 Hodgman의 1974년 논문은 원문을 읽지 못하고 Wikipedia의 서술로 확인했다. 잘린 다각형을 부채꼴로 나눈다는 것은 흔한 구현을 적은 것이고 명세의 요구는 아니다.

::: silent
- [WebGPU 명세](https://www.w3.org/TR/webgpu/): 클립 공간의 범위, 잘라서 생긴 꼭짓점의 값을 섞는 법, 잘린 다각형을 그리는 법은 구현에 맡긴다는 것, `frontFace`와 `cullMode`의 기본값, 넓이의 부호로 앞뒤를 가린다는 것, `unclippedDepth`
- [Sutherland–Hodgman algorithm — Wikipedia](https://en.wikipedia.org/wiki/Sutherland%E2%80%93Hodgman_algorithm): 1974년, 경계 하나씩 차례로 자르고 앞의 결과를 다음에 넘긴다는 것, 3차원 평면으로 넓힐 수 있다는 것
- [Scratchapixel — GPU rendering pipeline and clipping](https://www.scratchapixel.com/lessons/3d-basic-rendering/perspective-and-orthographic-projection-matrix/projection-matrix-GPU-rendering-pipeline-clipping.html), [CS418 — Clipping](https://cs418.cs.illinois.edu/website/text/clipping.html): 나누기 전에 자르는 까닭 (w가 0이거나 음수인 점)
- [Direct3D 11.3 Functional Spec](https://microsoft.github.io/DirectX-Specs/d3d/archive/D3D11_3_FunctionalSpec.htm): w가 양수인 꼭짓점만 남게 잘라야 한다는 것, 가드 밴드를 쓰면 좌우와 위아래의 범위를 넓게 잡을 수 있다는 것, 넓이가 0인 삼각형은 뒷면으로 친다는 것
- [Fabian Giesen — A trip through the Graphics Pipeline 2011, part 5](https://fgiesen.wordpress.com/2011/07/05/a-trip-through-the-graphics-pipeline-2011-part-5/): 좌우와 위아래로 조금 나간 삼각형은 자를 필요가 없다는 것, 넓이가 0인 삼각형은 픽셀을 덮지 않는다는 것
- [Sim Dietrich — Guard Band Clipping in Direct3D](https://developer.download.nvidia.com/assets/gamedev/docs/Guard_Band_Clipping.pdf): 가드 밴드 안의 삼각형은 자르지 않고 화면 밖 픽셀만 버린다는 것
- [LearnOpenGL — Face culling](https://learnopengl.com/Advanced-OpenGL/Face-culling): 닫힌 물체에서 절반쯤의 계산을 아낀다는 것, 풀잎을 그릴 때는 꺼야 한다는 것
- [Hidden-surface determination — Wikipedia](https://en.wikipedia.org/wiki/Hidden-surface_determination): 통째로 버리는 것과 잘라 내는 것의 구분, 시야 절두체 컬링과 오클루전 컬링
:::
