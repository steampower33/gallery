<!-- 유체 시뮬레이션 설명 글. 문법은 vite-plugin-notes.ts 의 머리말과 README 참고. 끝의 자리표시자에는 fluid.wgsl 전체가 들어간다. -->

::: lead
앞 장의 알갱이들은 서로를 몰랐다. 물과 연기는 그렇지 않다. 한쪽을 밀면 옆이 비켜 주어야 하고, 비켜 준 만큼 다른 데서 채워야 한다. 그 **밀고 밀리는 일**을 셈하면 소용돌이가 저절로 생긴다. 1999년에 조스 스탬이 내놓은, 아무리 거칠게 셈해도 터지지 않는 방법을 따라가 보자.
:::

:::: step scene 저어 보기

## 1. 저어 보기

막대 세 개가 저절로 물을 휘젓는다. **손가락으로 직접 문질러** 보자. 문지른 쪽으로 물이 밀려가고, 그 양옆에서 물이 말려 들어온다. 말려 들어오라고 시킨 적은 없다.

::::

:::: step field 칸마다 화살표

## 2. 칸마다 화살표 하나

화면을 칸으로 나누고 칸마다 **속도**를 하나씩 적어 둔다. 화살표가 그것이다. 여기서 주인공은 물의 알갱이가 아니라 **자리**다. "이 알갱이가 어디로 갔나"를 좇는 대신 "이 자리를 지나는 물이 지금 얼마나 빠른가"를 적는다.

화면에 보이는 것은 물이 아니라 물에 푼 **잉크**다. 잉크는 속도를 따라 실려 갈 뿐, 물을 움직이지는 않는다.

속도를 바꾸는 일은 크게 셋이다. 한 걸음마다 차례로 한다.

1. **옮긴다.** 물은 제 속도까지 싣고 흐른다.
2. **힘을 준다.** 젓거나, 데우거나, 바람을 분다.
3. **압력으로 고친다.** 한곳에 몰린 물을 밀어낸다.

::::

:::: step forward 앞으로 밀면 터진다

## 3. 옮기기: 앞으로 밀면 터진다

옮기기만 따로 떼어 보자. 판이 통째로 돈다. 4초에 한 바퀴다. 도는 속도는 정해져 있으니 무늬는 모양 그대로 돌기만 해야 한다.

처음 떠올리기 쉬운 셈은 이렇다. 양옆 칸의 차이를 보고 "이쪽에서 이만큼 흘러오겠군" 하고 더한다. 그런데 순식간에 줄무늬가 번지며 **터져 버린다**. 작은 오차가 걸음마다 커지기 때문이다. 걸음을 줄여도 늦춰질 뿐이다.

3초마다 처음부터 다시 보여 준다.

::::

:::: step advect 거슬러 읽기

## 4. 거슬러 올라가 읽는다

스탬은 거꾸로 물었다. "이 칸의 것이 어디로 가는가"가 아니라 **"지금 이 칸에 온 것은 조금 전에 어디 있었는가"**. 속도를 거슬러 올라가 그 자리의 값을 읽어 온다. 대개 칸과 칸 사이에 떨어지므로 둘레의 네 칸을 섞는다.

::: try
[[앞으로 밀기|method=0]] [[거슬러 읽기|method=1]]
:::

이러면 **절대로 터지지 않는다**. 새 값은 이미 있던 값들을 섞은 것이니, 가장 큰 값보다 커질 수가 없다. 걸음이 아무리 커도 그렇다.

대가도 보인다. 한 바퀴 돌고 나면 무늬가 **흐릿하다**. 걸음마다 네 칸을 섞은 것이 쌓였다.

::::

:::: step blur 잃은 것을 되돌린다

## 5. 잃은 것을 되돌려 준다

같은 바퀴 수를 돌아도 훨씬 또렷하다. 꾀는 이렇다. 옮긴 다음 **거꾸로 다시 옮겨 본다**. 제자리로 돌아왔으니 처음과 같아야 하는데, 흐려진 만큼 다르다. 갔다가 온 두 번에 잃은 것이니 그 **절반**을 되돌려 준다.

::: try
[[거슬러 읽기|method=1]] [[되돌려 주기|method=2]]
:::

맥코맥의 방법이라고 한다. 되돌려 주다가 원래 없던 값이 생길 수 있어서, 읽어 온 네 칸의 범위를 넘지 않게 묶는다. 묶지 않으면 터지지 않는다는 장점을 잃는다. 값은 옮기기를 두 번 더 하는 것이다.

::::

:::: step gather 한곳에 모인다

## 6. 옮기기만 하면 물답지 않다

압력을 껐다. 막대가 지나간 자리만 색이 남고, 옆의 물은 **꿈쩍도 하지 않는다**. 막대 앞에서는 물이 쌓이고 뒤에서는 비는데 아무도 신경 쓰지 않는다.

::: try
압력을 고르는 횟수: [[0|iterations=0]] [[40|iterations=40]] · 보기: [[잉크|view=0]] [[모인 정도|view=2]]
:::

"모인 정도"를 보면 주황은 물이 새어 나가 비는 곳, 파랑은 몰려드는 곳이다. 물은 거의 눌리지 않으니 어느 칸이든 **들어온 만큼 나가야** 한다. 수학으로는 속도의 **발산**이 0이라고 한다.

$$\nabla\cdot\mathbf{u} = 0$$

::::

:::: step pressure 압력

## 7. 압력이 하는 일

몰려드는 곳은 압력이 높고, 비는 곳은 낮다. 그리고 물은 압력이 **높은 데서 낮은 데로** 밀린다. 모든 칸에서 들고 나는 것이 꼭 맞게 되는 압력을 찾으면, 그 압력으로 밀어 준 속도가 답이다.

압력을 구하는 식은 이렇게 말한다. 내 압력은 이웃 네 칸의 평균에서, 내 칸에서 새어 나가는 정도를 조금 뺀 것이다.

$$p = \frac{p_\text{왼} + p_\text{오른} + p_\text{위} + p_\text{아래} - h^2\, d}{4}$$

$h$는 칸의 크기, $d$는 새어 나가는 정도다. 이웃의 압력도 모르고, 이웃은 또 내 압력에 기대고 있으니 한 번에 풀리지 않는다.

이 단계가 소용돌이를 만든다. 막대가 민 물은 갈 곳이 없으니 옆으로 비켜 돌아 뒤로 온다.

::::

:::: step iterate 여러 번 고른다

## 8. 여러 번 고른다

그래서 **되풀이해서** 푼다. 압력을 모두 0으로 두고, 모든 칸이 한꺼번에 이웃을 보고 제 값을 고친다. 이것을 거듭하면 답에 다가간다. 야코비 방법이라고 한다. 화면은 고치고 난 뒤에도 **남은** 몰림이다. 검을수록 좋다.

::: try
횟수: [[4|iterations=4]] [[20|iterations=20]] [[40|iterations=40]] [[100|iterations=100]] · 보기: [[모인 정도|view=2]] [[잉크|view=0]]
:::

한 번에 한 칸씩만 소식이 전해지므로, 자잘한 몰림은 금세 사라지지만 화면만큼 큰 것은 오래 남는다. 보통 수십 번에서 멈춘다. 눈으로 보기에는 충분하다.

::::

:::: step smoke 연기

## 9. 연기: 더운 것은 뜬다

바닥에서 뜨거운 연기를 피웠다. 칸마다 **온도**를 하나 더 적어 두고, 둘레보다 더울수록 위로 미는 힘을 주었다. 온도도 잉크처럼 흐름에 실려 간다. 곧게 오르던 연기가 저절로 흔들리고 말린다.

::: try
뜨는 힘: [[0.5|buoyancy=0.5]] [[2.2|buoyancy=2.2]] [[5|buoyancy=5]] · 보기: [[연기|view=0]] [[도는 정도|view=3]] [[화살표|arrows=1]]
:::

::::

:::: step swirl 소용돌이 되살리기

## 10. 사라진 소용돌이를 되살린다

거슬러 읽기는 잉크만이 아니라 **속도도** 흐린다. 작은 소용돌이부터 사라져서 연기가 걸쭉한 시럽처럼 된다.

::: try
소용돌이 되살리기: [[없음|swirl=0]] [[1|swirl=1]] [[2|swirl=2]] [[5|swirl=5]]
:::

그래서 도는 정도를 재어, 소용돌이의 **가운데를 감싸는 쪽으로** 조금씩 밀어 준다. 없던 소용돌이를 만드는 것이 아니라 약해진 것을 부추긴다. 지나치면 연기가 들끓는다. 2001년에 페드키우와 스탬과 옌센이 연기에 쓰면서 널리 알려졌다.

::::

:::: step tunnel 바람 굴

## 11. 바람 굴

왼쪽에서 바람이 불고 가운데에 기둥이 서 있다. 기둥 뒤에서 소용돌이가 위아래로 떨어져 나온다. 깃발이 펄럭이고 바람에 전선이 우는 것이 이런 소용돌이 때문이다.

::: try
보기: [[연기|view=0]] [[도는 정도|view=3]] [[압력|view=1]] · 세로 칸 수: [[64|res=64]] [[160|res=160]] [[256|res=256]]
:::

벽은 두 가지로 다룬다. 벽을 뚫는 속도는 0이 되게 하고, 벽 너머의 압력은 이쪽과 같다고 친다. 도는 정도를 보면 소용돌이가 태어나는 곳이 기둥의 **가장자리**임을 알 수 있다.

::::

:::: step free 직접 만져 보기

## 12. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자. 어느 장면에서든 문지를 수 있다.

::: try
[[잔잔한 물|fade=0,swirl=0]] [[들끓는 물|swirl=4]] · [[성긴 칸|res=64]] [[촘촘한 칸|res=320]] · [[연기를 문질러 보기|scene=1,fade=0.6,swirl=0.5]]
:::

::::

## 정리

| 한 걸음에 하는 일 | 방법 |
|---|---|
| 옮기기 | 속도를 거슬러 올라가 읽어 온다 |
| 흐려짐 막기 | 거꾸로 옮겨 보고 잃은 절반을 되돌린다 |
| 힘 주기 | 젓기, 뜨는 힘, 소용돌이 되살리기 |
| 압력 풀기 | 이웃의 평균으로 거듭 고친다 |
| 고치기 | 압력이 낮은 쪽으로 민다 |

- 자리마다 속도를 적는다. 잉크는 실려 갈 뿐이다.
- 거슬러 읽으면 터지지 않는다. 대신 흐려진다.
- 들어온 만큼 나가게 하는 것이 압력이고, 소용돌이는 거기서 나온다.

## 주의할 점과 한계

- **터지지 않는다는 것이 맞다는 뜻은 아니다.** 걸음을 크게 하면 그럴듯하지만 틀린 흐름이 된다. 비행기를 설계하는 데에 쓸 방법은 아니다.
- **점성은 따로 넣지 않았다.** 거슬러 읽을 때의 흐려짐이 끈적임처럼 작용한다. 그래서 칸 수를 바꾸면 물의 끈기도 달라진다.
- **속도와 압력을 같은 자리에 적었다.** 간단하지만 바둑판무늬의 압력을 알아채지 못하는 약점이 있다. 제대로 하는 프로그램은 속도를 칸의 변에 적는다. 할로와 웰치가 1965년에 쓴 방법이다.
- **물의 표면이 없다.** 컵 속의 찰랑이는 물을 그리려면 어디까지가 물인지도 좇아야 한다.
- **입체는 훨씬 비싸다.** 가로세로 160칸이면 2만 5천 칸쯤이지만, 높이까지 160칸이면 400만 칸이 넘는다.

## 이 예제의 구현

옮기기, 힘, 압력의 컴퓨트 셰이더다. 그리는 셰이더는 따로 있다.

```
{{shader}}
```

## 더 나아가기

자리 대신 **알갱이**를 좇는 길도 있다. 물을 [알갱이로 나누고](#/works/particle-water) 가까운 것끼리 밀게 하는 방법은 1977년에 별을 연구하던 사람들이 만들었고, 뮐러와 동료들이 2003년에 실시간 물로 가져왔다. 둘을 섞은 방법도 있다. 알갱이가 속도를 싣고 다니되 압력은 칸에서 푸는 것이다. 주와 브리드슨이 2005년에 모래를 만들며 쓴 뒤 물을 그리는 데에 널리 쓰인다. 디즈니가 겨울왕국의 눈을 만든 방법도 같은 집안이다.

게임에서는 더 싸게 한다. 넓은 물은 높이만 셈하고, 바다는 물결을 겹쳐서 만든다. 연기와 폭발은 미리 시뮬레이션한 것을 그림 여러 장으로 구워 두었다가 넘기는 방법도 많이 쓴다.

::: silent
- [Mark Harris — Fast Fluid Dynamics Simulation on the GPU](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu): 이 장과 같은 순서로 풀어 쓴 글
- [Jos Stam — Real-Time Fluid Dynamics for Games](https://www.dgp.toronto.edu/public_user/stam/reality/Research/pdf/GDC03.pdf): 짧은 코드로 된 설명
- [Bridson, Müller-Fischer — Fluid Simulation 강의 노트](https://www.cs.ubc.ca/~rbridson/fluidsimulation/fluids_notes.pdf): 물의 표면, 변에 적는 속도까지
- [GPU Gems 3 — Real-Time Simulation and Rendering of 3D Fluids](https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-30-real-time-simulation-and-rendering-3d-fluids): 입체로 넓히기
- [Macklin, Müller — Position Based Fluids](https://mmacklin.com/pbf_sig_preprint.pdf): 알갱이로 만드는 물
- [Jerry Tessendorf — Simulating Ocean Water](https://people.computing.clemson.edu/~jtessen/reports/papers_files/coursenotes2004.pdf): 물결을 겹쳐 만드는 바다
:::

## 근거와 참고 자료

2026년 12월 29일에 본문의 서술을 아래 출처와 대조했다. 터지는 모습, 한 바퀴 뒤의 흐려짐, 횟수에 따른 차이는 이 예제에서 직접 본 것이다. 깃발과 전선의 이야기는 일반 설명이며 출처를 따로 찾지 않았다. 겨울왕국에 쓰였다는 것은 위키백과로 확인했다. 구운 그림을 많이 쓴다는 것은 그런 도구의 문서까지만 확인했다.

::: silent
- [Jos Stam — Stable Fluids (1999)](https://www.dgp.toronto.edu/public_user/stam/reality/Research/pdf/ns.pdf): 거슬러 읽기, 터지지 않는 까닭, 순서
- [GPU Gems, 38장](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu): 압력의 식, 야코비 40~80번, 벽
- [Bridson, Müller-Fischer (2007)](https://www.cs.ubc.ca/~rbridson/fluidsimulation/fluids_notes.pdf): 흐려짐, 바둑판무늬, 할로와 웰치의 격자
- [Selle 외 — An Unconditionally Stable MacCormack Method](https://yingjie.math.gatech.edu/publications/SFKLR.pdf): 잃은 것을 되돌리고 범위를 묶기
- [Fedkiw, Stam, Jensen (2001)](https://web.stanford.edu/class/cs237d/smoke.pdf): 뜨는 힘, 소용돌이 되살리기. 원래 스타인호프의 방법이라고 밝힌다
- [GPU Gems 3, 30장](https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-30-real-time-simulation-and-rendering-3d-fluids): 묶지 않으면 불안정하다는 것
- [Müller 외 (2003)](https://matthias-research.github.io/pages/publications/sca03.pdf): 알갱이 방법과 그 뿌리
- [Zhu, Bridson (2005)](https://www.cs.ubc.ca/~rbridson/docs/zhu-siggraph05-sandfluid.pdf): 섞은 방법
- [Disney — A Material Point Method for Snow Simulation](https://media.disneyanimation.com/uploads/production/publication_asset/94/asset/SSCTS13_2.pdf), [Wikipedia — Material point method](https://en.wikipedia.org/wiki/Material_point_method): 눈
- [Unreal Engine — Fluid Simulation](https://dev.epicgames.com/documentation/unreal-engine/fluid-simulation-in-unreal-engine-overview): 높이만 셈하는 물, 그림으로 굽기
:::
