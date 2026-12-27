<!-- 중요도 샘플링과 MIS 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 trace.wgsl 전체가 들어간다 (index.ts 가 처음 나오는 것을 바꾸므로 여기에 그 이름을 적지 않는다). -->

::: lead
[앞 장](#/works/path-tracing)의 패스 트레이서는 경로가 우연히 조명에 닿기를 기다렸다. 조명이 작으면 좀처럼 닿지 않아서 화면이 오래도록 거칠었다. 이 장은 **표본을 어디서 뽑을지를 바꿔서** 같은 계산량으로 노이즈를 줄인다. 조명을 직접 겨냥하는 방법, 그 방법이 실패하는 경우, 그리고 두 방법을 섞는 다중 중요도 샘플링(MIS)까지 간다.
:::

:::: step chance 우연히 닿기

## 1. 복습: 우연히 닿기를 기다리면

앞 장의 방식 그대로다. 조명은 작고, 픽셀마다 경로 16개의 평균이다. 무엇이 있는지 겨우 알아볼 정도다.

경로는 표면에 닿을 때마다 방향을 무작위로 하나 뽑아 이어 간다. 그 광선이 조명에 닿아야만 빛을 가져온다. 조명이 반구에서 차지하는 넓이가 작으니 대부분의 경로는 빈손으로 끝난다.

몬테카를로 어림을 다시 적으면 이렇다.

$$\int f(x)\,dx \approx \frac{1}{N} \sum_{i=1}^{N} \frac{f(X_i)}{p(X_i)}$$

표본을 뽑는 확률 밀도 $p$는 우리가 고를 수 있다. $f$가 0이 아닌 곳을 뽑을 확률이 0만 아니면 어떻게 골라도 평균은 같다. 달라지는 것은 흩어짐이다. **$f$가 큰 곳을 자주 뽑고, 자주 뽑은 만큼 $p$로 나눠 낮추면** 표본마다의 값 $f/p$가 고르게 된다. 이것이 중요도 샘플링이다. $p$가 $f$와 완전히 비례하면 모든 표본의 값이 같아져서 흩어짐이 0이 된다. 물론 그런 $p$를 만들려면 구하려는 적분값을 이미 알아야 하니 실제로는 불가능하고, 닮게 만드는 데까지가 할 수 있는 일이다.

::: warn
반대로 $f$와 어긋난 $p$를 고르면 고르게 뽑는 것보다 나빠진다. *Physically Based Rendering*의 예제에서는 봉우리를 피해 가는 확률 밀도를 썼더니 고르게 뽑을 때보다 분산이 5.4배 커졌다. 중요도 샘플링은 "쓰면 좋아지는 기법"이 아니라 "잘 고르면 좋아지고 잘못 고르면 나빠지는 선택"이다.
:::

앞 장에서 쓴 코사인 가중은 적분 안의 $\cos\theta$를 따라간 것이었다. 그런데 이 장면에서 값을 크게 좌우하는 것은 $\cos\theta$가 아니다. **들어오는 빛**이다. 조명이 있는 방향에서만 값이 크고 나머지는 훨씬 작다.

::::

:::: step nee 조명을 직접 겨냥

## 2. 조명을 직접 겨냥한다

같은 조명, 같은 경로 16개다. 방법만 바꿨다.

빛이 어디서 오는지는 이미 알고 있다. 조명의 위치와 크기를 아니까 **조명 위의 점을 하나 뽑아 그쪽으로 광선을 쏘면** 된다. 표면에 닿을 때마다 이렇게 한다.

```
조명 위의 점 q 를 무작위로 하나 뽑는다
이 점에서 q 를 향해 그림자 광선을 쏜다        // 광선과 도형의 교차 장의 그림자 광선과 같다
가리는 것이 없으면:
    빛 += 통과율 × BSDF × cosθ × 조명의 밝기 / 그 방향을 뽑을 확률 밀도
```

경로는 여전히 다음 방향을 뽑아 이어 간다. 달라진 것은 표면마다 조명에 **확실하게 한 번씩** 물어본다는 점이다. 이 방법을 조명 샘플링, 또는 다음 사건 추정(next event estimation)이라고 한다. 그래픽스에서 나온 생각이 아니고, 1967년 중성자 수송 계산에서 Coveyou 등이 처음 내놓았다.

::: try
[[우연히 닿기|method=0]] [[조명을 겨냥|method=1]]
:::

조심할 것이 하나 있다. **같은 빛을 두 번 세면 안 된다.** 조명 샘플링이 이미 조명에서 온 빛을 셌으므로, 경로가 이어지다가 우연히 조명에 닿았을 때는 그 빛을 더하지 않는다. 카메라에서 조명이 직접 보이는 경우만 예외다. 그 빛은 조명 샘플링이 센 적이 없다.

::::

:::: step pdf 확률 밀도 바꿔 적기

## 3. 넓이로 뽑고 방향으로 나눈다

경로 64개의 평균이다. 화면은 이미 깨끗하니 식을 보자.

조명 위의 점을 고르게 뽑으면 확률 밀도는 **넓이 기준**이다. 넓이가 $A$인 조명이면 어느 점이나 $1/A$다. 그런데 렌더링 방정식은 **방향**에 대한 적분이다. 넓이 기준의 확률 밀도를 방향 기준으로 바꿔야 나눌 수 있다.

$$p_\omega = p_A \cdot \frac{r^2}{\cos\theta_l} = \frac{r^2}{A \cos\theta_l}$$

$r$은 표면의 점에서 조명 위의 점까지의 거리이고, $\theta_l$은 조명의 법선과 광선 사이의 각이다. 이 식은 "같은 넓이의 조각이 방향으로는 얼마나 넓게 보이는가"를 말한다.

- **멀수록** 같은 넓이가 좁은 방향 범위에 몰린다. 그래서 방향 기준 확률 밀도가 $r^2$만큼 커진다.
- **비스듬히 볼수록** 조명이 납작하게 보여서 역시 좁은 범위에 몰린다. $\cos\theta_l$로 나누는 이유다.

이것을 어림식에 넣으면 조명 샘플링의 표본 하나가 가져오는 값이 나온다.

$$\text{BSDF} \times \cos\theta \times L_e \times \frac{A \cos\theta_l}{r^2}$$

조명이 멀면 어두워지고(거리의 제곱에 반비례), 비스듬하면 어두워진다. 익숙한 조명 공식이 확률 밀도를 바꿔 적는 과정에서 그대로 나온다.

::::

:::: step glossy 조명 샘플링이 지는 경우

## 4. 반짝이는 판 앞에서는 진다

조명을 크게 키우고, 비스듬히 누운 판을 거울에 가깝게 만들었다. 방법은 여전히 조명 샘플링이고 경로는 16개다. **판 위가 엉망이다.**

판은 반짝이는 표면이다. 들어온 빛을 거울 반사 방향 근처의 좁은 범위로만 반사한다. 판 위의 한 점에서 보면, 큰 조명 가운데 실제로 카메라 쪽으로 반사되는 부분은 **아주 작은 한 조각**뿐이다.

조명 샘플링은 그 사실을 모른다. 조명 전체에서 고르게 점을 뽑는다. 대부분의 표본은 BSDF 값이 0에 가까운 방향이라 아무것도 가져오지 못하고, 가끔 그 작은 조각에 걸린 표본이 큰 값을 가져온다. 1단계에서 본 것과 같은 문제가 방향만 바뀌어 다시 나타났다.

::: try
판의 광택: [[무광|gloss=2]] [[조금|gloss=6]] [[많이|gloss=10]] [[거울|gloss=12]]
:::

광택을 낮추면 판의 노이즈가 사라진다. 반사가 넓게 퍼지는 표면에서는 조명의 어느 점을 뽑아도 쓸모가 있기 때문이다.

::::

:::: step compare 반대의 경우

## 5. 반대로 뽑으면 반대로 진다

같은 장면에서 방법만 되돌렸다. 조명을 겨냥하지 않고, 표면의 반사 특성에 맞춰 방향을 뽑은 뒤 조명에 닿기를 기다린다. 이 방법을 **BSDF 샘플링**이라고 한다.

이번에는 **판이 깨끗하다.** 판에서는 거울 반사 방향 근처만 뽑으니 표본이 전부 쓸모 있는 방향으로 가고, 조명이 커서 잘 닿는다. 대신 벽과 구가 다시 거칠어졌다.

::: try
[[BSDF 샘플링|method=0]] [[조명 샘플링|method=1]]
:::

두 방법은 서로 다른 것을 따라간다.

| 방법 | 따라가는 것 | 잘하는 곳 | 못하는 곳 |
| --- | --- | --- | --- |
| BSDF 샘플링 | 표면이 반사하는 방향 | 반짝이는 표면과 큰 조명 | 무광 표면과 작은 조명 |
| 조명 샘플링 | 빛이 오는 방향 | 무광 표면과 작은 조명 | 반짝이는 표면과 큰 조명 |

적분하려는 값은 **BSDF와 들어오는 빛의 곱**이다. 한 방법은 앞의 것만, 다른 방법은 뒤의 것만 닮았다. 곱에서 어느 쪽이 더 뾰족한가에 따라 승패가 갈린다.

::: try
조명 크기: [[작게|light=0.3]] [[보통|light=0.8]] [[크게|light=1.6]]
:::

장면 하나에 두 상황이 함께 있으므로, 한 방법만으로는 어딘가가 반드시 거칠다. 이 장면은 Veach가 이 문제를 보이려고 만든 유명한 그림을 본뜬 것이다. 그 그림에는 광택이 서로 다른 판 네 장과 크기가 서로 다른 조명 네 개가 있다.

::::

:::: step mis 둘을 섞는다

## 6. 다중 중요도 샘플링

두 방법을 **둘 다** 쓰고 결과를 섞었다. 벽도 판도 깨끗하다.

단순히 둘을 더하면 빛을 두 번 세게 된다. 반씩 평균 내면 두 번 세지는 않지만, 한쪽의 큰 노이즈가 절반 그대로 남는다. 필요한 것은 **표본마다, 그 표본을 잘 뽑는 방법 쪽에 큰 가중치를 주는 것**이다.

어떤 방향을 조명 샘플링이 뽑을 확률 밀도를 $p_l$, BSDF 샘플링이 뽑을 확률 밀도를 $p_b$라고 하자. 조명 샘플링으로 뽑은 표본에는 다음 가중치를 곱한다.

$$w_l = \frac{p_l}{p_l + p_b}$$

BSDF 샘플링으로 뽑은 표본에는 $p_b$를 분자에 둔 가중치를 곱한다. 이것이 **균형 휴리스틱**(balance heuristic)이고, 다중 중요도 샘플링은 Veach와 Guibas가 1995년에 내놓았다. 두 가중치를 더하면 항상 1이라서 빛을 두 번 세지 않는다.

가중치가 하는 일은 이렇다. 반짝이는 판 위에서 조명 샘플링이 운 좋게 반사 방향을 뽑았다고 하자. 그 방향은 BSDF 샘플링이 훨씬 자주 뽑는 방향이라 $p_b$가 아주 크다. 그러면 $w_l$이 0에 가까워져서, 튀는 값이 눌린다. 그 방향의 빛은 BSDF 샘플링 쪽 표본이 가져온다.

실제로는 확률 밀도를 제곱해서 쓰는 **파워 휴리스틱**을 더 많이 쓴다. 이 예제도 그렇다.

$$w_l = \frac{p_l^2}{p_l^2 + p_b^2}$$

잘 뽑는 쪽에 가중치를 더 몰아준다. 한쪽 방법이 확실히 나은 상황에서 노이즈가 조금 더 준다. 제곱이라는 숫자는 유도된 것이 아니다. Veach가 여러 값을 써 보고 2가 적당하다고 한 경험적인 선택이다.

::: note
균형 휴리스틱이 "최적"이라는 말을 자주 보는데 정확하지 않다. 증명된 것은, 같은 표본들을 다른 어떤 가중치로 섞어도 균형 휴리스틱보다 분산을 일정한 양 넘게 줄일 수는 없다는 것이다. 즉 가장 좋다는 것이 아니라 **가장 좋은 것과 크게 차이 나지 않는다**는 보장이다. 그리고 한 방법이 이미 아주 잘 맞는 상황에서는 MIS가 분산을 조금 늘릴 수도 있다.
:::

::: try
[[BSDF 샘플링|method=0]] [[조명 샘플링|method=1]] [[MIS|method=2]]
:::

구현에서 바뀌는 것은 두 군데다.

```
조명 샘플링으로 뽑은 표본:
    가중치 = w(조명 샘플링이 이 방향을 뽑을 확률, BSDF 샘플링이 이 방향을 뽑을 확률)
    빛 += 통과율 × BSDF × cosθ × 조명의 밝기 / 조명 샘플링 확률 × 가중치

BSDF 샘플링으로 이어 간 광선이 조명에 닿았을 때:
    가중치 = w(BSDF 샘플링이 이 방향을 뽑은 확률, 조명 샘플링이 이 방향을 뽑을 확률)
    빛 += 통과율 × 조명의 밝기 × 가중치
```

두 번째가 2단계와 다른 점이다. 조명 샘플링만 쓸 때는 우연히 닿은 빛을 버렸지만, 이제는 가중치를 곱해서 더한다. 그러려면 **실제로 쓰지 않은 쪽 방법이 같은 방향을 뽑았을 확률**을 계산할 수 있어야 한다.

::::

:::: step weights 누가 가져왔는가

## 7. 누가 빛을 가져왔는가

같은 그림을 다르게 칠했다. **조명 샘플링이 가져온 빛은 초록, BSDF 샘플링이 가져온 빛은 빨강**이다. 둘이 비슷하게 나눠 가진 곳은 노랗다.

벽과 구와 바닥은 초록이다. 무광 표면에서는 조명 샘플링이 일을 한다. 판 위에서 조명이 비치는 자리는 붉다. 거기서는 BSDF 샘플링이 일을 한다. 누가 맡을지를 사람이 정해 준 것이 아니다. 가중치가 표본마다 알아서 나눈 결과다.

::: try
판의 광택: [[무광|gloss=2]] [[조금|gloss=6]] [[많이|gloss=8]] [[거울|gloss=12]]
:::

광택을 낮추면 판이 초록으로 바뀌고, 높이면 붉어진다.

::: try
조명 크기: [[작게|light=0.3]] [[보통|light=0.8]] [[크게|light=1.6]]
:::

조명을 작게 하면 붉은 자리가 줄어든다. 작은 조명은 BSDF 샘플링으로도 닿기 어려워서 조명 샘플링의 몫이 커진다.

::::

:::: step free 직접 만져 보기

## 8. 직접 만져 보기

화면 왼쪽 위의 "파라미터"를 열면 모든 값을 직접 바꿀 수 있다.

- **방법**을 바꿔 가며 오래 두면 세 방법이 같은 그림으로 간다. 달라지는 것은 거기까지 가는 속도다.
- **판의 광택**과 **조명 크기**를 양 끝으로 보내면 각 방법이 가장 힘들어하는 상황이 된다.
- **보기**를 1로 두면 7단계의 색 표시가 된다.

::: try
[[BSDF 샘플링|method=0]] [[조명 샘플링|method=1]] [[MIS|method=2]] [[색으로 보기|view=1]] [[보통 보기|view=0]]
:::

::::

## 정리

| 개념 | 한 줄 |
| --- | --- |
| 중요도 샘플링 | 값이 큰 곳을 자주 뽑고 그만큼 확률 밀도로 나눈다. 평균은 그대로, 흩어짐이 준다 |
| 조명 샘플링 | 조명 위의 점을 뽑아 그림자 광선을 쏜다. 넓이 기준 확률 밀도를 방향 기준으로 바꿔 나눈다 |
| BSDF 샘플링 | 표면이 반사하는 방향을 따라 뽑는다 |
| MIS | 두 방법을 다 쓰고, 표본마다 그 표본을 잘 뽑는 방법에 큰 가중치를 준다. 가중치의 합은 1 |

## 주의할 점과 한계

- **반짝이는 판의 반사 모델.** 판은 거울 반사 방향을 중심으로 $\cos^n$ 꼴로 퍼지는 퐁(Phong) 반사를 쓴다 (Lafortune & Willems 1994의 정규화된 형태). 지수 $n$이 클수록 거울에 가깝다. 식이 단순해서 골랐을 뿐이고, 요즘 렌더러는 미세면 모델을 쓴다. 이 모델은 빛이 수직으로 들어올 때만 반사율이 정해 준 값이 되고, 비스듬히 들어오면 그보다 낮아진다. 표면 아래로 향하는 방향도 뽑히는데 그런 표본은 버린다.
- **조명이 하나다.** 조명이 여럿이면 어느 조명을 겨냥할지도 뽑아야 한다. 수천 개가 되면 그 선택 자체가 문제가 된다.
- **조명 가까이의 벽.** 조명 샘플링은 조명 바로 옆의 표면에서 값이 튄다. 거리 $r$이 0에 가까워지면 표본의 값이 한없이 커지기 때문이다. MIS는 이 경우도 눌러 준다.
- **가중치는 공짜가 아니다.** MIS는 표면마다 그림자 광선을 하나 더 쏘고 확률 밀도를 두 번씩 계산한다. 노이즈만이 아니라 걸린 시간까지 함께 봐야 공정한 비교다. 그래서 방법의 좋고 나쁨은 분산과 시간을 곱한 값의 역수인 **효율**로 견준다.
- **표본을 고르게 뿌리는 것은 다른 이야기다.** 이 장은 확률 밀도의 모양을 바꿨다. 표본끼리 뭉치지 않게 구역을 나눠 뿌리는 층화 샘플링은 그와 별개의 방법이고 함께 쓸 수 있다. 저불일치 수열을 다루는 다음 장으로 이어진다.

## 이 예제의 구현

뼈대는 앞 장의 패스 트레이서와 같다. 누적 텍스처 두 장을 번갈아 쓰며 평균을 낸다. 달라진 것은 경로를 따라가는 함수 안에 조명 샘플링과 가중치 계산이 들어간 것이다.

```
{{shader}}
```

## 더 나아가기

여기서 갈 수 있는 방향은 네 가지다. 첫째는 **조명이 많을 때**로, 수천 개의 조명 가운데 어느 것을 겨냥할지를 트리로 고른다. 둘째는 **곱 전체를 닮게 뽑기**로, 후보를 여럿 뽑아 그중에서 다시 고르는 재표본 중요도 샘플링과 그것을 실시간에 쓰는 ReSTIR이다. 셋째는 **간접광도 겨냥하기**로, 빛이 어디서 오는지를 그리면서 배워 가는 경로 유도(path guiding)다. 넷째는 **더 나은 가중치**로, 균형 휴리스틱을 넘어서는 최근 연구들이다.

::: silent
**1차 출처**

- [Veach & Guibas — Optimally Combining Sampling Techniques for Monte Carlo Rendering (SIGGRAPH 1995)](https://www.cs.jhu.edu/~misha/ReadingSeminar/Papers/Veach95.pdf): 다중 중요도 샘플링 논문. 열 쪽이고 원래 그림이 실려 있다. [프로젝트 페이지](https://graphics.stanford.edu/papers/combine/)
- [Eric Veach 박사 논문 9장 (1997)](https://graphics.stanford.edu/courses/cs348b-03/papers/veach-chapter9.pdf): 같은 내용을 증명과 함께
- [Lafortune & Willems — Using the Modified Phong Reflectance Model for Physically Based Rendering (1994)](https://graphics.cs.kuleuven.be/publications/Phong/): 정규화된 퐁 반사와 그 샘플링의 짧은 유도

**구현**

- [Physically Based Rendering 4판, 13.4 A Better Path Tracer](https://pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/A_Better_Path_Tracer): 조명 샘플링과 MIS, 러시안 룰렛을 갖춘 기준 구현. [소스](https://github.com/mmp/pbrt-v4/blob/master/src/pbrt/cpu/integrators.cpp)
- [Physically Based Rendering 4판, 2.2 Improving Efficiency](https://pbr-book.org/4ed/Monte_Carlo_Integration/Improving_Efficiency): 층화 샘플링, 중요도 샘플링, MIS, 러시안 룰렛을 한자리에서
- [Ray Tracing: The Rest of Your Life](https://raytracing.github.io/books/RayTracingTheRestOfYourLife.html): 그림자 광선을 따로 쏘지 않고 두 확률 밀도를 섞어 광선 하나를 뽑는 방식. 이 장과 견주어 읽을 만하다

**조명이 많을 때**

- [Physically Based Rendering 4판, 12.6 Light Sampling](https://pbr-book.org/4ed/Light_Sources/Light_Sampling): 조명을 고르는 여러 방법
- [Conty Estevez & Kulla — Importance Sampling of Many Lights with Adaptive Tree Splitting (2018)](https://fpsunflower.github.io/ckulla/data/many-lights-hpg2018.pdf): 조명을 BVH로 묶어 고른다

**곱 전체를 닮게 뽑기**

- [Talbot, Cline, Egbert — Importance Resampling for Global Illumination (2005)](https://diglib.eg.org/handle/10.2312/EGWR.EGSR05.139-146): 재표본 중요도 샘플링
- [Bitterli 외 — ReSTIR (SIGGRAPH 2020)](https://benedikt-bitterli.me/restir/): 이웃 픽셀과 이전 프레임의 표본을 다시 쓴다
- [Wyman 외 — A Gentle Introduction to ReSTIR (SIGGRAPH 2023 강의)](https://intro-to-restir.cwyman.org/): 저자들이 논문보다 먼저 읽기를 권하는 강의 노트

**간접광 겨냥하기**

- [Müller, Gross, Novák — Practical Path Guiding for Efficient Light-Transport Simulation (2017)](https://tom94.net/data/publications/mueller17practical/mueller17practical.pdf): 들어오는 빛의 분포를 그리면서 배운다
- [Vorba 외 — Path Guiding in Production (SIGGRAPH 2019 강의)](https://cgg.mff.cuni.cz/~jaroslav/papers/2019-path-guiding-course/index.htm): 제작 현장에서의 경로 유도

**더 나은 가중치**

- [Kondapaneni 외 — Optimal Multiple Importance Sampling (SIGGRAPH 2019)](https://cgg.mff.cuni.cz/~ivo/papers/2019-optmis/index.htm): 음수 가중치를 허용하면 균형 휴리스틱을 넘을 수 있다
- [Karlík 외 — MIS Compensation (SIGGRAPH Asia 2019)](https://cgg.mff.cuni.cz/~jaroslav/papers/2019-mis-compensation/index.html): 가중치가 아니라 뽑는 확률 밀도 쪽을 고친다
- [Grittmann 외 — Variance-Aware Multiple Importance Sampling (2019)](https://cgg.mff.cuni.cz/~jaroslav/papers/2019-variance-aware-mis/index.html): 휴리스틱이 방법의 질을 잘못 판단하는 경우를 고친다
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. Coveyou 등의 1967년 논문은 직접 읽지 못해 *Physically Based Rendering*의 인용으로 확인했다. 조명 샘플링의 표본이 가져오는 값과 퐁 반사의 가중치는 출처의 식에서 직접 계산한 것이다.

::: silent
- [Physically Based Rendering 4판, 2.2 Improving Efficiency](https://pbr-book.org/4ed/Monte_Carlo_Integration/Improving_Efficiency): 닮은 확률 밀도가 분산을 줄인다는 것, 분산이 0이 되는 이상적인 경우, 어긋난 확률 밀도의 예제(5.4배), 가중치의 조건, MIS가 분산을 조금 늘릴 수 있다는 것, 층화 샘플링
- [Physically Based Rendering 4판, 2.1 Monte Carlo Basics](https://pbr-book.org/4ed/Monte_Carlo_Integration/Monte_Carlo_Basics): 효율의 정의
- [Physically Based Rendering 4판, 4.2 Working with Radiometric Integrals](https://pbr-book.org/4ed/Radiometry,_Spectra,_and_Color/Working_with_Radiometric_Integrals), [6.2 Spheres](https://pbr-book.org/4ed/Shapes/Spheres): 넓이와 방향 사이의 관계, 넓이 기준 확률 밀도를 방향 기준으로 바꾸는 코드
- [Physically Based Rendering 4판, 13.3 A Simple Path Tracer](https://pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/A_Simple_Path_Tracer): 그림자 광선, 같은 빛을 두 번 세지 않는 규칙
- [Physically Based Rendering 4판, 13.4 A Better Path Tracer](https://pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/A_Better_Path_Tracer): 경로 추적에 MIS를 넣는 두 군데, 파워 휴리스틱 사용
- [Physically Based Rendering 4판, 13장 Further Reading](https://pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/Further_Reading): 다음 사건 추정의 유래 (Coveyou, Cain, Yost 1967)
- [Eric Veach 박사 논문 (1997)](https://graphics.stanford.edu/papers/veach_thesis/thesis.pdf): 두 방법이 각각 실패하는 이유(9.1절), 균형 휴리스틱과 그 보장(정리 9.2), 파워 휴리스틱과 지수 2가 경험적 선택이라는 것(9.2.3절)
- [Veach & Guibas (1995)](https://www.cs.jhu.edu/~misha/ReadingSeminar/Papers/Veach95.pdf): 판과 조명 그림, 파워 휴리스틱이 전반적으로 가장 좋았다는 결과
- [Ray Tracing: The Rest of Your Life](https://raytracing.github.io/books/RayTracingTheRestOfYourLife.html): 조명을 겨냥할 때의 확률 밀도 식
- [Lafortune & Willems (1994)](https://graphics.cs.kuleuven.be/publications/Phong/): 퐁 반사의 정규화 상수, 샘플링 확률 밀도, 방향 만드는 식, 수직 입사에서만 반사율이 최대라는 것
:::
