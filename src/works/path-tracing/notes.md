<!-- 패스 트레이싱 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 trace.wgsl 전체가 들어간다 (index.ts 가 처음 나오는 것을 바꾸므로 여기에 그 이름을 적지 않는다). -->

::: lead
[앞 장](#/works/ray-intersection)에서는 광선이 닿은 점이 조명을 직접 받는지만 계산했다. 실제 빛은 벽에 닿고 튕겨서 다른 곳을 다시 비춘다. 이 장은 그 튕겨 다니는 빛을 **무작위 경로의 평균**으로 계산하는 패스 트레이싱을 따라간다. 화면은 그리는 동안 계속 선명해진다. 화면 왼쪽 아래의 숫자가 지금까지 평균 낸 경로의 수다.
:::

:::: step direct 직접 조명만

## 1. 직접 조명만으로는 부족하다

방 하나에 구와 상자가 있고, 천장 가운데에 네모난 조명이 있다. 왼쪽 벽이 빨갛고 오른쪽 벽이 초록인 이 방은 렌더링 연구에서 시험용으로 널리 쓰는 Cornell box를 본뜬 것이다. 지금 화면은 **조명에서 곧바로 온 빛**만 계산한 것이다. 처음에는 화면이 거칠다가 잠시 두면 가라앉는다. 왜 그런지는 4단계에서 다룬다.

이상한 곳이 세 군데 있다.

- **천장이 새까맣다.** 조명이 천장에 붙어 있어서 천장은 조명을 마주 볼 수 없다.
- **그림자 안이 완전히 검다.** 조명이 보이지 않는 곳에는 빛이 전혀 없다고 계산한다.
- **구와 상자가 흰색 그대로다.** 바로 옆에 빨간 벽과 초록 벽이 있는데도 그 색이 묻어나지 않는다.

실제 방은 이렇지 않다. 조명이 직접 닿지 않는 천장도 보이고, 그림자 안도 어둡지만 보인다. 바닥과 벽에 닿은 빛이 **다시 튕겨서** 그곳을 비추기 때문이다.

::::

:::: step bounce 튕기는 빛

## 2. 빛은 여러 번 튕긴다

튕긴 빛까지 계산했다. 천장이 보이고, 그림자가 부드러워지고, 구의 왼쪽에는 붉은 기운이, 상자의 오른쪽에는 초록 기운이 돈다. 벽의 색이 옆 물체에 묻어나는 이 현상을 color bleeding이라고 한다.

::: try
빛이 표면에서 튕기는 최대 횟수: [[1|bounces=1]] [[2|bounces=2]] [[3|bounces=3]] [[5|bounces=5]] [[8|bounces=8]]
:::

1에서 2로 갈 때 변화가 가장 크다. 횟수를 늘릴수록 변화는 작아진다. 표면에 닿을 때마다 빛의 일부가 흡수되어, 여러 번 튕긴 빛일수록 약하기 때문이다.

조명에서 곧바로 온 빛을 **직접 조명**, 한 번 이상 튕겨서 온 빛을 **간접 조명**이라고 하고, 둘을 합친 것을 **전역 조명**(global illumination)이라고 한다.

::::

:::: step equation 렌더링 방정식

## 3. 렌더링 방정식

"튕긴 빛까지 계산한다"를 식으로 적은 것이 **렌더링 방정식**이다. 1986년에 Kajiya가, 그리고 같은 해에 Immel, Cohen, Greenberg가 내놓았다. 지금 흔히 쓰는 형태로 적으면, 표면의 한 점 $x$에서 방향 $\omega_o$로 나가는 빛은 다음과 같다.

$$L_o(x, \omega_o) = L_e(x, \omega_o) + \int_{\Omega} f_r(x, \omega_i, \omega_o)\, L_i(x, \omega_i)\, \cos\theta_i \, d\omega_i$$

기호가 많지만 말로 풀면 한 문장이다. **나가는 빛 = 스스로 내는 빛 + 모든 방향에서 들어온 빛 중 이쪽으로 반사되는 몫의 합.**

| 기호 | 뜻 |
| --- | --- |
| $L_o$ | 점 $x$에서 방향 $\omega_o$로 나가는 빛 |
| $L_e$ | 그 점이 스스로 내는 빛. 조명이 아니면 0 |
| $\int_\Omega \cdots d\omega_i$ | 표면 위쪽 반구의 모든 방향 $\omega_i$에 대해 더한다 |
| $L_i$ | 방향 $\omega_i$에서 들어오는 빛 |
| $f_r$ | BRDF. 들어온 빛 중 얼마가 $\omega_o$ 쪽으로 반사되는가 |
| $\cos\theta_i$ | 비스듬히 들어온 빛은 넓게 퍼져서 약해진다. $\theta_i$는 법선과 들어오는 방향 사이의 각 |

여기서 "빛"은 정확히는 **복사 휘도**(radiance)라는 양이다. 광선 하나를 따라 흐르는 빛의 세기라고 생각하면 된다. 빈 공간을 지나는 동안에는 광선을 따라 값이 변하지 않는다. 그래서 광선을 쏘아 계산하는 방식에 딱 맞는 양이다.

::: note
Kajiya의 논문에 실린 원래 식은 모양이 다르다. 방향이 아니라 장면의 모든 표면 위의 점에 대해 적분하고, 두 점이 서로 보이는지와 거리를 나타내는 항이 따로 있다. 위의 식은 같은 내용을 반구의 방향에 대한 적분으로 바꿔 쓴 것이다.
:::

이 식이 어려운 이유는 하나다. **들어오는 빛 $L_i$가 다른 점에서 나간 빛 $L_o$다.** 이 점으로 들어오는 빛을 알려면 그 빛을 보낸 점의 나가는 빛을 알아야 하고, 그 점도 또 다른 점들에서 빛을 받는다. 구하려는 값이 식의 안쪽에 다시 들어 있다.

이 방의 표면은 모두 **난반사**(Lambert)다. 들어온 빛을 모든 방향으로 고르게 흩는 표면이고, BRDF가 방향과 상관없는 상수다.

$$f_r = \frac{\text{반사율}}{\pi}$$

반사율은 표면의 색이다. 0과 1 사이의 값이고, 들어온 빛 중 흡수되지 않고 반사되는 비율이다. $\pi$로 나누는 것은 반구 전체로 흩어진 빛을 다 더한 값이 정확히 반사율이 되게 맞추는 것이다. 반구에서 $\cos\theta$를 적분하면 $\pi$가 나오기 때문이다.

::::

:::: step montecarlo 몬테카를로 적분

## 4. 적분을 주사위로 푼다

화면이 거칠어졌다. 지금은 픽셀마다 **경로를 딱 하나만** 계산한 것이다.

렌더링 방정식의 적분은 손으로 풀 수 없다. 모든 방향을 다 더해야 하는데 방향은 무한히 많고, 방향마다 들어오는 빛은 장면 전체에 달려 있다. 그래서 **무작위로 몇 개만 뽑아서 평균으로 어림한다.** 이것이 몬테카를로 적분이다.

$$\int f(x)\,dx \approx \frac{1}{N} \sum_{i=1}^{N} \frac{f(X_i)}{p(X_i)}$$

$X_i$는 무작위로 뽑은 표본이고, $p$는 그 표본이 뽑힐 **확률 밀도**다. 확률 밀도로 나누는 이유는 공평하게 하기 위해서다. 자주 뽑히는 곳의 값은 그만큼 여러 번 더해지므로, 뽑힐 확률만큼 낮춰서 더한다.

이 어림값은 표본을 늘릴수록 참값에 가까워진다. 값이 0이 아닌 곳을 뽑을 확률이 0만 아니면, 평균적으로는 표본이 하나여도 참값과 같다. 이런 어림을 **치우침이 없다**(unbiased)고 한다. 다만 하나로는 흩어짐이 크다. 그 흩어짐이 화면의 **노이즈**다.

::: try
픽셀당 경로 수: [[1|limit=0]] [[4|limit=2]] [[16|limit=4]] [[64|limit=6]] [[256|limit=8]] [[1024|limit=10]] [[계속|limit=13]]
:::

경로 하나짜리 화면은 밝은 점과 검은 점이 뒤섞여 있다. 어떤 픽셀의 경로는 운 좋게 조명에 닿았고, 옆 픽셀의 경로는 닿지 못했다.

::::

:::: step path 경로 하나

## 5. 경로 하나를 따라가기

이제 경로 16개의 평균이다. 경로 하나가 어떻게 만들어지는지 보자.

렌더링 방정식을 표본 하나로 어림하면, 반구에서 **방향을 하나만** 뽑아 그쪽에서 들어오는 빛만 본다. 그 방향으로 광선을 쏘면 다른 표면에 닿는다. 그 점에서 나오는 빛을 알려면 다시 렌더링 방정식이 필요하고, 거기서도 방향을 하나만 뽑는다. 이것을 반복하면 카메라에서 출발해 표면에서 표면으로 튕겨 가는 **경로 하나**가 된다.

```
빛 = 0
통과율 = 1                          // 지금까지 튕긴 표면들이 빛을 얼마나 통과시키는가
반복:
    광선이 닿은 점을 찾는다           // 앞 장의 교차 검사
    조명에 닿았으면:
        빛 += 통과율 × 조명의 밝기
        끝
    방향을 무작위로 하나 뽑는다
    통과율 ×= BRDF × cosθ / 그 방향을 뽑을 확률 밀도
    그 방향으로 새 광선을 쏜다
```

**통과율**이 핵심이다. 경로가 표면에 닿을 때마다 그 표면의 색이 곱해진다. 빨간 벽에 튕긴 경로는 통과율이 붉어지고, 그 뒤에 조명에 닿으면 붉은 빛을 가져온다. 구에 붉은 기운이 도는 이유가 이것이다.

재귀로 정의된 식인데 구현은 반복문 하나다. 방향을 하나씩만 뽑기 때문에 경로가 가지를 치지 않고 한 줄로 이어진다.

이 예제에서 경로가 빛을 가져오는 방법은 **우연히 조명에 닿는 것**뿐이다. 최대 횟수 안에 조명에 닿지 못한 경로는 0을 가져온다. 원리를 보이려고 가장 단순한 형태로 둔 것이다. Kajiya가 1986년 논문에서 이 방법에 패스 트레이싱이라는 이름을 붙일 때부터 이미 표면마다 조명 쪽으로 광선을 따로 쏘았다.

::: note
픽셀 안에서 광선이 지나는 위치도 경로마다 무작위로 조금씩 옮긴다. 평균을 내면 물체 가장자리의 계단 현상이 함께 사라진다.
:::

::::

:::: step converge 수렴

## 6. 네 배를 그려야 노이즈가 절반

경로 64개의 평균이다. 아까보다 훨씬 낫지만 아직 거칠다.

몬테카를로 어림값의 오차는 평균적으로 표본 수 $N$의 제곱근에 반비례한다. 분산이 $N$에 반비례해서 줄기 때문이다.

$$\text{오차} \propto \frac{1}{\sqrt{N}}$$

**노이즈를 절반으로 줄이려면 표본을 네 배로 늘려야 한다.** 처음에는 빠르게 좋아지지만 갈수록 더디다. 대신 이 속도는 적분하는 차원이 늘어도 변하지 않는다. 경로가 여러 번 튕길수록 적분의 차원이 커지는데, 격자를 촘촘히 나눠 더하는 방식은 차원이 늘면 급격히 느려진다. 몬테카를로를 쓰는 이유다. 64개에서 256개로 가는 데는 지금까지 그린 것의 세 배가 더 든다.

::: try
픽셀당 경로 수: [[16|limit=4]] [[64|limit=6]] [[256|limit=8]] [[1024|limit=10]] [[4096|limit=12]]
:::

단계마다 표본이 네 배다. 노이즈가 한 단계에 절반씩 줄어드는 것을 눈으로 확인할 수 있다.

이 예제는 프레임마다 경로를 몇 개씩 더 그려서 **지금까지의 평균**에 섞는다. 평균은 표본을 전부 저장하지 않아도 갱신할 수 있다.

```
평균 += (새 표본 - 평균) / 지금까지의 표본 수
```

카메라를 움직이거나 값을 바꾸면 지금까지의 평균은 다른 그림의 것이므로 버리고 처음부터 다시 쌓는다. 장면을 끌어 보면 화면이 거칠어졌다가 다시 선명해진다.

::::

:::: step light 조명 크기

## 7. 작은 조명은 더 시끄럽다

조명을 작게 줄였다. 경로 수는 아까와 같은 64개인데 노이즈가 훨씬 심하다.

::: try
조명 크기: [[작게|light=0.3]] [[보통|light=0.8]] [[크게|light=1.6]]
:::

조명이 내는 빛의 총량은 같게 맞췄다. 조명이 작아지면 그만큼 더 밝아진다. 달라지는 것은 **경로가 조명에 닿을 확률**이다. 조명이 작으면 무작위로 뽑은 방향이 조명을 향하는 일이 드물다. 대부분의 경로는 0을 가져오고, 가끔 한 경로가 아주 큰 값을 가져온다. 평균은 같지만 흩어짐이 크다. 이렇게 튀는 밝은 점을 흔히 반딧불(fireflies)이라고 부른다.

이것이 "우연히 닿기를 기다리는" 방식의 한계다. 조명이 점처럼 작아지면 경로가 닿을 확률이 0에 가까워져서 아무리 그려도 그림이 나오지 않는다. 해결책은 무작위에 맡기지 않고 **조명 쪽으로 직접 광선을 쏘는 것**이고, 다음 장의 주제다.

::::

:::: step sampling 방향 고르는 법

## 8. 어느 방향을 뽑을 것인가

다시 경로 16개다. 지금까지는 반구의 모든 방향을 **같은 확률**로 뽑았다.

적분하려는 것에는 $\cos\theta$가 곱해져 있다. 표면에 스치듯 들어오는 방향은 이 값이 0에 가까워서 결과에 거의 보탬이 되지 않는다. 그런 방향을 뽑은 경로는 계산만 하고 버리는 셈이다. **보탬이 큰 방향을 더 자주 뽑으면** 같은 경로 수로 노이즈가 줄어든다.

::: try
방향 고르기: [[고르게|sampling=0]] [[법선 쪽을 더 자주|sampling=1]]
:::

두 방식의 차이는 통과율에 곱하는 값에서 드러난다.

| 방식 | 확률 밀도 | 통과율에 곱하는 값 |
| --- | --- | --- |
| 고르게 | $\dfrac{1}{2\pi}$ | 반사율 × 2 × $\cos\theta$ |
| 코사인 가중 | $\dfrac{\cos\theta}{\pi}$ | 반사율 |

코사인 가중에서는 $\cos\theta$와 $\pi$가 확률 밀도와 약분되어 반사율만 남는다. 경로마다 곱하는 값이 들쭉날쭉하지 않으니 흩어짐이 작다.

중요한 것은 **두 방식의 평균이 같다**는 점이다. 버튼을 바꿔 가며 오래 두면 같은 그림으로 간다. 달라지는 것은 거기까지 가는 속도뿐이다. 적분하려는 함수와 닮은 확률로 표본을 뽑는 이 방법을 **중요도 샘플링**이라고 한다.

::::

:::: step free 직접 만져 보기

## 9. 직접 만져 보기

화면 왼쪽 위의 "파라미터"를 열면 모든 값을 직접 바꿀 수 있다.

- **최대 튕김 수**를 0으로 두면 조명만 보인다. 조명 말고는 스스로 빛을 내는 것이 없기 때문이다.
- **조명 크기**를 가장 작게, **방향 고르기**를 "고르게"로 두면 이 방식이 가장 힘들어하는 상황이 된다.
- **프레임당 샘플**을 올리면 빨리 수렴하지만 화면이 버벅일 수 있다.

::: try
[[직접 조명만|bounces=1]] [[전역 조명|bounces=5]] [[코사인 가중|sampling=1]] [[큰 조명|light=1.6]]
:::

::::

## 정리

| 개념 | 한 줄 |
| --- | --- |
| 렌더링 방정식 | 나가는 빛 = 내는 빛 + 들어온 빛 중 반사되는 몫의 합. 들어온 빛이 다시 다른 점의 나가는 빛이다 |
| 몬테카를로 적분 | 무작위 표본의 값을 확률 밀도로 나눠 평균 낸다 |
| 경로 | 표면마다 방향을 하나씩 뽑아 이어 간 한 줄. 통과율을 곱해 가다가 조명에 닿으면 빛을 가져온다 |
| 수렴 | 오차는 표본 수의 제곱근에 반비례한다. 네 배를 그려야 절반 |
| 중요도 샘플링 | 보탬이 큰 방향을 더 자주 뽑는다. 평균은 그대로, 흩어짐만 줄어든다 |

## 주의할 점과 한계

- **경로를 어디서 끊을 것인가.** 이 예제는 정해진 횟수에서 경로를 끊는다. 그 뒤에 올 빛을 버리는 것이라 그림이 실제보다 조금 어둡다. 치우침 없이 끊으려면 **러시안 룰렛**을 쓴다. 경로를 확률로 죽이고, 살아남은 경로의 값은 살아남을 확률로 나눠 키운다. 그래픽스에는 Arvo와 Kirk(1990)가 들여왔다. 노이즈를 줄이는 기법은 아니다. 노이즈는 오히려 늘고, 보탬이 적은 경로에 드는 계산을 아끼는 것이 목적이다.
- **조명에 우연히 닿기.** 7단계에서 본 대로 작은 조명에 약하다. 실제 패스 트레이서는 표면마다 조명 쪽으로 광선을 따로 쏜다.
- **표시할 때 값을 자른다.** 누적한 값은 1보다 클 수 있다. 화면에 낼 때 1에서 자르기 때문에 조명과 그 주변은 실제보다 밋밋하다. 누적 자체는 자르지 않은 값으로 한다. 표본을 자르고 평균을 내면 에너지를 잃어 평균이 틀어진다. 반딧불을 없애려고 표본을 자르는 렌더러가 많은데, 그 순간 결과는 치우친 어림이 된다.
- **난수.** 픽셀마다, 표본마다 다른 난수가 필요하다. 이웃한 픽셀이 같은 난수를 쓰면 노이즈가 무늬로 보인다. 이웃한 시작값끼리도 무작위로 보여야 하므로 보통의 난수 생성기보다 해시가 맞는다. 이 예제는 픽셀 좌표와 표본 번호를 해시해서 난수의 시작 상태로 쓴다. 해시는 [TV Static 장](#/works/tv-static)에서 다뤘다.
- **모든 표면이 난반사다.** 거울이나 유리, 금속은 BRDF가 다르고 방향을 뽑는 방법도 달라진다.

## 이 예제의 구현

전체 화면 삼각형을 두 번 그린다. 첫 번째는 경로를 하나 추적해 **누적 텍스처**에 평균을 쓰고, 두 번째는 그 텍스처를 화면에 옮긴다. 누적 텍스처는 채널당 32비트 실수 형식(`rgba32float`)이고 두 장이다. 이 형식은 WebGPU에서 그리기 대상으로는 쓸 수 있지만 기본 상태에서는 블렌딩과 필터링이 안 된다. 그래서 평균을 셰이더에서 직접 계산하고, 읽을 때는 픽셀 좌표로 그대로 읽는다. 한 장을 읽어 다른 장에 쓰고, 다음 표본에서 역할을 바꾼다. 같은 텍스처를 읽으면서 쓸 수는 없기 때문이다.

```
{{shader}}
```

## 더 나아가기

이 장의 패스 트레이서는 가장 단순한 형태다. 여기서 갈 수 있는 방향은 네 가지다. 첫째는 **조명을 직접 겨냥하기**로, 표면마다 조명 쪽으로 광선을 쏘고 두 가지 뽑는 방법을 섞는 다중 중요도 샘플링까지 간다. 다음 장의 주제다. 둘째는 **더 나은 난수**로, 표본이 뭉치지 않게 고르게 뿌리는 저불일치 수열이다. 셋째는 **적은 표본으로 버티기**로, 실시간 렌더링에서 픽셀당 한두 개의 경로로 그림을 만드는 디노이징과 표본 재사용이다. 넷째는 **난반사 말고 다른 재질**로, 거울과 유리와 금속이다.

::: silent
**이론의 뿌리**

- [Kajiya — The Rendering Equation (SIGGRAPH 1986)](https://www.cs.princeton.edu/courses/archive/fall14/cos526/papers/kajiya86.pdf): 렌더링 방정식과 패스 트레이싱의 1차 출처. 짧고 읽을 만하다
- [Eric Veach — Robust Monte Carlo Methods for Light Transport Simulation (박사 논문, 1997)](https://graphics.stanford.edu/papers/veach_thesis/): 2장 몬테카를로, 8장 경로 적분, 9장 다중 중요도 샘플링. 이 분야의 엄밀한 바탕
- [Christensen & Jarosz — The Path to Path-Traced Movies (2016)](https://wojtek.cs.dartmouth.edu/publications/christensen16path.html): 패스 트레이싱이 영화 제작의 표준이 되기까지

**제대로 된 패스 트레이서**

- [Physically Based Rendering 4판, 13장 Light Transport I](https://pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/A_Better_Path_Tracer): 조명 샘플링, 다중 중요도 샘플링, 러시안 룰렛을 갖춘 패스 트레이서 전체
- [Physically Based Rendering 4판, 2장 Improving Efficiency](https://pbr-book.org/4ed/Monte_Carlo_Integration/Improving_Efficiency): 층화 샘플링, 중요도 샘플링, 러시안 룰렛
- [Ray Tracing: The Rest of Your Life](https://raytracing.github.io/books/RayTracingTheRestOfYourLife.html): 확률 밀도로 방향을 뽑고 조명을 겨냥하는 과정을 코드로 따라간다
- [Veach & Guibas — Optimally Combining Sampling Techniques for Monte Carlo Rendering (SIGGRAPH 1995)](https://graphics.stanford.edu/papers/combine/): 다중 중요도 샘플링 논문
- [Ray Tracing Gems II (2021)](https://www.realtimerendering.com/raytracinggems/rtg2/index.html): 14장 기준 패스 트레이서, 20장 다중 중요도 샘플링 입문. [코드](https://github.com/boksajak/referencePT)

**적은 표본으로 버티기**

- [Bitterli 외 — Spatiotemporal reservoir resampling for real-time ray tracing with dynamic direct lighting (SIGGRAPH 2020)](https://research.nvidia.com/publication/2020-07_spatiotemporal-reservoir-resampling-real-time-ray-tracing-dynamic-direct): ReSTIR. 이웃 픽셀과 이전 프레임의 표본을 다시 쓴다
- [Wyman 외 — A Gentle Introduction to ReSTIR (SIGGRAPH 2023 강의)](https://intro-to-restir.cwyman.org/): ReSTIR 입문 강의 노트
- [Schied 외 — Spatiotemporal Variance-Guided Filtering (2017)](https://research.nvidia.com/publication/2017-07_spatiotemporal-variance-guided-filtering-real-time-reconstruction-path-traced): 픽셀당 경로 하나짜리 화면을 위한 실시간 디노이저
- [Intel Open Image Denoise](https://www.openimagedenoise.org/): 제작 현장에서 쓰는 학습 기반 디노이저

**읽을 만한 코드**

- [Alan Wolfe — Casual Shadertoy Path Tracing 1 (2020)](https://blog.demofox.org/2020/05/25/casual-shadertoy-path-tracing-1-basic-camera-diffuse-emissive/): 셰이더 한 장으로 누적 패스 트레이서를 만드는 연재
- [webgpu-samples — Cornell box](https://github.com/webgpu/webgpu-samples/tree/main/sample/cornell): WebGPU 공식 샘플의 Cornell box
- [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer): BVH 위에 올린 웹 패스 트레이서
- [pbrt-v4](https://github.com/mmp/pbrt-v4): 위 책의 렌더러 소스
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. "네 배를 그려야 절반"과 통과율에 곱하는 값은 출처에 그 문장으로 나오지 않는다. 출처의 식에서 직접 계산한 것이다. 평균을 갱신하는 식은 교과서에서 찾지 못했고 실제 구현들에서 확인했다.

::: silent
- [Kajiya — The Rendering Equation (1986)](https://www.cs.princeton.edu/courses/archive/fall14/cos526/papers/kajiya86.pdf): 원래 식의 형태, 패스 트레이싱이라는 이름, 조명 쪽으로 광선을 쏜다는 것
- [Physically Based Rendering 4판, 13.1 The Light Transport Equation](https://pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/The_Light_Transport_Equation), [13.2 Path Tracing](https://pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/Path_Tracing), [Further Reading](https://pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/Further_Reading): 지금 쓰는 형태의 식, Kajiya와 Immel 외의 공헌, 통과율, 러시안 룰렛의 유래
- [Physically Based Rendering 4판, 4.1 Radiometry](https://pbr-book.org/4ed/Radiometry,_Spectra,_and_Color/Radiometry): 복사 휘도의 정의, 빈 공간에서 광선을 따라 변하지 않는다는 것
- [Physically Based Rendering 4판, 9.1 Diffuse Reflection](https://pbr-book.org/4ed/Reflection_Models/Diffuse_Reflection): 난반사 BRDF와 원주율로 나누는 이유
- [Physically Based Rendering 4판, 2.1 Monte Carlo Basics](https://pbr-book.org/4ed/Monte_Carlo_Integration/Monte_Carlo_Basics), [2.2 Improving Efficiency](https://pbr-book.org/4ed/Monte_Carlo_Integration/Improving_Efficiency): 어림식과 치우침이 없을 조건, 오차가 표본 수의 제곱근에 반비례하고 차원과 무관하다는 것, 러시안 룰렛이 분산을 줄이지 않는다는 것
- [Physically Based Rendering 4판, A.5 Sampling Multidimensional Functions](https://pbr-book.org/4ed/Sampling_Algorithms/Sampling_Multidimensional_Functions): 반구에서 고르게 뽑기와 코사인 가중으로 뽑기의 식과 확률 밀도
- [Physically Based Rendering 4판, 1.3 pbrt System Overview](https://pbr-book.org/4ed/Introduction/pbrt_System_Overview): 우연히 조명에 닿기만 기다리는 방식이 작은 조명에서 시끄럽고 점 조명에서는 그림이 나오지 않는다는 것
- [Physically Based Rendering 4판, 5.4 Film and Imaging](https://pbr-book.org/4ed/Cameras_and_Film/Film_and_Imaging): 반딧불이라는 말, 표본을 자르면 치우친다는 것
- [Eric Veach 박사 논문 (1997)](https://graphics.stanford.edu/papers/veach_thesis/thesis.pdf): 치우침과 일관성의 정의, 분산과 표본 수의 관계
- [Ray Tracing: The Rest of Your Life](https://raytracing.github.io/books/RayTracingTheRestOfYourLife.html): 난반사 BRDF, 코사인 가중 방향, 작은 조명의 노이즈
- [Cornell Box 공식 페이지 (보관본)](https://web.archive.org/web/20241228194057/https://www.graphics.cornell.edu/online/box/), [역사](https://web.archive.org/web/20241228194108/https://www.graphics.cornell.edu/online/box/history.html): 1984년 논문에서 시작된 것, 벽 색, color bleeding. 원래 주소는 지금 다른 곳으로 넘어간다
- [Jarzynski & Olano — Hash Functions for GPU Rendering (JCGT 2020)](https://jcgt.org/published/0009/03/02/), [Nathan Reed — Quick and Easy GPU Random Numbers (2013)](https://www.reedbeta.com/blog/quick-and-easy-gpu-random-numbers-in-d3d11/): 픽셀마다 독립된 난수에는 해시가 맞는다는 것, PCG
- [WebGPU 명세](https://www.w3.org/TR/webgpu/): `rgba32float`를 그리기 대상으로 쓸 수 있고 블렌딩과 필터링에는 선택 기능이 필요하다는 것 (26.1.1)
:::
