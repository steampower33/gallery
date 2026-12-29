<!-- 천 시뮬레이션 설명 글. 문법은 vite-plugin-notes.ts 의 머리말과 README 참고. 끝의 자리표시자에는 cloth.ts 전체가 들어간다. -->

::: lead
천은 이상한 물건이다. 잡아당기면 거의 늘어나지 않는데, 구부리면 힘없이 접힌다. 이 두 성질만 흉내 내면 주름과 펄럭임이 저절로 나온다. 어려운 쪽은 뜻밖에 **늘어나지 않게 하는 일**이다. 순진하게 하면 천이 고무가 되거나 터져 버린다.
:::

:::: step scene 잡아당겨 보기

## 1. 잡아당겨 보기

두 귀퉁이를 못에 건 천에 바람이 분다. **천을 잡고 끌어 보자.** 빈 곳을 끌면 둘러볼 수 있다. 왼쪽 위에는 이음들이 원래 길이보다 얼마나 늘었는지 적혀 있다.

::::

:::: step links 점과 이음

## 2. 점과 이음

천을 성기게 해서 뼈대를 드러냈다. 천은 **점의 격자**이고, 점과 점 사이에 이음이 있다. 이음은 하나같이 "처음의 거리를 지켜라"라고만 한다. 세 가지가 있다.

- **가로세로**, 흰색. 천이 늘어나지 않게 한다.
- **대각선**, 파랑. 네모가 마름모로 찌그러지지 않게 한다.
- **하나 건너**, 주황. 두 칸 떨어진 점을 잇는다. 접히면 그 거리가 짧아지니 접힘을 막는다.

빨간 점은 못에 걸려 움직이지 않는다.

::::

:::: step net 가로세로만 있으면

## 3. 가로세로만 있으면

대각선과 하나 건너 이음을 뺐다. 이음의 길이는 하나도 늘지 않았는데 천이 **그물처럼** 가운데로 쏠려 흘러내린다.

::: try
대각선: [[없음|shear=0]] [[있음|shear=1]] · 하나 건너: [[없음|bending=0]] [[있음|bending=1]] · 굽힘: [[뻣뻣하게|bending=1,bend=-6]] [[하늘하늘|bending=1,bend=-1]]
:::

어떤 이음을 얼마나 단단하게 하느냐가 옷감을 정한다. 비단은 굽힘이 아주 무르고, 두꺼운 종이는 단단하다. 프로보가 1995년에 이 세 가지 이음으로 천을 만들었다.

::::

:::: step spring 용수철

## 4. 용수철로 이으면 고무가 된다

이음을 **용수철**로 해 보자. 늘어난 만큼 당기고 줄어든 만큼 민다. 가장 자연스러운 생각이다. 그런데 천이 제 무게에 축 늘어진다.

::: try
용수철의 세기 (10의 제곱수): [[3|stiffness=3]] [[4|stiffness=4]] [[5|stiffness=5]]
:::

맨 윗줄의 용수철은 천 전체의 무게를 든다. 천답게 보이려면 용수철이 아주 세야 한다.

::::

:::: step explode 터진다

## 5. 세게 하면 터진다

그래서 세게 했더니 **첫걸음에 터졌다**. 천은 사라지고, 잠시 뒤 처음부터 다시 터진다.

센 용수철은 아주 빨리 떤다. 걸음이 그 떨림보다 길면, 조금 늘어난 것을 당기다가 **지나쳐서** 반대로 더 늘어나고, 다음 걸음에는 더 크게 지나친다. 용수철 하나의 세기가 $k$, 매달린 무게가 $m$이면 걸음의 길이가 이보다 짧아야 한다.

$$\Delta t < 2\sqrt{\frac{m}{k}}$$

이음이 그물처럼 얽힌 천에서는 더 짧아야 한다.

::: try
한 프레임을 나누는 수: [[10|substeps=10]] [[30|substeps=30]] · 세기: [[5|stiffness=5]] [[5.4|stiffness=5.4]]
:::

걸음을 서른으로 나누면 멀쩡하다. 하지만 더 세게 하면 또 나누어야 한다. 바라프와 위트킨은 1998년에 다른 길을 냈다. 다음 순간의 힘을 미리 풀어서 쓰면 큰 걸음에도 터지지 않는다. 대신 걸음마다 커다란 연립방정식을 푼다.

::::

:::: step project 자리를 바로 고친다

## 6. 힘 대신 자리를 바로 고친다

게임은 더 과감한 길을 골랐다. **힘을 잊는다.** 걸음마다 이렇게 한다.

1. 지금의 속도로 점을 일단 옮긴다. 이음이 늘어나도 상관하지 않는다.
2. 이음을 하나씩 보며, 어긋난 만큼 두 점을 **바로 끌어다 놓는다**. 못에 걸린 점은 두고 나머지가 다 움직인다.
3. 실제로 옮겨진 거리를 걸음의 시간으로 나누어 **새 속도**로 삼는다.

힘이 없으니 지나칠 일도 없다. 아무리 거칠어도 터지지 않는다. 야콥센이 2001년에 게임 히트맨의 몸과 천을 이렇게 만들었다고 밝혔고, 뮐러와 동료들이 2006년에 **위치 기반 동역학**이라는 이름으로 정리했다.

::::

:::: step repeat 되풀이가 단단함을 정한다

## 7. 한 이음을 고치면 옆이 어긋난다

이음을 하나 맞추면 그 점에 달린 다른 이음이 다시 어긋난다. 그래서 전체를 **여러 번 되풀이**한다. 한 번만 했더니 천이 늘어졌다.

::: try
되풀이: [[1|iterations=1]] [[3|iterations=3]] [[10|iterations=10]] [[30|iterations=30]]
:::

이 예제로 재어 보니 이음의 길이가 평균 7%, 3%, 1%, 0.5% 늘었다. 이상한 일이다. 천의 단단함이 **옷감이 아니라 되풀이한 수**로 정해진다. 느린 기계에서 되풀이를 줄이면 옷감이 바뀐다.

::::

:::: step soft 무름을 정한다

## 8. 무름을 정한다

2016년에 이 문제를 고친 것이 나왔다. 이음마다 **얼마나 무른지**를 정해 두고, 지금까지 이 이음에 준 몫을 기억한다. 무름에 걸맞은 만큼 주었으면 더 주지 않는다. 되풀이를 늘려도 정해 둔 무름으로 다가갈 뿐 더 단단해지지 않는다. 앞의 이름에 확장을 붙여 XPBD라고 한다.

::: try
[[무름을 정해서|solver=2]] [[그냥 맞추기|solver=1,k=0.1]] · 되풀이: [[5|iterations=5]] [[20|iterations=20]] [[60|iterations=60]]
:::

두 가지를 오가며 되풀이를 바꿔 보자. 그냥 맞추기는 7%에서 1%까지 달라지는데, 무름을 정한 쪽은 4% 가까이에 머문다.

::: try
무름 (10의 제곱수): [[-3|solver=2,compliance=-3]] [[-4|solver=2,compliance=-4]] [[-5|solver=2,compliance=-5]] [[-7|solver=2,compliance=-7]]
:::

::::

:::: step small 잘게 나누기

## 9. 되풀이보다 잘게 나누기

일하는 양이 같을 때 무엇이 나을까. 한 프레임을 통째로 옮기고 스무 번 되풀이하거나, 프레임을 스무 토막으로 나누고 토막마다 **한 번씩만** 맞추거나.

::: try
[[스무 번 되풀이|substeps=1,iterations=20]] [[네 토막에 다섯 번씩|substeps=4,iterations=5]] [[스무 토막에 한 번씩|substeps=20,iterations=1]]
:::

나누는 쪽이 이긴다. 이 예제로 재어 보니 늘어난 정도가 0.7%, 0.25%, 0.13%였다. 걸음이 짧으면 애초에 어긋나는 양이 훨씬 작기 때문이다. 뮐러와 매클린의 연구진이 2019년에 보인 결과다. 이 장의 다른 장면들도 이렇게 나누어 푼다.

::::

:::: step flag 바람

## 10. 바람

바람은 세모마다 따로 셈한다. 바람을 **정면으로** 받는 세모는 세게 밀리고, 나란한 세모는 밀리지 않는다. 그리고 천이 이미 바람과 같은 빠르기로 가고 있으면 밀 것이 없다. 그래서 바람의 속도에서 천의 속도를 뺀 것으로 셈한다.

::: try
바람: [[0|wind=0]] [[4|wind=4]] [[9|wind=9]] [[15|wind=15]]
:::

밀린 천이 기울면 받는 바람이 달라지고, 그러면 또 다르게 밀린다. 펄럭임은 여기서 나온다. 실제로는 깃발 뒤에 생기는 [공기의 소용돌이](#/works/fluids)도 한몫하지만 여기서는 넣지 않았다.

::::

:::: step ball 부딪히기

## 11. 부딪히기

식탁보를 공 위에 떨어뜨렸다. 공 안으로 들어간 점은 **가장 가까운 겉면으로** 옮겨 놓는다. 자리를 바로 고치는 방법이라 덧붙이기가 쉽다. 이음을 맞추는 사이에 끼워 넣으면 그만이다. 옮기면서 미끄러진 거리를 조금 되돌리면 마찰이 된다.

점만 보기 때문에 점과 점 사이로 뾰족한 것이 뚫고 나올 수 있다. 그래서 공의 반지름을 조금 크게 친다.

::::

:::: step self 제 몸과 부딪히기

## 12. 제 몸과 부딪히기

앞의 장면을 자세히 보면 접힌 천끼리 **서로를 뚫고** 지나간다. 제 몸이 있다는 것을 모르기 때문이다. 이번에는 두 점이 천의 두께보다 가까워지면 떼어 놓았다.

::: try
제 몸과: [[뚫고 지나감|self=0]] [[부딪힘|self=1]]
:::

모든 점의 짝을 다 보면 너무 많다. 공간을 작은 칸으로 나누고 **같은 칸과 이웃 칸**만 본다. 그래도 이 장에서 가장 까다로운 일이다. 한번 뚫린 천은 어느 쪽이 밖인지 잊어버려서, 뚫린 채로 떼어 놓으려 들기 쉽다.

::::

:::: step free 직접 만져 보기

## 13. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

::: try
[[달에서|gravity=1.6,wind=2]] [[돌풍|wind=15]] [[고무 막|compliance=-3,wind=6]] [[두꺼운 종이|bend=-6]] [[촘촘한 천|cells=40]] [[깃발|scene=1,wind=9]] [[식탁보|scene=2,wind=0,self=1]]
:::

::::

## 정리

| 방법 | 단단함을 정하는 것 | 터지는가 |
|---|---|---|
| 용수철 | 용수철의 세기 | 세면 터진다 |
| 거리 맞추기 | 되풀이한 수와 걸음의 길이 | 터지지 않는다 |
| 무름을 정한 거리 맞추기 | 정해 둔 무름 | 터지지 않는다 |

- 천은 점의 격자와 거리를 지키라는 이음이다.
- 힘으로 당기는 대신 자리를 바로 고치고, 옮겨진 만큼을 속도로 삼는다.
- 여러 번 되풀이하기보다 걸음을 잘게 나누는 쪽이 낫다.

## 주의할 점과 한계

- **이음은 어림이다.** 진짜 옷감은 실의 방향마다 다르게 늘어난다. 옷을 만드는 프로그램은 옷감을 재어 얻은 값으로 세모마다 셈한다.
- **차례대로 고친다.** 앞의 이음을 고친 것이 바로 다음에 쓰인다. 빨리 맞지만 한꺼번에 셈하기 어렵다. GPU에서는 서로 점을 나누어 쓰지 않는 이음끼리 묶어서 묶음마다 한꺼번에 푼다.
- **빠른 것은 뚫는다.** 한 걸음에 천을 넘어갈 만큼 빠르면 부딪힌 줄도 모른다. 손으로 천을 휙 잡아채 공에 부딪히게 해 보면 볼 수 있다.
- **제 몸과의 부딪힘은 점끼리만 본다.** 점과 세모, 변과 변까지 봐야 제대로다.

## 이 예제의 구현

셈은 모두 CPU에서 한다. 점이 625개라 넉넉하다.

```
{{code}}
```

## 더 나아가기

뮐러의 "텐 미니트 피직스"는 이 장의 방법을 짧은 코드로 하나씩 보여 준다. 천, 제 몸과의 부딪힘, 부드러운 물체까지 이어진다. 이론으로는 두 갈래가 눈에 띈다. 2014년의 프로젝티브 다이내믹스는 자리를 고치는 일과 전체를 푸는 일을 번갈아 한다. 2024년의 버텍스 블록 디센트는 이음 대신 점을 하나씩 가장 편한 자리로 옮긴다. 언리얼 엔진의 천도 무름을 정하는 이음을 고를 수 있게 했다.

::: silent
- [Matthias Müller — Ten Minute Physics](https://matthias-research.github.io/pages/tenMinutePhysics/index.html): 짧은 코드로 배우는 시뮬레이션
- [Thomas Jakobsen — Advanced Character Physics](https://www.cs.cmu.edu/afs/cs/academic/class/15462-s13/www/lec_slides/Jakobsen.pdf): 자리를 바로 고치는 길을 연 글
- [Macklin 외 — XPBD](https://matthias-research.github.io/pages/publications/XPBD.pdf): 무름을 정하는 방법
- [Macklin 외 — Small Steps in Physics Simulation](https://matthias-research.github.io/pages/publications/smallsteps.pdf): 잘게 나누기
- [Bridson 외 — Robust Treatment of Collisions](https://www.cs.ubc.ca/~rbridson/docs/cloth2002.pdf): 뚫리지 않는 천
- [Bouaziz 외 — Projective Dynamics](https://users.cs.utah.edu/~ladislav/bouaziz14projective/bouaziz14projective.pdf)
- [Chen 외 — Vertex Block Descent](https://arxiv.org/pdf/2403.06321)
:::

## 근거와 참고 자료

2026년 12월 29일에 본문의 서술을 아래 출처와 대조했다. 늘어난 정도의 숫자와 터지는 세기는 이 예제의 코드를 따로 돌려 잰 값이라, 다른 천에서는 달라진다. 야콥센의 글이 2001년의 발표라는 것은 그것을 인용한 자료로만 확인했다. 비단과 종이의 비유, 한번 뚫린 천의 이야기는 일반 설명이다.

::: silent
- [Xavier Provot (1995)](https://graphicsinterface.org/wp-content/uploads/gi1995-17.pdf): 세 가지 이음, 바람의 식, 늘어난 이음 바로잡기
- [Baraff, Witkin — Large Steps in Cloth Simulation (1998)](https://www.cs.cornell.edu/courses/cs667/2005sp/readings/baraff98.pdf): 늘어나지 않고 잘 굽는 천, 큰 걸음
- [Wikipedia — Leapfrog integration](https://en.wikipedia.org/wiki/Leapfrog_integration): 걸음의 한계
- [Thomas Jakobsen](https://www.cs.cmu.edu/afs/cs/academic/class/15462-s13/www/lec_slides/Jakobsen.pdf): 히트맨에 쓴 방법
- [Müller 외 — Position Based Dynamics](https://matthias-research.github.io/pages/publications/posBasedDyn.pdf): 순서, 되풀이와 단단함의 관계
- [Macklin 외 — XPBD (2016)](https://matthias-research.github.io/pages/publications/XPBD.pdf): 되풀이와 걸음에 기대지 않는 무름
- [Macklin 외 — Small Steps (2019)](https://matthias-research.github.io/pages/publications/smallsteps.pdf): 토막마다 한 번씩
- [Chen 외 — Vertex Block Descent (2024)](https://arxiv.org/pdf/2403.06321): 묶어서 한꺼번에 풀기
- [Müller — 천의 자기 충돌 코드](https://raw.githubusercontent.com/matthias-research/pages/master/tenMinutePhysics/15-selfCollision.html): 칸으로 나누어 짝 찾기
- [Unreal Engine — Cloth](https://dev.epicgames.com/documentation/unreal-engine/panel-cloth-editor-overview): 고를 수 있는 이음
:::
