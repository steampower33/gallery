<!-- 광선과 도형의 교차 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 trace.wgsl 전체가 들어간다 (index.ts 가 처음 나오는 것을 바꾸므로 여기에 그 이름을 적지 않는다). -->

::: lead
레이 트레이싱은 "이 광선이 무엇에, 어디서 맞는가"라는 질문 하나를 끝없이 되풀이한다. 이 장은 그 질문을 구, 평면, 삼각형, 상자에 대해 하나씩 푼다. 글을 내리면 화면에 도형이 하나씩 늘어나고, 교차 검사가 내놓는 값이 그대로 색으로 보인다. 장면을 끌면 카메라가 돌고 휠로 확대한다.
:::

:::: step ray 광선

## 1. 광선: 점 하나와 방향 하나

광선은 **출발점 $O$와 방향 $D$**로 정한다. 광선 위의 점은 숫자 $t$ 하나로 가리킨다.

$$P(t) = O + tD$$

$t$가 0이면 출발점이고, $t$가 커질수록 방향을 따라 멀어진다. 방향의 길이를 1로 맞춰 두면 $t$는 곧 출발점에서의 거리다. $t$가 음수인 출발점 뒤쪽은 광선이 아니다.

이제 **교차 검사**가 무엇인지 말할 수 있다. 도형마다 "$P(t)$가 이 도형의 표면 위에 있게 되는 $t$를 구하라"는 방정식을 푸는 일이다. 답이 없으면 빗나간 것이고, 답이 여럿이면 그중 가장 작은 양수가 광선이 처음 닿는 자리다.

지금 화면에는 도형이 없다. 픽셀마다 카메라에서 그 픽셀을 지나는 광선을 하나씩 만들고, **방향 $D$의 x, y, z를 그대로 빨강, 초록, 파랑으로** 칠했다. 오른쪽으로 갈수록 붉어지고 위로 갈수록 초록이 짙어진다. 화면의 모든 픽셀이 서로 다른 방향을 하나씩 갖고 있다는 것이 보인다.

```
픽셀 좌표를 화면 가운데가 (0, 0) 이 되게 옮긴다          // ndc
방향 = normalize(앞 + (ndc.x · 오른쪽 - ndc.y · 위) · tan(시야각 / 2))
```

::::

:::: step sphere 구

## 2. 구: 2차 방정식 하나

구가 나타났다. 지금 화면은 가장 단순한 답만 보여 준다. **맞았으면 색을 칠하고, 빗나갔으면 어둡게 둔다.**

중심이 $C$, 반지름이 $r$인 구의 표면은 중심에서 거리가 $r$인 점들이다. 광선 위의 점 $P(t)$를 여기에 넣는다.

$$|O + tD - C|^2 = r^2$$

$\mathbf{oc} = O - C$로 두고 전개하면 $t$에 대한 2차 방정식이다.

$$(D \cdot D)\,t^2 + 2(D \cdot \mathbf{oc})\,t + (\mathbf{oc} \cdot \mathbf{oc} - r^2) = 0$$

방향의 길이가 1이면 $D \cdot D = 1$이다. 가운데 계수에 2가 붙어 있으니 그 절반을 $h = D \cdot \mathbf{oc}$로 두면 근의 공식에서 2와 4가 약분되어 짧아진다. *Ray Tracing in One Weekend*가 쓰는 단순화다.

$$t = -h \pm \sqrt{h^2 - (\mathbf{oc} \cdot \mathbf{oc} - r^2)}$$

제곱근 안의 값이 **판별식**이다. 판별식의 부호가 곧 기하학적인 답이다.

| 판별식 | 뜻 |
| --- | --- |
| 음수 | 광선이 구를 빗나간다 |
| 0 | 구를 스친다 (접한다) |
| 양수 | 구를 뚫고 지나간다. 들어가는 점과 나오는 점, 두 개의 $t$가 나온다 |

두 근 중 제곱근을 빼는 작은 쪽이 들어가는 점이다. 다만 **출발점이 구 안에 있으면** 작은 근은 음수이고 큰 근이 답이다. 그래서 작은 근이 쓸 수 없으면 큰 근을 본다.

::: try
휠로 끝까지 확대한 채 장면을 돌리면 카메라가 구 안으로 들어간다. 그때 보이는 것이 구의 안쪽 면이다. 큰 근을 고른 결과다.
:::

교차점의 법선은 중심에서 교차점으로 향하는 방향이다. $r$로 나누면 길이가 1이 된다.

$$N = \frac{P - C}{r}$$

::::

:::: step plane 평면

## 3. 평면: 나눗셈 하나

바닥이 생겼다. 이번에는 **맞은 거리 $t$를 밝기로** 칠했다. 가까울수록 밝다. 바닥이 멀어지면서 어두워지는 것이 보인다.

평면은 **그 위의 점 하나 $P_0$와 법선 $N$**으로 정한다. 평면 위의 점 $X$는 $P_0$에서 $X$로 가는 방향이 법선과 수직이다.

$$(X - P_0) \cdot N = 0$$

$X$에 $O + tD$를 넣고 $t$로 풀면 1차 방정식이라 답이 바로 나온다.

$$t = \frac{(P_0 - O) \cdot N}{D \cdot N}$$

분모 $D \cdot N$이 0이면 광선이 평면과 나란하다. 만나지 않거나 평면 안에 누워 있는 경우라서 빗나간 것으로 처리한다. 실제 코드에서는 정확히 0이 아니라 **0에 아주 가까운지**를 본다.

::: try
보기 바꾸기: [[맞음|view=1]] [[거리|view=2]] [[법선|view=3]]
:::

평면 교차는 그 자체로도 쓰지만, 삼각형 교차의 절반이기도 하다. 삼각형에 맞으려면 먼저 삼각형이 놓인 평면에 맞아야 한다.

::::

:::: step triangle 삼각형

## 4. 삼각형: 평면에 맞고, 안쪽인가

삼각형이 섰다. 삼각형 안의 색은 **무게중심 좌표**다. 교차 검사가 $t$와 함께 내놓는 값이다.

삼각형 $A, B, C$ 안의 점은 두 변을 따라 얼마나 갔는지로 적을 수 있다.

$$X = A + u(B - A) + v(C - A)$$

$u$와 $v$가 모두 0 이상이고 둘의 합이 1 이하면 삼각형 안이다. 세 꼭짓점의 가중치로 보면 $A$가 $1 - u - v$, $B$가 $u$, $C$가 $v$다. 화면에서는 이 세 가중치를 빨강, 초록, 파랑으로 칠했다. 꼭짓점에 가까울수록 그 꼭짓점의 색이 짙다.

교차점은 광선 위에도 있고 삼각형 위에도 있어야 한다.

$$O + tD = A + u(B - A) + v(C - A)$$

미지수가 $t, u, v$ 셋이고 식도 x, y, z 셋이다. **3원 1차 연립방정식**이다. $E_1 = B - A$, $E_2 = C - A$, $S = O - A$로 두고 크라메르 공식으로 풀면 다음이 나온다.

$$P = D \times E_2, \qquad Q = S \times E_1, \qquad \det = E_1 \cdot P$$

$$u = \frac{S \cdot P}{\det}, \qquad v = \frac{D \cdot Q}{\det}, \qquad t = \frac{E_2 \cdot Q}{\det}$$

이것이 **Möller–Trumbore 알고리즘**(1997)이다. 논문 제목이 "빠르고 저장 공간을 최소로 쓰는 광선-삼각형 교차"다. 삼각형의 평면 방정식을 미리 계산해 저장해 둘 필요가 없고, 꼭짓점 세 개만 있으면 된다.

계산 순서에도 이유가 있다. $\det$가 0에 가까우면 광선이 삼각형과 나란하니 바로 끝낸다. $u$를 구해 범위를 벗어나면 $v$와 $t$는 계산하지 않는다. 대부분의 광선은 대부분의 삼각형을 빗나가므로, 빨리 포기하는 것이 중요하다.

::: note
무게중심 좌표는 덤이 아니다. 꼭짓점마다 저장해 둔 법선, 텍스처 좌표, 색을 교차점에서 섞을 때 바로 이 가중치를 쓴다. 매끄러운 곡면처럼 보이는 메시는 꼭짓점 법선을 이렇게 보간한 것이다.
:::

::::

:::: step box 상자

## 5. 상자: 세 구간의 교집합

상자가 놓였다. 이번에는 **법선을 색으로** 칠했다. 상자의 면마다 색이 다르고, 구는 색이 매끄럽게 변한다.

축에 정렬된 상자(AABB)는 x, y, z 축마다 두 평면 사이에 낀 공간이 겹친 것이다. 이 "두 평면 사이"를 slab이라고 하고, 이 방법은 Kay와 Kajiya(1986)에서 왔다. 축 하나만 보면 평면 교차를 두 번 하는 것이라 식이 더 단순해진다.

```
t1 = (최소점 - 출발점) / 방향      // 축마다
t2 = (최대점 - 출발점) / 방향
들어감 = max(min(t1, t2) 의 세 성분)   // 세 축 모두에 들어온 때
나감   = min(max(t1, t2) 의 세 성분)   // 어느 한 축에서 나간 때
맞음   = 들어감 <= 나감
```

광선이 x 구간에 있는 동안, y 구간에 있는 동안, z 구간에 있는 동안이 **동시에** 성립하는 시간이 있으면 상자 안을 지난 것이다.

법선은 "들어감"을 결정한 축에서 나온다. 그 축의 두 면 중 광선을 마주 보는 쪽이다.

상자 교차는 그림을 그릴 때보다 **광선을 빨리 걸러 낼 때** 훨씬 많이 쓴다. 삼각형 수만 개를 상자 몇 개로 감싸 두고, 상자를 빗나가면 안의 삼각형을 통째로 건너뛴다. 이 이야기는 [BVH 장](#/works/bvh)에서 이어진다.

::::

:::: step nearest 가장 가까운 것

## 6. 가장 가까운 것 하나

도형 네 개가 모두 있다. 화면은 다시 **거리**다. 도형이 서로를 가리는 자리에서 항상 가까운 쪽이 보인다.

광선 하나가 여러 도형에 맞을 수 있다. 보이는 것은 그중 **$t$가 가장 작은 것**이다. 구현은 최솟값 찾기와 같다.

```
가장 가까운 거리 = 무한대
도형마다:
    이 도형에 맞는 t 를 구한다. 단, tmin < t < 가장 가까운 거리 일 때만 맞은 것으로 친다
    맞았으면 가장 가까운 거리 = t, 이 도형을 기억한다
```

교차 함수에 **유효한 $t$의 범위**를 넘기는 것이 요령이다. 지금까지 찾은 최단 거리를 상한으로 넘기면, 더 먼 교차는 함수 안에서 버려지고 비교 코드를 따로 쓸 필요가 없다. 하한은 출발점 바로 뒤와 출발점 자체를 걸러 낸다.

래스터화에서는 깊이 버퍼가 이 일을 한다. 레이 트레이싱에는 깊이 버퍼가 없고, 광선마다 이 최솟값 찾기를 한다.

::: try
보기 바꾸기: [[맞음|view=1]] [[거리|view=2]] [[법선|view=3]] [[무게중심|view=4]]
:::

::::

:::: step shade 법선과 조명

## 7. 법선으로 빛을 계산한다

조명을 켰다. 교차 검사가 내놓은 **교차점과 법선**만으로 계산한 것이다.

표면이 받는 빛의 양은 표면이 빛을 얼마나 정면으로 마주 보는지에 달려 있다. 법선 $N$과 빛을 향하는 방향 $L$의 내적이 그 값이다.

$$\text{밝기} = \max(N \cdot L,\ 0)$$

여기에는 조건이 하나 있다. 법선이 **광선이 온 쪽**을 향해야 한다. 삼각형과 평면에는 앞뒤가 있어서 뒤에서 맞으면 법선이 반대쪽을 본다. 그래서 $D \cdot N$이 양수이면, 다시 말해 광선과 법선이 같은 쪽을 향하면 법선을 뒤집는다.

::: try
빛의 방향: [[0°|light=0]] [[90°|light=90]] [[180°|light=180]] [[270°|light=270]]
:::

그런데 뭔가 이상하다. 구와 상자가 바닥에 떠 있는 것처럼 보인다. **그림자가 없기 때문**이다. 지금 계산은 "이 점이 빛을 마주 보는가"만 따지고 "빛과 이 점 사이에 뭐가 있는가"는 따지지 않는다.

::::

:::: step shadow 그림자 광선

## 8. 그림자: 같은 질문을 한 번 더

그림자를 켰다. 그런데 화면이 얼룩덜룩하다. 일부러 그렇게 둔 것이다.

그림자는 새 알고리즘이 아니다. **교차점에서 빛을 향해 광선을 하나 더 쏘고**, 무언가에 맞으면 그 점은 그림자 안이다. 지금까지 만든 교차 함수를 그대로 다시 쓴다. 가장 가까운 것을 찾을 필요도 없고 하나라도 맞으면 끝이다.

얼룩은 **자기 교차**다. 그림자 광선의 출발점은 방금 계산한 교차점인데, 부동소수점 오차 때문에 이 점은 표면 위에 정확히 있지 않고 살짝 위나 아래에 있다. 표면 아래에 있으면 그림자 광선이 출발하자마자 자기가 출발한 표면에 맞는다. 픽셀마다 오차의 방향이 달라서 얼룩이 된다. 이 현상을 shadow acne라고 부른다.

::: try
그림자 광선이 무시할 거리: [[0|bias=0]] [[0.0005|bias=0.0005]] [[0.001|bias=0.001]] [[0.02|bias=0.02]]
:::

가장 간단한 해결은 **출발점에 너무 가까운 교차를 무시하는 것**이다. *Ray Tracing in One Weekend*도 0.001을 써서 이렇게 한다. 위 버튼이 그 거리다. 0에서 조금만 올려도 얼룩이 사라진다. 너무 크게 잡으면 반대 문제가 생긴다. 물체가 바닥에 닿는 자리의 그림자가 떨어져 나간다.

::: warn
이 방법은 임시방편이다. 알맞은 값이 장면의 크기에 따라 달라지고, 표면에 비스듬히 닿는 광선에서는 더 큰 값이 필요하며, 값을 키우면 가까이 있는 진짜 표면을 건너뛴다. 더 튼튼한 방법은 두 가지가 알려져 있다. 하나는 출발점을 **기하 법선** 방향으로, 좌표의 크기에 비례하는 만큼 미는 것이다 (Wächter & Binder 2019). 다른 하나는 교차점의 오차 범위를 계산해 딱 그만큼만 미는 것이다 (*Physically Based Rendering*). 두 자료 모두 고정된 작은 값에 기대는 방식을 권하지 않는다.
:::

::::

:::: step free 직접 만져 보기

## 9. 직접 만져 보기

화면 왼쪽 위의 "파라미터"를 열면 모든 값을 직접 바꿀 수 있다.

- **보기**를 바꿔 가며 같은 장면에서 교차 검사가 내놓는 값(맞음, 거리, 법선, 무게중심 좌표)을 하나씩 본다.
- **도형 수**를 줄였다 늘리면 그림자가 어느 도형에서 오는지 알 수 있다.
- 장면을 돌려 삼각형 뒤로 가면 뒷면이 보인다. 법선을 뒤집었기 때문에 뒷면도 조명을 받는다.

::: try
[[조명|view=5]] [[법선|view=3]] [[거리|view=2]] [[무게중심|view=4]] [[광선 방향|view=0]]
:::

::::

## 정리: 도형마다 푸는 방정식

| 도형 | 정하는 값 | 푸는 것 | 답의 개수 |
| --- | --- | --- | --- |
| 구 | 중심, 반지름 | $t$에 대한 2차 방정식 | 0, 1, 2 |
| 평면 | 위의 한 점, 법선 | $t$에 대한 1차 방정식 | 0, 1 |
| 삼각형 | 꼭짓점 셋 | $t, u, v$에 대한 연립 1차 방정식과 범위 검사 | 0, 1 |
| 상자 | 최소점, 최대점 | 축마다 구간을 구해 교집합 | 0, 2 (들어감과 나감) |

교차 함수가 돌려주는 것은 어느 도형이든 같다. **맞았는지, 거리 $t$, 법선**이다. 삼각형은 여기에 무게중심 좌표가 붙는다. 이 인터페이스만 맞추면 원기둥, 원판, 원환 같은 다른 도형도 같은 방식으로 추가할 수 있다.

## 주의할 점

- **방향의 길이.** 이 장의 구 교차식은 방향의 길이가 1이라고 가정했다. 길이가 1이 아니면 $D \cdot D$를 식에 남겨야 하고, $t$도 더는 거리가 아니다.
- **0으로 나누기.** 평면과 삼각형은 분모가 0에 가까우면 빗나간 것으로 처리한다. 상자는 방향 성분이 0일 때가 문제다. C++로 쓴 자료들은 "0으로 나누면 무한대가 되고 그래도 식이 맞아떨어진다"고 설명하는데, **셰이더에서는 그대로 믿으면 안 된다.** WGSL 명세는 실행 중에 무한대나 NaN이 생기면 결과가 어떤 값이든 될 수 있다고 허용한다. 그래서 이 예제는 0에 가까운 방향 성분을 아주 작은 값으로 바꿔 둔다.
- **정밀도.** 구의 판별식은 큰 수를 제곱한 뒤에 빼기 때문에 정밀도를 잃는다. 32비트 실수에서는 구가 반지름의 약 4,096배보다 멀리 있으면 반지름이 계산에 아무 영향을 주지 못한다 (Haines 외 2019). 빼기를 먼저 하고 제곱하도록 식을 바꾸면 나아진다.
- **모서리.** 삼각형 두 개가 변을 공유할 때, 그 변 근처를 지나는 광선이 두 삼각형을 모두 빗나가는 일이 있다. 같은 변을 두 삼각형이 서로 다른 계산으로 검사하기 때문이다. Woop 외(2013)는 Möller–Trumbore에서 교차 백만 번에 세 번쯤 이런 실패를 쟀고, 틈이 생기지 않는 검사를 제안했다.
- **교차점 다시 계산하기.** 이 예제는 교차점을 출발점 + $t$ × 방향으로 구한다. 삼각형이라면 무게중심 좌표로 꼭짓점을 섞어 구하는 쪽이 오차가 작다 (Wächter & Binder 2019).

## 이 예제의 구현

전체 화면 삼각형 하나를 그리고, 프래그먼트 셰이더가 픽셀마다 광선을 만들어 네 도형과 교차시킨다. 도형이 네 개뿐이라 셰이더 안에 상수로 적었다.

```
{{shader}}
```

## 더 나아가기

이 장의 교차 함수는 "식이 맞다"까지만 다뤘다. 여기서 갈 수 있는 방향은 세 가지다. 첫째는 **튼튼하게 만들기**로, 자기 교차와 모서리 틈과 정밀도 손실을 다루는 방법들이다. 둘째는 **도형 늘리기**로, 원기둥과 원판과 원환 같은 도형의 교차식이다. 셋째는 **많은 도형 다루기**로, 삼각형이 수만 개가 되면 하나씩 검사할 수 없으니 [BVH 장](#/works/bvh)으로 이어진다.

::: silent
**튼튼하게 만들기**

- [Wächter & Binder — A Fast and Robust Method for Avoiding Self-Intersection (Ray Tracing Gems 6장, 2019)](https://www.realtimerendering.com/raytracinggems/unofficial_RayTracingGems_v1.9.pdf): 장면에 맞춰 조정할 값 없이 출발점을 미는 15줄짜리 코드
- [Haines, Günther, Akenine-Möller — Precision Improvements for Ray/Sphere Intersection (Ray Tracing Gems 7장, 2019)](https://www.realtimerendering.com/raytracinggems/unofficial_RayTracingGems_v1.9.pdf): 구 교차의 정밀도를 고치는 두 가지 방법. 같은 PDF의 87쪽부터
- [Physically Based Rendering 4판, 6.8 Managing Rounding Error](https://pbr-book.org/4ed/Shapes/Managing_Rounding_Error): 오차 범위를 계산해서 광선을 띄우는 방법과, 작은 값에 기대는 방식이 왜 실패하는지
- [Woop, Benthin, Wald — Watertight Ray/Triangle Intersection (JCGT 2013)](https://jcgt.org/published/0002/01/05/paper.pdf): 공유하는 변에서 틈이 생기는 이유와 해결
- [Tavian Barnes — Fast, Branchless Ray/Bounding Box Intersections 1편](https://tavianator.com/2011/ray_box.html), [2편: NaN](https://tavianator.com/2015/ray_box_nan.html), [3편: 경계](https://tavianator.com/2022/ray_box_boundary.html): 상자 검사의 NaN과 경계 문제를 차례로
- [Ize — Robust BVH Ray Traversal (JCGT 2013)](https://jcgt.org/published/0002/02/02/paper.pdf): 상자 검사의 부동소수점 오차로 교차를 놓치는 문제

**도형 늘리기**

- [Inigo Quilez — Intersectors](https://iquilezles.org/articles/intersectors/): 셰이더에 바로 쓸 수 있는 교차 함수 18종 (원판, 캡슐, 원기둥, 원뿔, 타원체, 원환 등)
- [Physically Based Rendering 4판, 6장 Shapes](https://pbr-book.org/4ed/Shapes/Basic_Shape_Interface): 구, 원기둥, 원판, 삼각형, 쌍선형 패치, 곡선의 유도 과정 전체. [Further Reading](https://pbr-book.org/4ed/Shapes/Further_Reading)에 논문 계보
- [Eric Haines — Object/Object Intersection](https://www.realtimerendering.com/intersections.html): 도형 쌍마다 가장 잘 알려진 자료를 모은 표
- [Baldwin & Weber — Fast Ray-Triangle Intersections by Coordinate Transformation (JCGT 2016)](https://jcgt.org/published/0005/03/03/paper.pdf): 삼각형마다 미리 계산해 두는 대신 더 빠른 검사
- [Majercik 외 — A Ray-Box Intersection Algorithm and Efficient Dynamic Voxel Rendering (JCGT 2018)](https://jcgt.org/published/0007/03/04/paper-lowres.pdf): 회전된 상자의 교차점과 법선까지 구하는 방법

**전체를 따라 만들기**

- [Ray Tracing in One Weekend](https://raytracing.github.io/books/RayTracingInOneWeekend.html), [Ray Tracing: The Next Week](https://raytracing.github.io/books/RayTracingTheNextWeek.html): 광선, 구, 평면과 사각형, 상자를 차례로 만들며 레이 트레이서를 완성한다
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. Möller와 Trumbore의 논문 본문은 구하지 못해 저자가 공개한 코드와 서지 정보로 대조했고, Kay와 Kajiya의 논문도 직접 읽지 못해 다른 논문의 인용으로 확인했다.

::: silent
- [Ray Tracing in One Weekend](https://raytracing.github.io/books/RayTracingInOneWeekend.html): 광선의 정의, 픽셀을 지나는 광선, 구의 2차 방정식과 판별식, 계수의 절반을 쓰는 단순화, 두 근을 고르는 순서, 구의 법선, 앞면과 뒷면 판정, shadow acne와 0.001
- [Physically Based Rendering 4판, 3.6 Rays](https://pbr-book.org/4ed/Geometry_and_Transformations/Rays), [6.1 Basic Shape Interface](https://pbr-book.org/4ed/Shapes/Basic_Shape_Interface): 광선의 정의, 교차 함수에 넘기는 거리 상한, 상자를 세 slab의 교집합으로 보는 것
- [Physically Based Rendering 4판, 6.5 Triangle Meshes](https://pbr-book.org/4ed/Shapes/Triangle_Meshes): 무게중심 좌표로 교차점과 법선을 보간하는 것
- [Ray Tracing: The Next Week](https://raytracing.github.io/books/RayTracingTheNextWeek.html), [Scratchapixel — Ray-Plane and Ray-Disk Intersection](https://www.scratchapixel.com/lessons/3d-basic-rendering/minimal-ray-tracer-rendering-simple-shapes/ray-plane-and-ray-disk-intersection.html): 평면 교차식과 나란한 경우
- [Möller & Trumbore — Fast, Minimum Storage Ray-Triangle Intersection (Journal of Graphics Tools 2(1), 1997)](https://doi.org/10.1080/10867651.1997.10487468), [저자의 코드](https://raw.githubusercontent.com/erich666/jgt-code/master/Volume_02/Number_1/Moller1997a/raytri.c): 삼각형 교차의 계산 순서와 범위 검사
- [Woop, Benthin, Wald — Watertight Ray/Triangle Intersection (JCGT 2013)](https://jcgt.org/published/0002/01/05/paper.pdf): Möller–Trumbore가 크라메르 공식으로 연립방정식을 푼다는 설명, 모서리에서의 실패 측정
- [Majercik 외 (JCGT 2018)](https://jcgt.org/published/0007/03/04/paper-lowres.pdf), [Physically Based Rendering 4판, 7장 Further Reading](https://pbr-book.org/4ed/Primitives_and_Intersection_Acceleration/Further_Reading): slab 방법과 Kay & Kajiya(1986)
- [Ray Tracing Gems (2019), 6장과 7장](https://www.realtimerendering.com/raytracinggems/unofficial_RayTracingGems_v1.9.pdf): 자기 교차를 피하는 방법들의 비교, 구 교차의 정밀도 한계
- [Physically Based Rendering 4판, 6.8 Managing Rounding Error](https://pbr-book.org/4ed/Shapes/Managing_Rounding_Error): 오차 범위로 광선을 띄우는 방법
- [WGSL 명세](https://www.w3.org/TR/WGSL/): 실행 중의 무한대와 NaN을 구현이 없다고 가정해도 된다는 것 (15.7.2)
:::
