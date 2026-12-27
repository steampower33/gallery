<!-- 벡터, 내적, 외적 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 math.ts 전체가 들어간다. -->

::: lead
그래픽스의 거의 모든 계산은 벡터로 한다. 위치, 방향, 색, 법선이 다 벡터다. 이 장은 벡터로 할 수 있는 연산 가운데 가장 자주 쓰는 둘, **내적**과 **외적**을 그림으로 익힌다. 내적은 "얼마나 같은 쪽을 보는가"에, 외적은 "어느 쪽으로 얼마나 벌어졌는가"에 답한다.
:::

:::: step vector 벡터

## 1. 벡터는 화살표다

벡터는 **방향과 길이**를 가진 양이다. 그림으로는 화살표고, 숫자로는 성분의 묶음이다. 화면의 빨간 화살표 $\mathbf{a}$는 오른쪽으로 3, 위로 1만큼 간다.

화살표의 끝을 끌어서 움직여 보자.

길이는 피타고라스의 정리로 구한다.

$$|\mathbf{a}| = \sqrt{a_x^2 + a_y^2}$$

벡터를 자기 길이로 나누면 **길이가 1인 벡터**가 된다. 방향만 남기는 것이다. 화면의 노란 화살표다. 이것을 **정규화**라고 하고, 결과를 단위 벡터라고 부른다.

::: note
방향만 필요한 곳에서는 늘 단위 벡터를 쓴다. 표면이 향하는 쪽(법선), 빛이 오는 쪽, 카메라가 보는 쪽이 그렇다. 뒤에 나오는 식들은 길이가 1일 때 가장 단순해진다.
:::

같은 화살표를 어디에 그려도 같은 벡터다. 벡터에는 "어디에 있다"가 없다. 위치를 나타낼 때는 원점에서 그 자리까지 가는 화살표로 생각한다.

::::

:::: step add 덧셈

## 2. 더하기는 이어 붙이기

두 벡터를 더하는 것은 성분끼리 더하는 것이다. 그림으로는 **$\mathbf{a}$의 끝에 $\mathbf{b}$를 이어 붙인다.** 노란 화살표가 그 결과다.

순서를 바꿔 $\mathbf{b}$를 먼저 가고 $\mathbf{a}$를 가도 같은 곳에 닿는다. 흐린 화살표 두 개가 그 두 길이다.

빼기도 같은 식이다. $\mathbf{b} - \mathbf{a}$는 "$\mathbf{a}$의 끝에서 $\mathbf{b}$의 끝으로 가는 화살표"다. 그래픽스에서 가장 자주 쓰는 뺄셈이 이것이다. 표면 위의 점에서 조명까지의 방향은 조명의 위치에서 그 점의 위치를 뺀 것이다.

벡터에 수를 곱하면 길이만 바뀐다. 두 배를 하면 그만큼 길어지고, 음수를 곱하면 반대쪽을 본다.

::::

:::: step dot 내적

## 3. 내적: 얼마나 같은 쪽을 보는가

내적은 두 벡터에서 **수 하나**를 만든다. 계산은 간단하다. 같은 성분끼리 곱해서 더한다.

$$\mathbf{a} \cdot \mathbf{b} = a_x b_x + a_y b_y$$

이 수가 그림에서 무엇인지가 중요하다. 같은 값을 길이와 각도로 적을 수 있다.

$$\mathbf{a} \cdot \mathbf{b} = |\mathbf{a}|\,|\mathbf{b}|\cos\theta$$

$\theta$는 두 벡터 사이의 각이다. 화면의 굵은 노란 선은 $\mathbf{b}$를 $\mathbf{a}$ 위에 수직으로 내린 **그림자**다. 그 길이가 $|\mathbf{b}|\cos\theta$이고, 거기에 $\mathbf{a}$의 길이를 곱한 것이 내적이다.

$\mathbf{b}$의 끝을 끌어서 $\mathbf{a}$ 쪽으로 눕혀 보자. 그림자가 길어지고 내적이 커진다. 세우면 그림자가 짧아진다.

두 벡터가 모두 단위 벡터면 식에서 길이가 사라지고 $\cos\theta$만 남는다. 그래서 **단위 벡터 둘의 내적은 두 방향이 얼마나 닮았는지를 나타내는 수**다. 같은 방향이면 1, 직각이면 0, 반대면 −1이다. 각도를 직접 구하지 않고도 방향을 견줄 수 있다.

::::

:::: step sign 부호

## 4. 내적의 부호

$\mathbf{b}$를 $\mathbf{a}$와 **직각**으로 세웠다. 그림자가 점이 되고 내적은 0이다.

::: try
[[같은 쪽|bx=2,by=2]] [[직각|bx=-1,by=3]] [[반대쪽|bx=-3,by=1]]
:::

직각을 넘어가면 그림자가 $\mathbf{a}$의 반대편에 떨어지고 내적이 음수가 된다. 부호만 봐도 알 수 있는 것이 있다.

| 내적 | 뜻 |
| --- | --- |
| 양수 | 두 벡터가 같은 쪽을 본다 (사이의 각이 직각보다 작다) |
| 0 | 직각이다 |
| 음수 | 서로 반대쪽을 본다 |

이 부호 검사는 어디에나 쓰인다. 면의 법선과 카메라 방향의 내적이 음수면 그 면은 카메라를 등지고 있으니 그리지 않아도 된다. 어떤 점이 평면의 앞에 있는지 뒤에 있는지도 법선과의 내적 부호로 안다.

::::

:::: step light 빛과 면

## 5. 가장 유명한 쓰임: 빛과 면

내적이 그래픽스에서 가장 많이 불리는 자리다. 면이 빛을 얼마나 받는가.

초록 화살표 $\mathbf{N}$은 면의 법선이고, 노란 화살표 $\mathbf{L}$은 빛이 오는 쪽을 가리킨다. 둘 다 단위 벡터다. 해를 끌어서 움직여 보자.

$$\text{밝기} = \max(0,\ \mathbf{N} \cdot \mathbf{L})$$

해가 머리 위에 있으면 내적이 1이고 면이 가장 밝다. 해가 기울수록 같은 빛줄기가 더 넓은 면에 퍼지므로 어두워진다. 그 줄어드는 비율이 정확히 $\cos\theta$다. 이것을 Lambert의 코사인 법칙이라고 한다 (1760).

해가 지평선 아래로 내려가면 내적이 음수가 된다. 빛이 면의 뒤에서 온다는 뜻이므로 0으로 자른다. 0으로 자르는 것은 법칙의 일부가 아니고 셰이더에서 덧붙이는 처리다.

::: note
이 한 줄이 난반사 조명의 전부다. 앞의 레이 트레이싱 장들에서 $\cos\theta$라고 적은 것은 모두 이 내적으로 계산한 값이다.
:::

::::

:::: step area 넓이

## 6. 2차원의 외적: 부호가 있는 넓이

이번에는 두 벡터를 변으로 하는 **평행사변형**을 그렸다. 그 넓이를 성분으로 구할 수 있다.

$$\mathbf{a} \times \mathbf{b} = a_x b_y - a_y b_x$$

같은 값을 길이와 각도로 적으면 $|\mathbf{a}|\,|\mathbf{b}|\sin\theta$다. 내적의 코사인 자리에 사인이 들어갔다. 내적이 "얼마나 나란한가"라면 이것은 **"얼마나 벌어졌는가"**다. 두 벡터가 나란하면 평행사변형이 납작해져서 0이 되고, 직각일 때 가장 크다.

이 값에는 **부호**가 있다. $\mathbf{b}$의 끝을 끌어서 $\mathbf{a}$의 반대편으로 넘겨 보자. 색이 바뀌고 값이 음수가 된다.

- 양수: $\mathbf{b}$가 $\mathbf{a}$의 **왼쪽**에 있다. $\mathbf{a}$에서 $\mathbf{b}$로 가려면 반시계 방향으로 돈다.
- 음수: 오른쪽에 있다. 시계 방향으로 돈다.

"점이 선분의 어느 쪽에 있는가"를 묻는 가장 빠른 방법이 이것이다. 삼각형을 화면에 칠할 때 픽셀이 삼각형 안에 있는지를 이 검사 세 번으로 가린다. 삼각형이 앞면인지 뒷면인지도 꼭짓점이 도는 방향, 곧 이 부호로 정한다.

::::

:::: step cross 외적

## 7. 3차원의 외적: 수직인 벡터

3차원에서는 외적의 결과가 수가 아니라 **벡터**다. $\mathbf{a}$와 $\mathbf{b}$가 바닥에 누워 있고, 외적인 초록 화살표가 바닥에서 수직으로 서 있다.

$$\mathbf{a} \times \mathbf{b} = \begin{pmatrix} a_y b_z - a_z b_y \\ a_z b_x - a_x b_z \\ a_x b_y - a_y b_x \end{pmatrix}$$

이 벡터에는 두 가지 성질이 있다.

- **방향**: $\mathbf{a}$와 $\mathbf{b}$ 모두에 수직이다. 화면 위쪽에 적힌 두 내적이 늘 0인 것이 그 증거다.
- **길이**: 두 벡터가 만드는 평행사변형의 넓이와 같다.

세 번째 성분을 보면 앞 단계의 식이 그대로 들어 있다. 2차원의 외적은 3차원 외적에서 바닥에 수직인 성분만 남긴 것이다.

수직인 방향은 위와 아래 둘이다. 어느 쪽인지는 **오른손 법칙**으로 정한다. 오른손의 네 손가락을 $\mathbf{a}$에서 $\mathbf{b}$로 감아쥐면 엄지가 가리키는 쪽이다. 그래서 순서를 바꾸면 결과가 뒤집힌다.

$$\mathbf{b} \times \mathbf{a} = -(\mathbf{a} \times \mathbf{b})$$

::: note
오른손 법칙은 축을 오른손 좌표계로 그렸을 때의 이야기다. 이 그림이 그렇다. 축을 왼손 좌표계로 그리면 같은 숫자가 왼손 법칙을 따르는 것처럼 보인다. **위의 계산식은 어느 쪽에서도 똑같다.** 달라지는 것은 숫자를 그림으로 옮기는 방법뿐이다.
:::

가장 흔한 쓰임은 **법선 구하기**다. 삼각형의 두 변을 외적하면 그 삼각형에 수직인 벡터가 나온다. 서로 수직인 세 축을 만들 때도 쓴다. 카메라가 보는 방향과 위쪽 방향을 외적하면 오른쪽 방향이 나온다.

::::

:::: step free 직접 만져 보기

## 8. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 보기를 바꾸고, 화살표의 끝을 끌어서 움직여 보자.

::: try
[[벡터|view=0]] [[덧셈|view=1]] [[내적|view=2]] [[빛과 면|view=3]] [[넓이|view=4]] [[외적|view=5]]
:::

- 내적 보기에서 $\mathbf{b}$를 한 바퀴 돌리면 값이 코사인 곡선을 그리며 오르내린다.
- 넓이 보기에서 같은 일을 하면 값이 사인 곡선을 그린다. 내적이 가장 클 때 넓이는 0이다.

::::

## 정리

| 연산 | 결과 | 그림에서의 뜻 | 자주 쓰는 곳 |
| --- | --- | --- | --- |
| 정규화 | 벡터 | 방향만 남긴다 | 법선, 빛의 방향 |
| 내적 | 수 | 한 벡터를 다른 벡터 위에 내린 그림자 | 조명, 앞뒤 판정, 각도 |
| 2차원 외적 | 수 | 부호가 있는 평행사변형의 넓이 | 왼쪽·오른쪽 판정, 삼각형 칠하기 |
| 3차원 외적 | 벡터 | 두 벡터에 수직이고 길이가 넓이인 벡터 | 법선, 좌표축 만들기 |

## 주의할 점과 한계

- **내적으로 방향을 견주려면 먼저 정규화해야 한다.** 길이가 1이 아니면 내적에 두 길이가 곱해져 있어서 $\cos\theta$가 아니다.
- **외적은 순서를 바꾸면 부호가 뒤집힌다.** 삼각형의 법선이 안쪽을 보고 있다면 대개 꼭짓점의 순서가 반대인 것이다.
- **단위 벡터를 섞으면 단위 벡터가 아니다.** 꼭짓점의 법선을 삼각형 안에서 보간하면 길이가 1보다 짧아진다. 그래서 픽셀마다 다시 정규화한다.
- **외적은 묶는 순서도 가린다.** $(\mathbf{a} \times \mathbf{b}) \times \mathbf{c}$와 $\mathbf{a} \times (\mathbf{b} \times \mathbf{c})$는 다르다.
- **나란한 두 벡터의 외적은 영벡터다.** 방향이 없으므로 정규화할 수 없다. 카메라가 정확히 위를 볼 때 "위쪽 방향"과의 외적이 이렇게 된다.

## 이 예제의 구현

그림의 모든 값은 아래 함수들로 계산한다.

```
{{code}}
```

## 더 나아가기

이 장의 연산은 뒤의 모든 장에서 쓰인다. 바로 이어지는 것은 벡터를 한꺼번에 옮기는 [행렬 변환](#/works/transforms)이다. 2차원 외적의 부호로 안팎을 가리는 방법은 [무게중심 좌표](#/works/barycentric)와 삼각형 래스터화로 이어지고, 내적으로 구한 밝기는 셰이딩 장들의 출발점이다. 내적과 외적 기호의 역사도 흥미롭다. 둘 다 Hamilton의 쿼터니언 곱(1843)에서 갈라져 나왔고, 지금 쓰는 점과 가위표 기호는 1881년 무렵 Gibbs와 Heaviside가 따로따로 만들었다.

::: silent
- [Immersive Linear Algebra 3장: The Dot Product](https://immersivemath.com/ila/ch03_dotproduct/ch03.html), [4장: The Vector Product](https://immersivemath.com/ila/ch04_vectorproduct/ch04.html) (Ström, Åström, Akenine-Möller): 그림을 움직여 보며 읽는 증명
- [3Blue1Brown — Cross products (2016)](https://www.3blue1brown.com/lessons/cross-products): 부호 있는 넓이로 보는 외적
- [Scratchapixel — Math Operations on Points and Vectors](https://www.scratchapixel.com/lessons/mathematics-physics-for-computer-graphics/geometry/math-operations-on-points-and-vectors.html): 코드와 함께. 좌표계의 손 방향 이야기도 있다
- [Scratchapixel — The Rasterization Stage](https://www.scratchapixel.com/lessons/3d-basic-rendering/rasterization-practical-implementation/rasterization-stage.html): 2차원 외적으로 삼각형을 칠하는 법
- [LearnOpenGL — Basic Lighting](https://learnopengl.com/Lighting/Basic-Lighting): 셰이더에서 법선과 빛의 내적
- [Cross product — Wikipedia](https://en.wikipedia.org/wiki/Cross_product): 성질과 역사
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. 그림의 숫자는 실린 코드가 계산한 값이다.

::: silent
- [Dot product — Wikipedia](https://en.wikipedia.org/wiki/Dot_product), [Immersive Linear Algebra 3장](https://immersivemath.com/ila/ch03_dotproduct/ch03.html): 내적의 두 정의가 같다는 것, 정사영, 부호와 각도의 관계
- [Lambert's cosine law — Wikipedia](https://en.wikipedia.org/wiki/Lambert%27s_cosine_law), [Lambertian reflectance — Wikipedia](https://en.wikipedia.org/wiki/Lambertian_reflectance), [LearnOpenGL — Basic Lighting](https://learnopengl.com/Lighting/Basic-Lighting): 코사인 법칙의 연도, 법선과 빛 방향의 내적, 0으로 자르는 것
- [Cross product — Wikipedia](https://en.wikipedia.org/wiki/Cross_product), [Immersive Linear Algebra 4장](https://immersivemath.com/ila/ch04_vectorproduct/ch04.html): 수직, 넓이, 오른손 법칙, 순서를 바꾸면 뒤집힌다는 것, 묶는 순서를 가린다는 것, 기호의 역사
- [WGSL 명세의 cross](https://www.w3.org/TR/WGSL/), [Scratchapixel — Math Operations on Points and Vectors](https://www.scratchapixel.com/lessons/mathematics-physics-for-computer-graphics/geometry/math-operations-on-points-and-vectors.html): 성분 식은 좌표계의 손 방향과 무관하다는 것
- [Scratchapixel — The Rasterization Stage](https://www.scratchapixel.com/lessons/3d-basic-rendering/rasterization-practical-implementation/rasterization-stage.html), [3Blue1Brown — Cross products](https://www.3blue1brown.com/lessons/cross-products), [WebGPU 명세 23.2.5절](https://www.w3.org/TR/webgpu/): 2차원 외적이 부호 있는 넓이라는 것, 반시계면 양수, 앞면 판정에 넓이의 부호를 쓴다는 것
- [WebGPU Fundamentals — Directional Lighting](https://webgpufundamentals.org/webgpu/lessons/webgpu-lighting-directional.html): 보간한 법선은 단위 벡터가 아니라는 것
:::
