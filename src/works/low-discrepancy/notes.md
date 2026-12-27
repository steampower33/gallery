<!-- 저불일치 수열과 블루 노이즈 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자 두 곳에는 bluenoise.ts 와 sample.wgsl 전체가 들어간다 (index.ts 가 처음 나오는 것을 바꾸므로 여기에 그 이름을 적지 않는다). -->

::: lead
[앞 장](#/works/importance-sampling)은 표본을 **어떤 확률로** 뽑을지를 바꿔서 노이즈를 줄였다. 이 장은 같은 확률 안에서 표본을 **서로 어떻게 떨어뜨려 놓을지**를 다룬다. 무작위로 뽑은 점은 생각보다 고르지 않다. 고르게 퍼진 점을 만드는 방법들과, 남은 노이즈를 눈에 덜 거슬리게 흩는 블루 노이즈까지 간다.
:::

:::: step random 무작위 점

## 1. 무작위 점은 뭉친다

정사각형 안에 무작위로 뽑은 점 64개다. 점이 서너 개씩 붙어 있는 곳이 있고, 휑하게 빈 곳이 있다.

무작위라는 것은 각 점이 **다른 점이 어디 있는지 모른 채** 자리를 고른다는 뜻이다. 그러니 우연히 겹치는 것을 막을 방법이 없다. "무작위"와 "고르다"는 다른 말이다.

몬테카를로 적분에서 이것은 낭비다. 붙어 있는 두 점은 거의 같은 값을 재므로 표본 둘이 하나 몫밖에 못 한다. 빈 곳에 있는 값은 아무도 재지 않는다. 앞 장들에서 본 노이즈의 일부는 이 뭉침에서 온다.

::: try
점의 수: [[16|count=4]] [[64|count=6]] [[256|count=8]]
:::

::::

:::: step stratified 칸마다 하나

## 2. 칸마다 하나씩

정사각형을 8×8 격자로 나누고 **칸마다 점을 하나씩** 놓았다. 칸 안에서의 자리는 무작위다. 빈 곳이 사라졌다.

이 방법을 층화 샘플링(stratified sampling), 또는 흔들린 격자(jittered grid)라고 한다. 어느 칸에나 점이 정확히 하나 있으니 크게 빈 곳이 생길 수 없다. 칸 안에서는 여전히 무작위라서, 이웃한 두 칸의 점이 경계 근처에서 붙는 일은 남아 있다.

약점은 두 가지다.

- **점의 수를 미리 정해야 한다.** 격자를 짜려면 몇 칸으로 나눌지 알아야 한다. 64개를 뽑은 뒤에 "몇 개만 더"가 안 된다.
- **차원이 늘면 감당이 안 된다.** 2차원에서 한 축을 8칸으로 나누면 64칸이지만, 경로 하나에 필요한 난수는 수십 개다. 10차원을 축마다 8칸으로 나누면 칸이 10억 개가 넘는다.

::: try
[[무작위|pattern=0]] [[칸마다 하나|pattern=1]]
:::

::::

:::: step halton 저불일치 수열

## 3. 숫자를 뒤집어 만든 점: Halton

이번 점들은 난수를 하나도 쓰지 않았다. 그런데도 고르게 퍼져 있다.

만드는 법은 숫자 놀이다. 번호를 **2진법으로 적고, 소수점을 기준으로 뒤집는다.**

| 번호 | 2진법 | 뒤집으면 | 값 |
| --- | --- | --- | --- |
| 1 | 1 | 0.1 | 0.5 |
| 2 | 10 | 0.01 | 0.25 |
| 3 | 11 | 0.11 | 0.75 |
| 4 | 100 | 0.001 | 0.125 |
| 5 | 101 | 0.101 | 0.625 |
| 6 | 110 | 0.011 | 0.375 |

값이 놓이는 순서를 보면 규칙이 보인다. 먼저 한가운데, 다음에는 남은 두 구간의 가운데, 그다음에는 네 구간의 가운데. **가장 넓게 빈 곳을 차례로 채워 간다.** 이 1차원 수열을 van der Corput 수열이라고 한다 (1935).

2차원 점을 만들려면 x는 2진법으로, y는 3진법으로 뒤집는다. 서로 다른 소수를 밑으로 쓰면 두 축이 엇박자로 채워져서 평면 전체가 고르게 덮인다. 이것이 **Halton 수열**이다 (1960).

::: try
점의 수: [[4|count=2]] [[16|count=4]] [[64|count=6]] [[256|count=8]]
:::

점의 수를 바꿔 보면 격자와의 차이가 보인다. **앞에서부터 몇 개를 끊어도 고르다.** 16개일 때의 점은 64개일 때의 처음 16개와 같다. 그래서 그리는 도중에 표본을 얼마든지 더할 수 있다.

점이 얼마나 고른지를 재는 척도가 **불일치**(discrepancy)다. 정사각형 안에 아무 상자나 그렸을 때, 상자에 든 점의 비율이 상자의 넓이와 얼마나 어긋나는지를 본다. 어긋남이 작게 유지되는 수열을 **저불일치 수열**이라고 하고, 이런 점으로 하는 적분을 준 몬테카를로(quasi-Monte Carlo)라고 부른다.

적분의 오차는 "함수가 얼마나 출렁이는가"와 "점의 불일치"의 곱을 넘지 않는다 (Koksma–Hlawka 부등식). 그리고 저불일치 수열의 불일치는 점의 수 $N$에 대해 대략 $1/N$로 준다. 무작위 표본의 오차가 $1/\sqrt{N}$로 주는 것보다 빠르다.

::: warn
이 보장을 렌더링에 그대로 가져올 수는 없다. 부등식은 함수가 매끄러울 때만 쓸모가 있는데, 렌더링의 함수는 물체의 가장자리마다 값이 뚝 끊긴다. 그러면 "출렁임"이 무한대가 되어 부등식이 아무 말도 하지 않는다. 또 차원이 높으면 $N$이 터무니없이 커야 보장이 의미를 갖는다. 그런데도 실제로는 적은 표본에서도 잘 듣는 경우가 많다. 이론이 보장해서가 아니라 써 보니 좋아서 쓰는 쪽에 가깝다.
:::

::::

:::: step r2 더하기만으로

## 4. 더하기만으로 만든 점: R2

더 단순한 방법도 있다. **정해진 수를 계속 더하고 소수 부분만 남긴다.**

$$x_n = \left(0.5 + n\,\alpha\right) \bmod 1$$

이런 수열은 오래전부터 알려져 있고 Kronecker 수열, 또는 덧셈 점화 수열이라고 부른다. 1차원에서는 $\alpha$를 황금비의 역수(약 0.618)로 잡는 것이 가장 고르다고 알려져 있다. 2차원에서는 황금비 자리에 다른 수가 들어간다.

$$g = 1.3247\ldots \quad (g^3 = g + 1), \qquad \alpha = \left(\frac{1}{g},\ \frac{1}{g^2}\right) \approx (0.7549,\ 0.5698)$$

이 수열을 R2라고 부른다. Martin Roberts가 2018년 블로그 글에서 내놓았다. 곱셈 한 번과 소수 부분 떼기 한 번이면 점 하나가 나오므로 셰이더에서 쓰기 좋다.

::: note
R2가 2차원에서 가장 고르다는 것은 **증명된 사실이 아니다.** 근거는 점을 찍어 본 그림과 수치 실험이고, 논문이 아니라 블로그 글이다. 증명이 있는 것은 1차원의 황금비뿐이다. 식의 0.5도 저자가 "조금 나을지도 모른다"고 한 값이다.
:::

::: try
[[무작위|pattern=0]] [[칸마다 하나|pattern=1]] [[Halton|pattern=2]] [[R2|pattern=3]]
:::

네 가지를 바꿔 가며 보면 점이 "고르다"는 것이 무엇인지 눈에 들어온다.

::::

:::: step shadow 그림자에서

## 5. 그림자에서의 차이

점을 실제로 써 보자. 넓은 조명이 만드는 **부드러운 그림자**다. 그림자 가장자리의 흐릿한 띠는 조명의 일부만 보이는 자리다. 그 밝기는 "조명 넓이 가운데 몇 퍼센트가 보이는가"이고, 조명의 넓이에 대한 적분이다.

픽셀마다 조명 위의 점 16개를 골라 그림자 광선을 쏘았다. 조명 위의 어느 자리를 고를지를 정사각형 안의 점들이 정한다. 지금은 무작위 점이다. 그림자 가장자리가 거칠다.

::: try
[[무작위|pattern=0]] [[칸마다 하나|pattern=1]] [[Halton|pattern=2]] [[R2|pattern=3]]
:::

고른 점으로 바꾸면 **같은 16개로** 가장자리가 훨씬 매끄러워진다. 광선의 수는 그대로다. 달라진 것은 16개가 조명을 빈틈없이 덮는다는 것뿐이다.

::: try
표본 수: [[1|count=0]] [[4|count=2]] [[16|count=4]] [[64|count=6]]
:::

::::

:::: step same 같은 점을 쓰면

## 6. 모든 픽셀이 같은 점을 쓰면

방금까지는 픽셀마다 점들을 조금씩 다르게 밀어서 썼다. 그것을 껐다. 이제 **모든 픽셀이 똑같은 점 16개**를 쓴다. 노이즈는 사라졌는데 그림자 가장자리에 **계단 같은 띠**가 생겼다.

난수가 없으니 이웃 픽셀은 같은 조명 위치 16곳을 본다. 오차도 이웃끼리 같다. 그래서 오차가 흩어지지 않고 줄무늬로 모인다. 눈은 흩어진 잡음보다 줄무늬를 훨씬 잘 알아본다.

::: try
픽셀마다 어긋남: [[없음|offset=0]] [[백색 잡음|offset=1]]
:::

해결은 **픽셀마다 점 전체를 무작위로 한 번 밀어 주는 것**이다. 점들 사이의 간격은 그대로 두고 판 전체를 옮긴다. 정사각형 밖으로 나간 점은 반대쪽으로 들어온다. 픽셀마다 보는 자리가 달라져서 줄무늬가 잡음으로 바뀐다. 이 방법을 Cranley–Patterson 회전이라고 한다 (1976). 공짜는 아니다. 이렇게 밀면 저불일치 수열의 고른 성질이 조금 상한다는 것이 알려져 있다.

여기서 질문이 하나 남는다. 픽셀마다 미는 양을 **어떻게 정할 것인가.**

::::

:::: step noise 두 가지 잡음

## 7. 백색 잡음과 블루 노이즈

화면을 둘로 나눴다. **왼쪽은 백색 잡음**이다. 칸마다 독립된 난수다. **오른쪽은 블루 노이즈**다. 두 쪽 모두 0에서 1 사이의 값이 같은 비율로 들어 있다. 평균도 같고 값의 분포도 같다. 다른 것은 **배치**다.

왼쪽에는 밝은 칸끼리, 어두운 칸끼리 뭉친 얼룩이 보인다. 1단계에서 본 무작위 점의 뭉침과 같은 현상이다. 오른쪽에는 얼룩이 없다. 밝은 칸 옆에는 어두운 칸이 오도록, **비슷한 값끼리 서로 멀리 떨어지게** 배치했기 때문이다.

이름은 빛에 빗댄 것이고, 인쇄용 망점을 연구하던 Ulichney가 1988년에 붙였다. 잡음을 느리게 변하는 성분(저주파)과 빠르게 변하는 성분(고주파)으로 나눠 보면, 백색 잡음은 모든 성분이 고르게 섞여 있다. 모든 색이 섞인 흰빛과 같다. 블루 노이즈는 느리게 변하는 성분이 거의 없고 빠르게 변하는 성분만 있다. 파장이 짧은 푸른빛에 해당한다. 엄밀한 정의는 따로 있지만, 그래픽스에서는 "저주파 성분이 거의 없고 방향에 따른 치우침이 없는 잡음"이라는 느슨한 뜻으로 쓴다.

느리게 변하는 성분이 얼룩으로 보이는 부분이다. 사람의 눈은 보이는 것을 조금 흐리게 받아들여서, 빠르게 변하는 성분은 잘 알아보지 못한다. 그래서 블루 노이즈는 멀리서 보면 고른 회색으로 보인다. 화면에서 조금 떨어져서 두 쪽을 견주어 보면 차이가 뚜렷하다.

이 텍스처는 void-and-cluster라는 방법으로 만든다 (Ulichney 1993). 점들이 놓인 판에서 **가장 뭉친 자리**의 점을 빼서 **가장 빈 자리**로 옮기기를 되풀이해 고르게 편 다음, 같은 기준으로 칸마다 순위를 매긴다.

::::

:::: step blue 같은 오차, 다른 배치

## 8. 오차를 블루 노이즈로 흩는다

다시 그림자다. 이번에는 표본이 픽셀당 **2개뿐**이다. 실시간 렌더링에서 쓸 수 있는 현실적인 수다. 픽셀마다 미는 양은 백색 잡음에서 가져왔다. 그림자 가장자리가 지저분하다.

::: try
픽셀마다 어긋남: [[백색 잡음|offset=1]] [[블루 노이즈|offset=2]]
:::

블루 노이즈로 바꾸면 같은 자리가 **고운 모래처럼** 보인다. 표본 수는 그대로 2개다.

중요한 점이 있다. **픽셀 하나하나의 오차는 줄지 않았다.** 각 픽셀은 여전히 표본 2개로 어림한 값이고 틀린 정도는 전과 같다. 이 방법을 렌더링에 처음 쓴 Georgiev와 Fajardo(2016)도 "오차의 양은 같고 분포만 다르다"고 분명히 적었다. 달라진 것은 틀린 값들의 **배치**다. 백색 잡음에서는 비슷하게 틀린 픽셀이 뭉쳐서 얼룩이 되고, 블루 노이즈에서는 이웃 픽셀이 서로 반대쪽으로 틀려서 조금만 떨어져 보면 상쇄된다.

이 성질은 눈에만 좋은 것이 아니다. 화면을 살짝 흐리게 하는 필터를 거치면, 이웃끼리 반대로 틀린 값은 평균에서 사라진다. 백색 잡음은 흐리게 해도 얼룩이 남는다. 다만 "디노이저가 항상 더 잘 처리한다"고까지 말할 수는 없다. 이웃 픽셀의 오차가 서로 무관하다고 가정하고 만든 디노이저는 블루 노이즈 화면을 지나치게 뭉갤 수 있다는 지적이 있다. 디노이징은 다음 장의 주제다.

::: try
표본 수: [[1|count=0]] [[2|count=1]] [[4|count=2]] [[16|count=4]]
:::

표본 수를 올리면 두 방식의 차이가 줄어든다. 블루 노이즈가 값을 하는 것은 표본이 아주 적을 때다. 이 한계는 이 예제만의 것이 아니고 방법 자체의 것이다.

::::

:::: step free 직접 만져 보기

## 9. 직접 만져 보기

화면 왼쪽 위의 "파라미터"를 열면 모든 값을 직접 바꿀 수 있다. 장면을 끌면 카메라가 돈다.

- **보기**를 바꾸면 점 분포, 그림자 장면, 잡음 텍스처를 오갈 수 있다.
- **조명 크기**를 키우면 그림자의 흐릿한 띠가 넓어지고 노이즈가 눈에 잘 띈다.
- **표본 수**를 1로 두고 방법들을 바꿔 보면 차이가 가장 크게 드러난다.

::: try
[[점 분포|view=0]] [[그림자|view=1]] [[잡음 텍스처|view=2]]
:::

::::

## 정리

| 방법 | 만드는 법 | 좋은 점 | 약한 점 |
| --- | --- | --- | --- |
| 무작위 | 독립된 난수 | 간단하고 차원에 제한이 없다 | 뭉친다 |
| 칸마다 하나 | 격자로 나누고 칸 안에서 무작위 | 빈 곳이 없다 | 수를 미리 정해야 하고 차원이 늘면 못 쓴다 |
| Halton | 번호를 소수 진법으로 뒤집는다 | 앞에서부터 몇 개를 끊어도 고르다 | 차원이 높아지면 축 사이에 무늬가 생긴다 |
| R2 | 정해진 수를 계속 더한다 | 계산이 아주 싸다 | 고르다는 증명이 없다 |

| 픽셀마다 어긋남 | 결과 |
| --- | --- |
| 없음 | 노이즈 대신 줄무늬 |
| 백색 잡음 | 얼룩진 노이즈 |
| 블루 노이즈 | 고운 노이즈. 오차의 크기는 같고 배치가 다르다 |

## 주의할 점과 한계

- **이 장은 2차원만 다뤘다.** 조명 위의 자리는 숫자 두 개로 정해진다. 패스 트레이싱은 경로 하나에 숫자 수십 개가 필요하고, 그 모든 차원에서 고르게 퍼진 점을 만드는 것은 훨씬 어려운 문제다.
- **블루 노이즈 텍스처 하나로 두 값을 뽑는 것은 편법이다.** 이 예제는 같은 텍스처를 멀리 떨어진 자리에서 한 번 더 읽어 두 번째 값으로 쓴다. 두 값이 서로 무관하다는 보장은 없다.
- **화면이 멈춰 있다.** 프레임마다 다른 표본을 쓰고 시간에 걸쳐 누적하면 더 좋아지는데, 그때는 시간 방향으로도 잡음이 고르게 바뀌어야 한다. 흔히 쓰는 요령은 프레임마다 모든 픽셀에 황금비를 더하는 것이다. 시간 방향은 좋아지지만 공간 방향의 블루 노이즈 성질이 조금 상한다.
- **블루 노이즈 만드는 코드의 한 군데는 이 글의 판단이다.** 논문은 순위를 세 단계로 매기는데, 이 구현은 뒤의 두 단계를 하나로 합쳤다. 판의 가로세로가 이어져 있으면 두 단계의 기준이 같은 칸을 고른다는 계산에 따른 것이고, 논문에 그렇게 적혀 있지는 않다.
- **텍스처를 처음 만들 때 시간이 든다.** 64×64짜리를 장을 열 때 한 번 만든다. 실제로는 미리 만들어 둔 것을 파일로 불러 쓴다.

## 이 예제의 구현

블루 노이즈 텍스처는 CPU에서 만든다.

```
{{generator}}
```

표본 점을 만들고 화면을 그리는 것은 셰이더다.

```
{{shader}}
```

## 더 나아가기

이 장은 2차원 점과 정지 화면까지 다뤘다. 여기서 갈 수 있는 방향은 네 가지다. 첫째는 **높은 차원의 점**으로, Sobol' 수열과 그것을 뒤섞는 Owen 스크램블링이다. 요즘 렌더러의 기본이다. 둘째는 **수렴 속도와 블루 노이즈를 함께 얻기**로, 저불일치 수열을 쓰면서 화면에서는 오차가 블루 노이즈로 보이게 하는 방법들이다. 셋째는 **시간 방향**으로, 프레임이 바뀌어도 고르게 변하는 시공간 블루 노이즈다. 넷째는 **왜 좋아 보이는가**로, 사람의 시각 특성으로 오차를 재는 연구다.

::: silent
**이론과 기준 구현**

- [Physically Based Rendering 4판, 8.2 Sampling and Integration](https://pbr-book.org/4ed/Sampling_and_Reconstruction/Sampling_and_Integration): 주파수로 본 분산과 불일치를 한자리에서
- [Physically Based Rendering 4판, 8.6 Halton Sampler](https://pbr-book.org/4ed/Sampling_and_Reconstruction/Halton_Sampler): 숫자 뒤집기, 스크램블링, 동작하는 코드
- [Physically Based Rendering 4판, 8.7 Sobol' Samplers](https://pbr-book.org/4ed/Sampling_and_Reconstruction/Sobol_Samplers): Sobol' 수열과 Owen 스크램블링, 블루 노이즈로 흩는 기본 샘플러
- [Eric Veach 박사 논문 2.6절 (1997)](https://graphics.stanford.edu/papers/veach_thesis/thesis.pdf): 불일치 이론의 보장이 렌더링에서 왜 약한지를 가장 분명하게 적은 글
- [Burley — Practical Hash-based Owen Scrambling (JCGT 2020)](https://jcgt.org/published/0009/04/01/paper.pdf): Owen 스크램블링을 싸게 구현하는 법

**블루 노이즈 만들기**

- [Ulichney — The void-and-cluster method for dither array generation (1993)](http://cv.ulichney.com/papers/1993-void-cluster.pdf): 원 논문. 짧고 읽을 만하다
- [Christoph Peters — Free blue noise textures (2016)](https://momentsingraphics.de/BlueNoise.html): 바로 쓸 수 있는 CC0 텍스처와 생성 코드
- [Christoph Peters — The problem with 3D blue noise (2017)](https://momentsingraphics.de/3DBlueNoise.html): 3차원 텍스처가 좋은 2차원 텍스처의 묶음이 아닌 이유

**렌더링에서의 블루 노이즈**

- [Georgiev & Fajardo — Blue-noise Dithered Sampling (SIGGRAPH 2016)](https://www.iliyan.com/publications/DitheredSampling/DitheredSampling_Sig2016.pdf): 한 쪽짜리 글. 이 장 8단계의 출발점
- [Heitz 외 — A Low-Discrepancy Sampler that Distributes Monte Carlo Errors as a Blue Noise in Screen Space (2019)](https://perso.liris.cnrs.fr/david.coeurjolly/publication/heitz-19/heitz-19.pdf): 저불일치 수열의 수렴을 지키면서 오차를 블루 노이즈로
- [Heitz & Belcour — Distributing Monte Carlo Errors as a Blue Noise in Screen Space by Permuting Pixel Seeds Between Frames (2019)](https://belcour.github.io/blog/research/publication/2019/06/18/animation-bluenoise.html): 프레임 사이에서 픽셀의 난수 씨앗을 바꿔 치는 방법
- [Ahmed & Wonka — Screen-space blue-noise diffusion of Monte Carlo sampling error via hierarchical ordering of pixels (2020)](https://abdallagafar.com/publications/zsampler/): pbrt 기본 샘플러의 바탕
- [Wolfe 외 — Scalar Spatiotemporal Blue Noise Masks (2022)](https://arxiv.org/abs/2112.09629): 시간 방향으로도 블루 노이즈인 텍스처. 황금비 요령의 분석도 있다
- [Chizhov 외 — Perceptual Error Optimization for Monte Carlo Rendering (2022)](https://ar5iv.labs.arxiv.org/html/2012.02344): 블루 노이즈 오차가 왜 좋아 보이는지를 시각 특성으로 설명

**손으로 해 보는 글**

- [Martin Roberts — The Unreasonable Effectiveness of Quasirandom Sequences (2018, 보관본)](https://web.archive.org/web/20241231143848/https://extremelearning.com.au/unreasonable-effectiveness-of-quasirandom-sequences/): R2 수열. 원래 주소는 지금 열리지 않는다
- [Alan Wolfe — Using Blue Noise For Raytraced Soft Shadows (2020)](https://blog.demofox.org/2020/05/16/using-blue-noise-for-raytraced-soft-shadows/), [Animating Noise For Integration Over Time (2017)](https://blog.demofox.org/2017/10/31/animating-noise-for-integration-over-time/), [What the Heck is Blue Noise? (2018)](https://blog.demofox.org/2018/01/30/what-the-heck-is-blue-noise/): 코드와 실험으로 따라가는 글
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. 읽지 못한 것들이 있다. Ulichney의 1988년 논문은 글자가 없는 스캔본이라 본문을 확인하지 못했고, Cranley와 Patterson의 1976년 논문과 Halton의 1960년 논문도 직접 읽지 못해 다른 글의 인용과 위키백과로 연도를 확인했다. 그림자의 어림식은 출처의 두 식에서 직접 유도한 것이다.

::: silent
- [Physically Based Rendering 4판, 8.3 Stratified Sampler](https://pbr-book.org/4ed/Sampling_and_Reconstruction/Stratified_Sampler), [2.2 Improving Efficiency](https://pbr-book.org/4ed/Monte_Carlo_Integration/Improving_Efficiency): 무작위 표본이 뭉친다는 것, 칸마다 하나씩 뽑기, 차원이 늘 때의 문제
- [Physically Based Rendering 4판, 8.2 Sampling and Integration](https://pbr-book.org/4ed/Sampling_and_Reconstruction/Sampling_and_Integration): 불일치의 정의, 수열과 점 집합의 차이, 블루 노이즈 오차가 수치로는 더 작지 않을 수 있다는 것
- [Physically Based Rendering 4판, 8.6 Halton Sampler](https://pbr-book.org/4ed/Sampling_and_Reconstruction/Halton_Sampler): 숫자 뒤집기, 앞에서부터 끊어도 고르다는 것, 밑이 큰 차원에서 생기는 무늬
- [Eric Veach 박사 논문 2.6.4절](https://graphics.stanford.edu/papers/veach_thesis/thesis.pdf): Koksma–Hlawka 부등식, 저불일치 수열의 수렴 속도, 끊기는 함수에서 보장이 무너진다는 것
- [van der Corput sequence — Wikipedia](https://en.wikipedia.org/wiki/Van_der_Corput_sequence), [Halton sequence — Wikipedia](https://en.wikipedia.org/wiki/Halton_sequence), [Low-discrepancy sequence — Wikipedia](https://en.wikipedia.org/wiki/Low-discrepancy_sequence): 두 수열의 연도, 덧셈 점화 수열과 황금비
- [Martin Roberts (2018, 보관본)](https://web.archive.org/web/20241231143848/https://extremelearning.com.au/unreasonable-effectiveness-of-quasirandom-sequences/): R2의 식과 상수, 무엇이 증명되지 않았는지
- [Georgiev & Fajardo (2016)](https://www.iliyan.com/publications/DitheredSampling/DitheredSampling_Sig2016.pdf): 픽셀마다 점을 밀어 쓰는 것, 블루 노이즈 텍스처에서 미는 양을 가져오는 것, 오차의 양은 같다는 것
- [Heitz 외 (2019)](https://perso.liris.cnrs.fr/david.coeurjolly/publication/heitz-19/heitz-19.pdf): Cranley–Patterson 회전이라는 이름, 그 회전이 고른 성질을 해친다는 것, 표본이 많아지면 이점이 사라진다는 것
- [Ulichney (1993)](http://cv.ulichney.com/papers/1993-void-cluster.pdf): void-and-cluster의 절차, 가우시안의 폭 1.5, 가로세로를 이어 붙인 필터
- [Christoph Peters (2016)](https://momentsingraphics.de/BlueNoise.html), [(2017)](https://momentsingraphics.de/3DBlueNoise.html): 블루 노이즈의 성질, 이름의 유래, 눈이 화면을 조금 흐리게 본다는 설명, 같은 채널을 두 번 쓰지 말라는 경고
- [Wolfe 외 (2022)](https://arxiv.org/abs/2112.09629): 흐리게 했을 때 백색 잡음에는 얼룩이 남는다는 것, 황금비를 더하는 요령의 대가
- [Chizhov 외 (2022)](https://ar5iv.labs.arxiv.org/html/2012.02344): 디노이저가 블루 노이즈 화면을 지나치게 뭉갤 수 있다는 지적
- [Physically Based Rendering 4판, 4.2 Working with Radiometric Integrals](https://pbr-book.org/4ed/Radiometry,_Spectra,_and_Color/Working_with_Radiometric_Integrals): 조명의 넓이에 대한 적분
:::
