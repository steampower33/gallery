<!-- 깊이 버퍼와 깊이 테스트 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 math.ts 전체가 들어간다. -->

::: lead
[앞 장](#/works/rasterization)에서 삼각형 하나가 덮는 픽셀을 찾았다. 장면에는 삼각형이 수없이 많고 서로 겹친다. 한 픽셀을 여러 삼각형이 덮으면 **가장 가까운 것**이 보여야 한다. 이 장은 그것을 가리는 장치인 깊이 버퍼를 다룬다. 생각은 단순하다. 픽셀마다 깊이를 하나씩 적어 둔다.
:::

:::: step painter 먼 것부터

## 1. 먼 것부터 그리기

삼각형 셋이 겹쳐 있다. 빨강이 가장 멀고, 초록이 가운데, 파랑이 가장 가깝다. 왼쪽 격자가 화면에 보이는 색이다.

가장 쉬운 방법은 화가처럼 하는 것이다. **먼 것부터 그리고, 가까운 것을 그 위에 덧칠한다.** 나중에 그린 것이 먼저 그린 것을 덮으므로, 가까운 것을 마지막에 그리면 맞는 그림이 나온다.

::: try
[[아무것도 안 그림|drawn=0]] [[빨강까지|drawn=1]] [[초록까지|drawn=2]] [[파랑까지|drawn=3]]
:::

하나씩 눌러 보자. 빨강 위에 초록이, 그 위에 파랑이 올라간다. 이 방법을 화가 알고리즘이라고 부른다.

::::

:::: step wrong 틀린 순서

## 2. 순서가 틀리면

같은 삼각형을 **가까운 것부터** 그렸다. 파랑을 먼저 그리고 빨강을 마지막에 그렸다.

가장 먼 빨강이 맨 위에 올라와 있다. 틀린 그림이다.

::: try
[[먼 것부터|order=0]] [[가까운 것부터|order=1]]
:::

화가 알고리즘은 **순서가 전부**다. 그래서 그리기 전에 모든 삼각형을 거리순으로 정렬해야 한다. 카메라가 움직이면 순서가 바뀌므로 프레임마다 다시 정렬한다. 삼각형이 수백만 개면 부담이 크다.

::::

:::: step cross 정렬로 안 되는 경우

## 3. 정렬로는 풀 수 없는 경우

더 큰 문제가 있다. 두 삼각형이 서로를 **뚫고 지나가게** 놓았다. 빨강은 왼쪽이 가깝고 오른쪽이 멀다. 파랑은 반대다.

어느 쪽을 먼저 그려야 할까. 답이 없다. 왼쪽에서는 빨강이 앞이고 오른쪽에서는 파랑이 앞이다. 삼각형을 통째로 한 번에 그리는 한, 어떤 순서로도 맞는 그림이 나오지 않는다. 지금은 나중에 그린 파랑이 전부 덮었다.

셋이 가위바위보처럼 서로를 물고 덮는 경우도 마찬가지다. 풀려면 삼각형을 잘라야 한다.

문제의 뿌리는 **삼각형 단위로** 앞뒤를 정하려 한 데 있다. 앞뒤는 픽셀마다 다를 수 있다.

::::

:::: step buffer 깊이를 적는다

## 4. 픽셀마다 깊이를 적어 둔다

그래서 픽셀마다 따로 판단한다. 색 버퍼와 크기가 같은 버퍼를 하나 더 둔다. 오른쪽 격자가 그것, **깊이 버퍼**다. 픽셀마다 "여기에 지금까지 그린 것의 깊이"를 적는다. 어두울수록 가깝다.

프레임을 시작할 때 깊이 버퍼를 가장 먼 값인 1로 채운다. 그래서 빈 곳이 하얗다.

지금은 파랑 하나만 그렸다. 파랑이 덮은 픽셀에 파랑의 깊이 0.2가 적혀 어둡게 보인다.

깊이는 [투영 장](#/works/projection)에서 본 그 깊이값이다. 꼭짓점마다 하나씩 있고, 삼각형 안쪽에서는 [무게중심 좌표](#/works/barycentric)로 섞어 픽셀마다 구한다.

::::

:::: step test 깊이 테스트

## 5. 더 가까울 때만 덮어쓴다

이제 규칙 하나를 더한다. 픽셀을 칠하기 전에 **버퍼에 적힌 깊이와 견준다.**

- 새 깊이가 더 가까우면: 색을 칠하고, 깊이도 새 값으로 바꾼다.
- 아니면: 버린다. 색도 깊이도 그대로 둔다.

이것이 **깊이 테스트**다.

지금 순서는 아까 틀렸던 "가까운 것부터"다. 그런데 그림이 맞다. 빨강을 마지막에 그렸지만, 파랑과 초록이 이미 있는 픽셀에서는 빨강이 더 멀어서 버려졌다.

::: try
순서: [[먼 것부터|order=0]] [[가까운 것부터|order=1]] · 깊이 테스트: [[끔|test=0]] [[켬|test=1]]
:::

순서를 바꿔 보자. 깊이 테스트를 켜 두면 결과가 같다. **그리는 순서가 상관없어졌다.** 정렬이 필요 없다.

::: try
파랑의 깊이: [[0.2 (맨 앞)|z=0.2]] [[0.65 (초록 뒤)|z=0.65]] [[0.9 (맨 뒤)|z=0.9]]
:::

파랑을 뒤로 보내 보자. 다시 그리는 순서를 손대지 않아도 초록 뒤로, 빨강 뒤로 들어간다.

::::

:::: step solved 뚫고 지나가도 된다

## 6. 뚫고 지나가는 삼각형도 풀린다

아까 답이 없던 장면이다. 깊이 테스트를 켰다.

왼쪽에서는 빨강이, 오른쪽에서는 파랑이 보인다. 두 삼각형이 만나는 선이 픽셀 단위로 저절로 생겼다. 오른쪽 깊이 버퍼를 보면 가운데가 가장 밝다. 두 삼각형이 모두 먼 곳이다.

::: try
깊이 테스트: [[끔|test=0]] [[켬|test=1]]
:::

삼각형을 자르지 않았고 정렬도 하지 않았다. 픽셀마다 "누가 더 가까운가"만 물었다.

이 방법은 1974년에 Wolfgang Straßer의 박사 논문에 처음 실렸고, 몇 달 뒤 Edwin Catmull이 따로 찾아내 자기 박사 논문에 실었다. 흔히 Catmull의 발명으로 알려져 있다. 화면의 픽셀 수만큼 메모리가 더 든다는 것이 당시에는 큰 사치였다. 지금은 모든 GPU가 이렇게 한다.

::::

:::: step early 계산 아끼기

## 7. 순서는 여전히 속도에 영향을 준다

결과는 순서와 상관없지만 **일의 양**은 다르다. 오른쪽 격자가 이번에는 픽셀마다 색을 몇 번 계산했는지를 보여 준다.

::: try
[[먼 것부터|order=0]] [[가까운 것부터|order=1]]
:::

먼 것부터 그리면 빨강을 칠하고, 그 위를 초록이 덮고, 또 파랑이 덮는다. 덮인 픽셀의 색 계산은 헛일이다. 이것을 오버드로라고 한다. 가까운 것부터 그리면 뒤에 오는 삼각형이 깊이 테스트에서 떨어져서 색을 계산할 일이 없다.

여기에는 조건이 있다. 깊이 테스트를 **색 계산보다 먼저** 해야 아낄 수 있다. GPU는 프래그먼트 셰이더가 깊이를 직접 써넣지 않는 한 그렇게 한다. 이것을 이른 깊이 테스트라고 한다.

그래서 실제 엔진은 화가 알고리즘과 **반대로**, 불투명한 물체를 대강 가까운 것부터 그린다. 정확할 필요는 없다. 틀려도 그림은 맞고 조금 느려질 뿐이다. 한 걸음 더 나가서 깊이만 먼저 한 번 그려 두고 색은 두 번째에 그리는 방법도 있다. 깊이 프리패스라고 한다.

::::

:::: step fight 거의 같은 깊이

## 8. 깊이가 거의 같으면: Z-파이팅

빨강 면 위에 초록 면을 아주 조금 띄워 놓았다. 벽에 붙인 포스터 같은 것이다. 초록이 앞이니 초록만 보여야 한다. 그런데 줄무늬가 생겼다.

깊이 버퍼는 깊이를 **유한한 단계**로 끊어서 저장한다. 두 면의 차이가 한 단계보다 작으면, 끊고 난 값이 같아지는 픽셀이 생긴다. 같으면 "더 가깝다"가 아니므로 초록이 떨어진다. 어느 픽셀에서 같아지는지는 반올림에 달려 있어서 무늬가 된다. 카메라가 움직이면 무늬도 어른거린다.

::: try
비트 수: [[4비트|bits=4]] [[6비트|bits=6]] [[8비트|bits=8]] [[12비트|bits=12]]
:::

비트를 늘리면 단계가 촘촘해져서 두 면이 구분된다. 실제 깊이 버퍼는 24비트나 32비트지만, [투영 장](#/works/projection)에서 봤듯이 먼 곳에는 그 단계가 아주 듬성듬성하게 배정된다. 그래서 멀리 있는 면끼리는 실제로 이런 일이 난다.

::: try
초록 면을 앞으로 당기기: [[안 당김|bias=0]] [[0.01|bias=0.01]] [[0.02|bias=0.02]]
:::

다른 해법은 깊이를 견줄 때 한쪽을 살짝 **당겨 주는** 것이다. 깊이 바이어스라고 한다. 벽의 데칼이나 그림자 맵에서 쓴다.

::::

:::: step free 직접 만져 보기

## 9. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

::: try
[[겹친 셋|view=0,drawn=3]] [[뚫고 지나가는 둘|view=1]] [[계산 횟수|view=2,drawn=3]] [[거의 같은 깊이|view=3]]
:::

- 겹친 셋에서 깊이 테스트를 켜고 파랑의 깊이를 0.5로 맞춰 보자. 초록과 깊이가 같아진다. 같으면 먼저 그린 쪽이 남는다. 순서를 바꾸면 결과가 달라진다.
- 계산 횟수 보기에서 삼각형을 하나씩 늘려 가며 순서에 따라 숫자가 어떻게 달라지는지 보자.

::::

## 정리

- 화가 알고리즘은 먼 것부터 그린다. 정렬이 필요하고, 서로 뚫고 지나가거나 물고 덮는 삼각형은 풀지 못한다.
- 깊이 버퍼는 픽셀마다 가장 가까운 깊이를 적어 둔다. 새로 그릴 것이 더 가까울 때만 색과 깊이를 덮어쓴다.
- 불투명한 물체는 어떤 순서로 그려도 결과가 같다. 다만 가까운 것부터 그리면 색 계산을 덜 한다.
- 깊이의 정밀도는 유한하다. 차이가 너무 작으면 Z-파이팅이 생긴다.

| WebGPU의 설정 | 뜻 |
| --- | --- |
| `depthCompare` | 어떤 때 통과시킬지. `less`는 더 가까울 때, `less-equal`은 같아도, `always`는 무조건 |
| `depthWriteEnabled` | 통과한 픽셀의 깊이를 버퍼에 적을지. 테스트와는 따로 켜고 끈다 |
| `depthBias`, `depthBiasSlopeScale` | 견주기 전에 깊이에 더할 값. 뒤의 것은 면이 기울수록 더 많이 더한다 |
| 깊이 형식 | `depth16unorm`, `depth24plus`, `depth32float`. `depth24plus`는 24비트 이상이라는 뜻이고 32비트 실수로 구현될 수도 있다 |

## 주의할 점과 한계

- **반투명한 물체에는 통하지 않는다.** 깊이 버퍼는 픽셀마다 깊이를 하나만 기억한다. 유리창을 먼저 그리고 깊이를 적으면, 그 뒤의 물체는 테스트에서 떨어져서 유리 너머로 보이지 않는다. 반투명한 것은 여전히 정렬해서 그려야 한다. [블렌딩 장](#/works/blending)에서 다룬다.
- **깊이가 같을 때는 순서가 결과를 정한다.** `less`면 먼저 그린 것이, `less-equal`이면 나중에 그린 것이 남는다. 같은 물체를 두 번 그리는 기법에서는 이 차이가 중요하다.
- **Z-파이팅은 비트 수만의 문제가 아니다.** 가까운 면을 너무 가깝게 잡으면 먼 곳의 정밀도가 무너진다. 깊이를 뒤집어 저장하는 방법이 이것을 크게 줄인다. 둘 다 투영 장에 있다.
- **이른 깊이 테스트는 조건이 맞을 때만 된다.** 셰이더가 깊이를 직접 써넣으면 GPU는 테스트를 색 계산 뒤로 미뤄야 한다. 셰이더가 픽셀을 버리는 경우는 조금 다르다. 테스트는 먼저 할 수 있고, 깊이를 적는 일만 뒤로 미룬다.
- **이 예제의 깊이 단계는 일부러 굵게 잡았다.** 실제 버퍼의 단계는 고르지 않고, 줄무늬의 모양도 다르다.

## 이 예제의 구현

```
{{code}}
```

## 더 나아가기

깊이 버퍼는 보이는 면을 가리는 데서 그치지 않는다. 그림자 맵은 빛의 자리에서 그린 깊이 버퍼고, 화면 공간 효과들은 깊이 버퍼에서 위치를 되살려 쓴다. 깊이 버퍼를 여러 해상도로 줄여 두고 큰 덩어리가 통째로 가려졌는지 먼저 묻는 방법도 있다. 계층적 깊이 버퍼라고 하고, Greene과 Kass와 Miller가 1993년에 내놓았다.

::: silent
- [Fabian Giesen — A trip through the Graphics Pipeline 2011, part 7](https://fgiesen.wordpress.com/2011/07/08/a-trip-through-the-graphics-pipeline-2011-part-7/): 실제 GPU의 깊이 처리, 이른 테스트와 늦은 테스트
- [Matt Pettineo — To Early-Z, or Not To Early-Z (2025)](https://therealmjp.github.io/posts/to-earlyz-or-not-to-earlyz): 이른 깊이 테스트가 언제 되고 안 되는지, 그리는 순서에 따른 실측
- [Greene, Kass, Miller — Hierarchical Z-Buffer Visibility (1993)](https://www.cs.princeton.edu/courses/archive/spr01/cs598b/papers/greene93.pdf): 깊이 피라미드로 가려진 것을 통째로 걸러 내기
- [Nathan Reed — Depth Precision Visualized (2015)](https://developer.nvidia.com/content/depth-precision-visualized): 깊이 정밀도와 뒤집힌 깊이
- [LearnOpenGL — Depth testing](https://learnopengl.com/Advanced-OpenGL/Depth-testing): 깊이 테스트를 직접 켜고 깊이를 눈으로 보기
- [WebGPU 예제 — reversedZ](https://raw.githubusercontent.com/webgpu/webgpu-samples/main/sample/reversedZ/main.ts): 보통 깊이와 뒤집힌 깊이의 설정을 나란히
- [Microsoft — Depth Bias](https://learn.microsoft.com/en-us/windows/win32/direct3d11/d3d10-graphics-programming-guide-output-merger-stage-depth-bias): 깊이 바이어스의 식과 쓰임
- [Z-buffering — Wikipedia](https://en.wikipedia.org/wiki/Z-buffering): 역사와 변형들
:::

## 근거와 참고 자료

2026년 12월 28일에 본문의 서술을 아래 출처와 대조했다. Straßer와 Catmull의 박사 논문, Newell 등의 1972년 논문은 원문을 읽지 못하고 Wikipedia의 서술로 확인했다. 데모의 깊이 단계와 줄무늬는 직접 만든 것이다.

::: silent
- [Painter's algorithm — Wikipedia](https://en.wikipedia.org/wiki/Painter%27s_algorithm): 먼 것부터 그린다는 것, Newell 등 1972, 물고 덮는 경우와 뚫고 지나가는 경우에 실패한다는 것
- [Z-buffering — Wikipedia](https://en.wikipedia.org/wiki/Z-buffering), [Edwin Catmull — Wikipedia](https://en.wikipedia.org/wiki/Edwin_Catmull): Straßer가 1974년에 먼저 적었고 Catmull이 따로 찾아냈다는 것, 픽셀마다 견주고 적는 절차
- [WebGPU 명세](https://www.w3.org/TR/webgpu/): 견주는 함수의 목록, 깊이 쓰기가 테스트와 따로라는 것, 깊이 형식, `depth24plus`의 뜻, 깊이 바이어스의 식
- [WebGPU 예제 — reversedZ](https://raw.githubusercontent.com/webgpu/webgpu-samples/main/sample/reversedZ/main.ts): 보통은 `less`와 지우는 값 1을 쓴다는 것
- [Fabian Giesen — A trip through the Graphics Pipeline 2011, part 7](https://fgiesen.wordpress.com/2011/07/08/a-trip-through-the-graphics-pipeline-2011-part-7/): 이른 테스트를 막는 것은 셰이더의 깊이 쓰기뿐이고, 픽셀을 버릴 때는 쓰기만 미룬다는 것
- [Direct3D 11.3 Functional Spec](https://microsoft.github.io/DirectX-Specs/d3d/archive/D3D11_3_FunctionalSpec.htm): 셰이더가 깊이를 쓰면 이른 깊이 테스트가 꺼진다는 것
- [Matt Pettineo — To Early-Z, or Not To Early-Z](https://therealmjp.github.io/posts/to-earlyz-or-not-to-earlyz): 가까운 것부터 그리면 색 계산이 준다는 것, 깊이 프리패스
- [LearnOpenGL — Depth testing](https://learnopengl.com/Advanced-OpenGL/Depth-testing), [Blending](https://learnopengl.com/Advanced-OpenGL/Blending): Z-파이팅, 깊이 테스트가 투명도를 모른다는 것
- [Microsoft — Depth Bias](https://learn.microsoft.com/en-us/windows/win32/direct3d11/d3d10-graphics-programming-guide-output-merger-stage-depth-bias): 같은 평면의 면과 그림자에 바이어스를 쓴다는 것
:::
