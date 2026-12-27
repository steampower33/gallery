<!-- Lambert, Phong, Blinn-Phong 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 자리표시자에는 shading.wgsl 전체가 들어간다. -->

::: lead
지금까지는 표면에 **무슨 색을 입힐지**를 다뤘다. 이제 그 표면이 **빛을 받아 얼마나 밝게 보이는지**를 계산한다. 이것을 셰이딩이라고 한다. 가장 오래되고 가장 단순한 방법은 밝기를 세 가지로 나눠서 더하는 것이다. 어디나 깔린 **주변광**, 빛을 향한 만큼 밝아지는 **확산**, 번쩍이는 **반사광**. 1970년대에 나온 이 모델은 수십 년 동안 실시간 그래픽의 기본이었고, 지금의 물리 기반 모델도 같은 뼈대 위에 있다.
:::

:::: step ambient 주변광

## 1. 주변광: 어디나 같은 밝기

공 하나가 바닥 위에 있다. 빛은 하나다. 지금은 세 항 가운데 **주변광**만 켰다.

공이 납작한 원으로 보인다. 입체감이 전혀 없다. 주변광은 "사방에서 고르게 오는 빛"이라고 치는 값이다. 방향이 없으니 표면이 어디를 향하든 밝기가 같다.

$$\text{주변광} = k_a \times \text{표면의 색}$$

실제 세계에서 그늘이 새까맣지 않은 것은 빛이 벽과 바닥에 튕겨서 그늘에도 닿기 때문이다. 그것을 제대로 계산하는 것이 전역 조명인데, 무척 비싸다. 주변광은 그 전부를 **숫자 하나**로 퉁친 것이다. 없으면 빛을 등진 쪽이 완전히 검게 나온다.

::::

:::: step diffuse 확산

## 2. 확산: 빛을 향한 만큼 밝다

확산 항을 켰다. 공이 공으로 보인다. 빛을 향한 쪽이 밝고, 옆으로 돌아갈수록 어두워지다가, 등진 쪽은 주변광만 남는다. 빛이 공 둘레를 돈다. 화면을 누르면 그 자리로 빛을 옮길 수 있다.

밝기를 정하는 것은 [벡터 장](#/works/vectors)에서 본 내적이다. 표면의 법선과 빛 방향이 이루는 각의 코사인이다.

$$\text{확산} = k_d \times \text{표면의 색} \times \max(\mathbf{n}\cdot\mathbf{l},\ 0)$$

코사인인 까닭은 이렇다. 손전등을 벽에 똑바로 비추면 작은 원이 밝게 생긴다. 비스듬히 비추면 같은 빛이 길쭉한 타원으로 **넓게 퍼진다**. 같은 양의 빛이 넓은 면적에 나뉘니 그만큼 어둡다. 퍼지는 정도가 정확히 코사인이다. 이것을 Lambert의 코사인 법칙이라고 한다. 1760년의 책에 나온다.

내적이 음수면 빛이 표면의 뒤에서 오는 것이다. 그때는 0으로 자른다.

이 항에는 **보는 방향**이 없다. 종이나 분필, 회반죽 벽 같은 표면은 받은 빛을 모든 방향으로 고르게 흩어서, 어디서 보든 같은 밝기로 보인다. 그런 이상적인 표면을 Lambert 표면이라고 한다.

::::

:::: step specular 반사광

## 3. 반사광: 보는 방향에 달렸다

이번에는 반사광만 켰다. 공에 밝은 점 하나만 있다. 매끈한 플라스틱이나 젖은 표면에서 보이는 하이라이트다. 광원이 표면에 **비친 것**이다.

매끈한 표면은 빛의 일부를 거울처럼 튕긴다. 튕겨 나간 방향 가까이에서 볼 때만 번쩍인다. 그래서 이 항은 보는 방향에 따라 달라진다. 확산과 다른 점이다.

Phong의 계산은 이렇다. 빛을 법선에 대해 반사한 방향 $\mathbf{r}$을 구한다. 그것이 눈으로 가는 방향 $\mathbf{v}$와 얼마나 가까운지를 내적으로 잰다. 그리고 그 값을 **여러 번 곱한다**.

$$\text{반사광} = k_s \times \max(\mathbf{r}\cdot\mathbf{v},\ 0)^{\,n}$$

거듭제곱이 하이라이트를 좁힌다. 1보다 작은 수는 곱할수록 빠르게 작아진다. 0.9를 서른두 번 곱하면 0.03이다. 반사 방향에서 조금만 벗어나도 꺼진다.

반사광에는 표면의 색을 곱하지 않았다. 플라스틱의 하이라이트는 표면이 무슨 색이든 빛의 색, 곧 흰색이다.

::::

:::: step sum 셋을 더한다

## 4. 셋을 더한다

세 항을 다 켰다. 붉은 플라스틱 공이다.

$$\text{색} = \text{주변광} + \text{확산} + \text{반사광}$$

하나씩 꺼 보자. 무엇이 무엇을 맡는지 보인다.

::: try
주변광: [[끔|ambient=0]] [[켬|ambient=1]] · 확산: [[끔|diffuse=0]] [[켬|diffuse=1]] · 반사광: [[끔|specular=0]] [[켬|specular=1]]
:::

이 셋을 더하는 모델을 Bui Tuong Phong이 1975년에 내놓았다. Phong 반사 모델이라고 한다. 물리 법칙에서 끌어낸 식이 아니다. 그럴듯해 보이도록 **맞춘** 식이다. 그런데도 수십 년을 쓰였다. 싸고, 조절하기 쉽고, 눈에 충분히 그럴듯했기 때문이다.

빛이 여럿이면 빛마다 확산과 반사광을 구해서 전부 더한다.

::::

:::: step shininess 지수

## 5. 지수: 얼마나 매끈한가

거듭제곱의 지수 $n$이 하이라이트의 크기를 정한다.

::: try
[[2|shininess=2]] [[8|shininess=8]] [[32|shininess=32]] [[128|shininess=128]] [[256|shininess=256]]
:::

지수가 작으면 하이라이트가 넓고 흐릿하다. 무광 고무 같다. 크면 작고 또렷하다. 광을 낸 당구공 같다. 매끈한 표면일수록 빛을 한 방향으로 모아서 튕기기 때문이다.

지수는 그냥 "보기 좋게 맞추는 숫자"다. 물리적인 단위가 없다. 그리고 여기에 문제가 하나 숨어 있다. 지수를 올리면 하이라이트가 작아지는데 밝기는 그대로다. 튕겨 나가는 빛의 **총량**이 줄어든다는 뜻이다. 뒤에서 다시 본다.

::::

:::: step blinn 중간 벡터

## 6. Blinn의 개량: 중간 벡터

2년 뒤인 1977년, Jim Blinn의 논문에서 반사광을 다르게 재는 방법이 나왔다. 반사 방향을 구하지 않는다. 대신 빛 쪽 방향과 눈 쪽 방향의 **한가운데**를 향하는 벡터를 구한다. 둘을 더해서 길이를 1로 맞추면 된다. 이것을 중간 벡터라고 한다.

$$\mathbf{h} = \frac{\mathbf{l} + \mathbf{v}}{\lVert \mathbf{l} + \mathbf{v} \rVert}, \qquad \text{반사광} = k_s \times \max(\mathbf{n}\cdot\mathbf{h},\ 0)^{\,n}$$

생각은 이렇다. 빛이 정확히 눈으로 튕겨 오려면 표면이 어느 쪽을 보고 있어야 할까. 빛과 눈의 한가운데를 봐야 한다. 그 방향이 중간 벡터다. 그러니 법선이 중간 벡터와 가까울수록 번쩍인다.

::: try
[[Phong|model=0]] [[Blinn-Phong|model=1]]
:::

같은 지수에서 Blinn-Phong의 하이라이트가 더 크다. 법선과 중간 벡터 사이의 각은, 반사 방향과 눈 방향 사이의 각의 **절반**이기 때문이다. 각이 절반이면 코사인이 1에 더 가깝고, 거듭제곱해도 덜 줄어든다.

이 모델을 Blinn-Phong이라고 한다. OpenGL과 Direct3D의 옛 고정 기능 파이프라인이 쓰던 조명이 이것이다.

::::

:::: step compare 나란히

## 7. 나란히 놓고 보기

왼쪽이 Phong이고 오른쪽이 Blinn-Phong이다. 지수가 같다.

::: try
Blinn-Phong의 지수를 [[그대로|matched=0]] [[네 배로|matched=1]]
:::

Blinn-Phong의 지수를 네 배쯤으로 올리면 둘이 비슷해진다. 각이 절반이라는 데서 나오는 어림이다. 빛을 정면에서 받는 표면에서는 이렇게 맞추면 거의 구별되지 않는다. 두 배에서 네 배 사이라고 적는 자료도 있다.

그러면 왜 굳이 바꿨을까. 다음 단계에 답이 있다.

::::

:::: step grazing 스치는 각도

## 8. 스치는 각도에서 갈린다

바닥에 낮게 엎드려서 봤다. 빛은 맞은편 낮은 곳에 있다. 해 질 녘의 젖은 도로나 호수를 보는 구도다.

- 왼쪽 Phong: 하이라이트가 **둥근 얼룩**이다.
- 오른쪽 Blinn-Phong: 하이라이트가 눈 쪽으로 **길게 늘어진다**.

실제는 오른쪽이다. 물 위에 비친 해나 젖은 길에 비친 가로등은 길게 늘어진다. Phong은 반사 방향 둘레로 대칭이라 늘 둥근 모양을 만든다. Blinn-Phong은 법선을 기준으로 재기 때문에, 비스듬히 볼 때 생기는 늘어짐이 저절로 나온다.

Phong에는 문제가 하나 더 있다. 반사 방향과 눈 방향 사이의 각이 90도를 넘으면 내적이 음수가 되어 0으로 잘린다. 지수가 작을 때는 하이라이트가 아직 밝은 곳에서 **뚝 끊긴다**. 법선과 중간 벡터 사이의 각은 빛이 표면 위쪽에 있는 한 90도를 넘지 않는다. 그래서 Blinn-Phong에는 이 끊김이 없다.

::: try
지수: [[4|shininess=4]] [[16|shininess=16]] [[48|shininess=48]] [[128|shininess=128]] · 끌어서 빛을 옮길 수 있다.
:::

::::

:::: step energy 빛의 총량

## 9. 들어온 것보다 많이 내보낸다

앞에서 미뤄 둔 문제다. 지수를 올리면 하이라이트가 작아지는데, 가운데의 밝기는 그대로다. 표면이 매끈해질수록 튕겨 나가는 빛의 총량이 줄어든다는 뜻이다. 반대로 지수를 내리면 총량이 늘어난다. 실제로는 그렇지 않다. 매끈한 표면은 같은 양의 빛을 **좁게 모을** 뿐이다. 좁게 모으면 가운데가 더 밝아야 한다.

고치는 방법은 지수에 따라 밝기를 조절하는 것이다. 지수가 클수록 크게 곱한다. Phong에는 (지수 더하기 2)를 2파이로 나눈 값을, Blinn-Phong에는 (지수 더하기 8)을 8파이로 나눈 값을 흔히 쓴다.

::: try
총량 보정: [[끔|normalized=0]] [[켬|normalized=1]] · 지수: [[8|shininess=8]] [[32|shininess=32]] [[128|shininess=128]] [[256|shininess=256]]
:::

보정을 켜고 지수를 바꿔 보자. 하이라이트가 작아지면서 **밝아진다**. 넓어지면 어두워진다. 끄면 크기만 변한다.

이 모델에는 그 밖에도 물리와 어긋나는 데가 있다. 세 계수를 마음대로 정할 수 있어서, 확산과 반사광을 합친 것이 들어온 빛보다 많을 수 있다. 스치는 각도에서 반사가 강해지는 현상도 없다. 이런 것들을 바로잡은 것이 뒤의 장에서 볼 물리 기반 렌더링이다.

::::

:::: step free 직접 만져 보기

## 10. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꾸고, 화면을 눌러 빛을 옮겨 보자.

::: try
[[공|scene=0,split=0]] [[바닥|scene=1,split=1]] [[좌우 비교|split=1]] [[하나만|split=0]]
:::

- 빛을 공의 뒤쪽 가장자리로 옮겨 보자. 확산은 가장자리에 가느다란 초승달로 남는다.
- 반사광만 켜고 빛을 움직이면, 하이라이트는 언제나 빛과 눈의 "가운데"를 향한 자리에 생긴다.

::::

## 정리

- 표면의 밝기를 주변광, 확산, 반사광 세 항으로 나눠서 더한다.
- 주변광은 방향이 없는 상수다. 튕겨 다니는 빛을 숫자 하나로 퉁친 것이다.
- 확산은 법선과 빛 방향의 내적이다. 보는 방향과 상관없다.
- 반사광은 보는 방향에 달려 있다. Phong은 반사 방향과 눈 방향의 내적을, Blinn-Phong은 법선과 중간 벡터의 내적을 거듭제곱한다.
- 지수가 클수록 하이라이트가 작다. 같은 지수면 Blinn-Phong의 하이라이트가 더 크다.
- 스치는 각도에서 Blinn-Phong의 하이라이트는 길게 늘어진다. 실제와 가깝다.
- 물리에서 나온 식이 아니다. 빛의 총량이 맞지 않는다.

## 주의할 점과 한계

- **법선은 픽셀마다 다시 정규화한다.** 꼭짓점의 법선을 보간하면 길이가 1보다 짧아진다. 그대로 쓰면 하이라이트가 어두워진다.
- **꼭짓점에서 계산하면 하이라이트를 놓친다.** 꼭짓점마다 색을 구해서 보간하는 방식은 삼각형 한가운데에 떨어진 하이라이트를 그리지 못한다. 법선을 보간해서 픽셀마다 계산해야 한다. 앞의 것을 Gouraud 셰이딩, 뒤의 것을 Phong 셰이딩이라고 한다. Phong 셰이딩은 보간하는 방식의 이름이고, Phong 반사 모델은 밝기를 구하는 식의 이름이다. 같은 논문에서 나왔지만 다른 것이다.
- **빛을 등진 면의 반사광.** 중간 벡터와 법선의 내적은 빛이 표면 뒤에 있어도 양수일 수 있다. 법선과 빛의 내적이 음수면 반사광을 꺼야 한다.
- **거리에 따른 감쇠.** 이 예제의 빛은 해처럼 아주 먼 곳에서 오는 평행한 빛이다. 전구처럼 가까운 빛은 거리의 제곱에 반비례해서 약해진다. 옛 자료에는 상수와 거리와 거리의 제곱을 섞은 식이 나오는데, 물리가 아니라 관습이다.
- **총량을 맞추는 계수는 어림이다.** Blinn-Phong의 8파이 계수는 정확한 값을 간단히 줄인 것이다. 이 예제의 밝기 0.12도 보기 좋게 고른 숫자다.
- **색을 섞기 전에 감마를 풀어야 한다.** 이 계산은 빛의 양에 비례하는 값으로 해야 한다. 이 예제는 끝에서 감마를 한 번 입힌다. 이 부의 마지막 장에서 다룬다.

## 이 예제의 구현

```
{{shader}}
```

## 더 나아가기

::: silent
- [LearnOpenGL — Basic Lighting](https://learnopengl.com/Lighting/Basic-Lighting): 세 항을 차례로 구현한다
- [LearnOpenGL — Advanced Lighting](https://learnopengl.com/Advanced-Lighting/Advanced-Lighting): Phong의 끊김과 Blinn-Phong을 사진으로 비교한다
- [Bui Tuong Phong — Illumination for Computer Generated Pictures (1975)](https://users.cs.northwestern.edu/~ago820/cs395/Papers/Phong_1975.pdf): 원 논문
- [Jim Blinn — Models of Light Reflection for Computer Synthesized Pictures (1977)](https://www.microsoft.com/en-us/research/wp-content/uploads/1977/01/p192-blinn.pdf): 중간 벡터를 쓴 원 논문
- [Fabian Giesen — Phong과 Blinn-Phong의 정규화 계수](http://www.farbrausch.de/~fg/stuff/phong.pdf): 총량을 맞추는 계수의 유도
- [Rory Driscoll — Energy Conservation In Games](https://www.rorydriscoll.com/2009/01/25/energy-conservation-in-games/): 왜 계수가 필요한지를 쉽게
- [LearnOpenGL — Light casters](https://learnopengl.com/Lighting/Light-casters): 평행광, 점 광원, 스포트라이트와 감쇠
:::

## 근거와 참고 자료

2026년 12월 28일에 본문의 서술을 아래 출처와 대조했다. Lambert의 1760년 책과 Gouraud의 1971년 논문은 원문을 읽지 못하고 Wikipedia의 서술로 확인했다. Blinn의 1977년 논문은 주로 다른 반사 모델을 다루며, 지금 Blinn-Phong이라고 부르는 식은 거기서 나온 간단한 변형이다.

::: silent
- [Lambert's cosine law — Wikipedia](https://en.wikipedia.org/wiki/Lambert%27s_cosine_law): 코사인 법칙과 1760년의 책
- [Bui Tuong Phong (1975)](https://users.cs.northwestern.edu/~ago820/cs395/Papers/Phong_1975.pdf): 세 항의 식, 숫자들이 물리적 근거 없이 경험으로 맞춘 것이라는 저자의 말
- [Phong reflection model — Wikipedia](https://en.wikipedia.org/wiki/Phong_reflection_model): 오늘날 쓰는 모양의 식, 빛마다 더한다는 것
- [Gouraud shading](https://en.wikipedia.org/wiki/Gouraud_shading), [Phong shading](https://en.wikipedia.org/wiki/Phong_shading) — Wikipedia: 꼭짓점에서 계산해 색을 보간하면 하이라이트를 놓친다는 것, 법선을 보간해 픽셀마다 계산하는 방식
- [Jim Blinn (1977)](https://www.microsoft.com/en-us/research/wp-content/uploads/1977/01/p192-blinn.pdf): 중간 벡터의 정의
- [Blinn–Phong reflection model — Wikipedia](https://en.wikipedia.org/wiki/Blinn%E2%80%93Phong_reflection_model): 각이 절반이라는 것과 지수 네 배, 스치는 각도에서 하이라이트가 길어진다는 것, OpenGL과 Direct3D의 고정 기능 파이프라인이 쓴 모델이라는 것
- [LearnOpenGL — Advanced Lighting](https://learnopengl.com/Advanced-Lighting/Advanced-Lighting): 각이 90도를 넘으면 Phong의 반사광이 끊긴다는 것, 지수를 두 배에서 네 배로 맞춘다는 것
- [Rory Driscoll — Energy Conservation In Games](https://www.rorydriscoll.com/2009/01/25/energy-conservation-in-games/): 지수를 올릴수록 빛의 총량이 준다는 것, 두 계수와 Blinn-Phong 쪽이 어림이라는 것
- [Fabian Giesen](http://www.farbrausch.de/~fg/stuff/phong.pdf): 계수의 유도
- [LearnOpenGL — Light casters](https://learnopengl.com/Lighting/Light-casters), [Inverse-square law — Wikipedia](https://en.wikipedia.org/wiki/Inverse-square_law): 감쇠
:::
