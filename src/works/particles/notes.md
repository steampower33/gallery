<!-- 파티클 시스템 설명 글. 문법은 vite-plugin-notes.ts 의 머리말과 README 참고. 끝의 자리표시자에는 simulate.wgsl 전체가 들어간다. -->

::: lead
불꽃, 연기, 눈, 물보라. 이런 것은 삼각형 몇 개로 모양을 뜰 수가 없다. 뜻밖에 간단한 길이 있다. **작은 알갱이를 많이** 뿌리고 저마다 단순한 규칙으로 움직이게 하는 것이다. 하나하나는 볼품없지만 수만 개가 모이면 불이 되고 연기가 된다.
:::

:::: step scene 점을 뿌린다

## 1. 점을 뿌린다

불티 3만여 개가 솟았다가 떨어지고 바닥에 튄다. 알갱이마다 하는 일은 똑같다. 태어나서, 힘을 받아 움직이고, 식어서 사라진다. 끌면 둘러볼 수 있다.

윌리엄 리브스가 1983년에 이 방법을 논문으로 정리했다. 이 기술은 영화 스타트렉 2의, 행성을 휩쓰는 불의 벽에 쓰였다.

::::

:::: step few 알갱이 하나에 적어 두는 것

## 2. 알갱이 하나에 적어 두는 것

수를 서른두 개로 줄였다. 알갱이마다 네 가지만 적어 둔다.

- **자리**: 지금 어디에 있는가.
- **속도**: 어느 쪽으로 얼마나 빨리 가는가.
- **나이**: 태어난 지 몇 초인가.
- **수명**: 몇 초를 사는가.

색과 투명도는 따로 적지 않았다. **나이를 수명으로 나눈 값**에서 구하면 된다. 갓 난 것은 희고 밝으며, 늙을수록 붉어지고 흐려진다.

::::

:::: step life 태어나고 죽는다

## 3. 태어나고 죽는다

수명을 짧게 했다. 알갱이는 다 살면 사라지는데, 자리를 비워 두지 않는다. 그 자리에 **새 알갱이가 태어난다**. 메모리를 새로 얻거나 돌려주는 일이 없이, 처음에 마련한 자리만 돌려쓴다.

::: try
수명: [[0.5초|life=0.5]] [[1초|life=1]] [[3초|life=3]] [[8초|life=8]] · 수: [[32|count=5]] [[256|count=8]] [[8192|count=13]]
:::

수가 정해져 있으니 1초에 태어나는 수는 전체 수를 평균 수명으로 나눈 것과 같다. 오래 살게 하면 성기고 멀리 퍼지며, 짧게 살게 하면 촘촘하고 짧다.

태어날 때 방향과 빠르기를 조금씩 **무작위로** 다르게 준다. 이 흩어짐이 없으면 모두 한 줄로 날아간다.

::::

:::: step force 힘

## 4. 힘을 더한다

바람이 분다. 걸음마다 알갱이가 받는 힘을 더해 속도를 고치고, 그 속도로 자리를 옮긴다. 힘이 바뀌면 모양이 바뀐다.

::: try
바람: [[-3|wind=-3]] [[0|wind=0]] [[3|wind=3]] · 중력: [[떠오른다|gravity=-1.5]] [[없음|gravity=0]] [[보통|gravity=4]] [[무겁다|gravity=10]] · 저항: [[없음|drag=0]] [[0.6|drag=0.6]] [[4|drag=4]]
:::

공기의 저항은 속도에 비례해서 거꾸로 잡아당기는 힘으로 쳤다. 저항을 크게 하면 솟던 불티가 금세 힘을 잃고 바람에 실려 간다.

::::

:::: step euler 적분

## 5. 순서 하나가 궤도를 망친다

알갱이들이 가운데의 점에 끌리며 돈다. 처음에는 저마다 동그란 궤도를 돌도록 속도를 맞춰 주었다. 그런데 **궤도가 자꾸 벌어진다**. 아무도 밀지 않았는데 에너지가 생겨난 것이다.

::: try
[[자리를 먼저|integrator=0]] [[속도를 먼저|integrator=1]] · 1초에 셈하는 횟수: [[10|hz=10]] [[20|hz=20]] [[60|hz=60]] [[120|hz=120]]
:::

시간을 잘게 끊어 셈하는 것을 **적분**이라고 한다. 두 방법은 딱 한 가지만 다르다.

- **자리를 먼저** 옮기고 속도를 고친다. 옛 속도로 옮기니 늘 바깥으로 조금씩 벗어난다. 자주 셈하면 덜하지만 없어지지는 않는다.
- **속도를 먼저** 고치고 그 **새 속도**로 자리를 옮긴다. 걸음이 너무 크지만 않으면 에너지가 조금 출렁일 뿐 쌓이지 않는다.

코드로는 두 줄의 순서를 바꾼 것이 전부다. 그래서 게임에서는 거의 언제나 뒤의 것을 쓴다.

셈하는 횟수도 화면에 맡기지 않는 것이 좋다. 화면이 1초에 몇 번 그려지는가에 따라 걸음이 달라지면 기계마다 결과가 달라진다. 이 예제는 흐른 시간을 모아 두었다가 **똑같은 길이의 걸음**으로 나누어 셈한다.

::::

:::: step sprite 눈을 마주 보는 사각형

## 6. 눈을 마주 보는 사각형

이제 연기를 그리자. 알갱이는 점인데 화면에는 크기가 있어야 한다. 그래서 알갱이마다 사각형을 하나씩 그린다. 사각형의 모서리를 카메라의 오른쪽과 위쪽으로 벌리면, 어디에서 보든 **늘 눈을 마주 본다**. 이런 사각형을 **빌보드**라고 한다.

::: try
모양: [[사각형|shape=0]] [[부드러운 점|shape=1]] · 수: [[64|count=6]] [[256|count=8]] [[1024|count=10]] · 크기: [[0.1|size=0.1]] [[0.22|size=0.22]] [[0.4|size=0.4]]
:::

부드러운 점을 고르면 가운데가 짙고 가장자리로 갈수록 옅어진다. 이것이 수백 개 겹치면 연기가 된다. 연기의 알갱이는 나이가 들수록 커지게 했다. 퍼지는 것처럼 보인다.

불티는 사각형을 **움직이는 쪽으로 길게** 늘인 것이다. 카메라에 찍힌 궤적처럼 보여서 훨씬 빨라 보인다.

::::

:::: step add 더하기

## 7. 불빛은 더한다

겹치는 색을 그냥 **더했다**. 겹칠수록 밝아져서 불처럼 이글거린다. 스스로 빛나는 것은 이렇게 그린다.

더하기에는 좋은 점이 있다. 덧셈은 순서를 바꿔도 답이 같으니 **아무 순서로나** 그려도 된다.

::: try
[[더하기|blend=0]] [[그 중간|blend=0.4]] [[덮기|blend=1]]
:::

셋 사이를 오가는 데에 설정을 바꾸지 않았다. 색에 알파를 미리 곱해 두면, 내보내는 알파가 0일 때는 더하기가 되고 그대로일 때는 덮기가 된다. [미리 곱한 알파](#/works/blending)의 쓸모다. 불꽃과 연기를 한 번에 섞어 그릴 수 있다.

::::

:::: step sort 덮으려면 순서가 필요하다

## 8. 연기는 덮는다. 그러면 순서가 필요하다

연기는 뒤를 가린다. 파란 연기와 주황 연기가 엇갈려 오르는데, 카메라가 돌아도 겹친 모양이 어색하다. **아무 순서로나 덮어서** 뒤에 있어야 할 것이 앞에 칠해졌다.

::: try
[[아무 순서로|sorted=0]] [[먼 것부터|sorted=1]]
:::

먼 것부터 그리면 제대로 겹친다. 이 예제는 알갱이마다 "나보다 먼 것이 몇 개인가"를 세어 순서를 정한다. 짧고 알기 쉽지만 수의 **제곱**만큼 일하므로 천 개쯤이 알맞다. 많을 때는 GPU에 맞는 바이토닉 정렬이나 기수 정렬을 쓴다.

::::

:::: step soft 바닥에 잘린 자국

## 9. 바닥에 잘린 자국

연기를 무겁게 해서 바닥에 깔았다. 연기의 밑이 **칼로 자른 듯** 뚝 끊긴다. 연기는 부피인 척하는 평평한 사각형이라, 바닥을 뚫고 들어간 만큼 잘려 나간다.

::: try
[[그대로|soft=0]] [[흐리기|soft=1]] · 크기: [[0.2|size=0.2]] [[0.34|size=0.34]] [[0.6|size=0.6]]
:::

바닥과 가까울수록 투명하게 하면 자국이 사라진다. 뒤에 있는 것까지의 거리에서 자기까지의 거리를 뺀 값이 작으면 흐리는 것이다. 보통은 이미 그려 둔 [깊이 버퍼](#/works/depth-buffer)에서 그 거리를 읽는다. 이렇게 하는 것을 **소프트 파티클**이라고 한다.

::::

:::: step overdraw 겹쳐 그리는 값

## 10. 비싼 것은 수가 아니라 넓이다

픽셀마다 몇 번을 겹쳐 그렸는지를 밝기로 보였다. 알갱이는 천 개뿐인데 가운데의 픽셀은 수십 번을 다시 칠했다. 화면을 가득 채우는 연기 속에 들어가면 게임이 버벅이는 까닭이다.

::: try
크기: [[0.1|size=0.1]] [[0.22|size=0.22]] [[0.5|size=0.5]] · 수: [[256|count=8]] [[1024|count=10]] [[2048|count=11]] · [[겹친 수|shape=2]] [[그림|shape=1]]
:::

크기를 두 배로 하면 칠하는 픽셀은 네 배가 된다. 그래서 연기만 **작은 화면에 따로 그려** 늘려 붙이기도 한다. 물체와 맞닿는 가장자리에서 낮은 해상도가 드러나지 않게 손봐야 한다.

::::

:::: step curl 소용돌이

## 11. 뭉치지 않는 흐름

연기가 굽이치게 하려면 자리마다 다른 쪽으로 밀어야 한다. [노이즈](#/works/noise)로 만든 언덕을 떠올려 보자. 자리마다 비탈의 방향이 있다.

::: try
[[비탈 아래로|curl=0]] [[비탈을 따라|curl=1]]
:::

**비탈 아래로** 밀면 알갱이가 골짜기에 모두 모여 버린다. 흐름은 엉키고 나머지는 텅 빈다. **비탈을 따라 옆으로**, 곧 높이가 같은 선을 따라 밀면 빙글빙글 돌 뿐 어디에도 모이지 않는다. 물이나 공기가 한곳에 뭉치지 않는 것과 닮았다.

이렇게 만든 흐름을 **컬 노이즈**라고 한다. 로버트 브리드슨과 동료들이 2007년에 소개했다. 진짜 유체를 풀지 않고도 그럴듯한 소용돌이가 나온다.

::::

:::: step many 수십만 개

## 12. 수십만 개를 한꺼번에

26만 개다. 알갱이들이 서로를 보지 않으니 **모두 따로따로** 셈할 수 있다. GPU가 가장 잘하는 일이다. 컴퓨트 셰이더가 알갱이를 예순네 개씩 묶어 한꺼번에 움직이고, 그 결과를 CPU로 가져오지 않고 곧바로 그린다.

::: try
수: [[8천|count=13]] [[6만 5천|count=16]] [[26만|count=18]] [[52만|count=19]]
:::

휴대폰에서 버벅인다면 수를 줄이자.

::::

:::: step free 직접 만져 보기

## 13. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

::: try
[[눈처럼|gravity=0.4,drag=3,life=8,stretch=0,wind=0.6,count=12]] [[화산|gravity=6,count=16,life=4]] [[연기|scene=1,count=10,life=4,size=0.22,stretch=0,drag=0.6,gravity=-0.4,blend=1]] [[빛의 궤도|scene=2,count=14,size=0.012,stretch=0]] [[흐름|scene=3,count=15,life=5,size=0.006,stretch=1.5]]
:::

::::

## 정리

| 하는 일 | 방법 |
|---|---|
| 태어나기와 죽기 | 정해 둔 자리를 돌려쓴다 |
| 움직이기 | 힘으로 속도를 고치고, 그 새 속도로 자리를 옮긴다 |
| 그리기 | 눈을 마주 보는 사각형 |
| 불빛 | 더한다. 순서가 상관없다 |
| 연기 | 덮는다. 먼 것부터 |
| 굽이치기 | 컬 노이즈 |

- 규칙은 단순하게, 수는 많게.
- 시간은 같은 길이의 걸음으로 나눈다.
- 비용은 알갱이의 수보다 칠하는 넓이가 정하는 때가 많다.

## 주의할 점과 한계

- **알갱이끼리는 부딪히지 않는다.** 서로를 보게 하려면 가까운 것을 [빨리 찾는 구조](#/works/particle-water)가 필요하다. 다음 장들이 이것과 이어진다.
- **바닥에 튀는 것은 높이가 0인지만 본다.** 실제 장면에서는 깊이 버퍼를 읽거나 거리 함수와 부딪히게 한다.
- **연기에 빛이 들지 않는다.** 여기서는 색을 정해 두었다. 그늘진 연기를 원하면 [볼륨 렌더링](#/works/volume-rendering)의 셈을 빌려야 한다.
- **모든 자리를 늘 그린다.** 태어나지 않은 것은 화면 밖으로 보냈을 뿐이다. 실제 엔진은 산 것과 빈자리의 목록을 따로 두고 산 것만 그린다.

## 이 예제의 구현

알갱이를 움직이는 컴퓨트 셰이더다. 그리는 셰이더는 따로 있다.

```
{{shader}}
```

## 더 나아가기

산 것과 죽은 것의 목록을 GPU가 스스로 관리하고, 그릴 수까지 [GPU가 정하게](#/works/gpu-driven) 하면 CPU는 "몇 개를 뿌려라"라고만 하면 된다. 유니티의 비주얼 이펙트 그래프가 이런 방식으로 수백만 개를 다룬다. 알갱이들이 서로를 보게 하면 또 다른 세계가 열린다. 크레이그 레이놀즈가 1986년에 만든 보이드는 떨어지기, 방향 맞추기, 모이기의 세 규칙만으로 새 떼를 만들었다.

::: silent
- [William Reeves — Particle Systems](https://www.cs.princeton.edu/courses/archive/spr15/cos426/papers/Reeves83.pdf): 1983년의 논문
- [Gareth Thomas — Compute-Based GPU Particle Systems](https://media.gdcvault.com/GDC2014/Presentations/Gareth_Thomas_Compute-based_GPU_Particle.pdf): 빈자리 목록, 정렬, 깊이 버퍼와의 충돌
- [Robert Bridson 외 — Curl-Noise for Procedural Fluid Flow](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph2007-curlnoise.pdf): 물체를 비켜 가는 흐름까지
- [Glenn Fiedler — Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/): 같은 길이의 걸음으로 셈하기
- [GPU Gems 3 — High-Speed, Off-Screen Particles](https://developer.nvidia.com/gpugems/gpugems3/part-iv-image-effects/chapter-23-high-speed-screen-particles): 작은 화면에 그리기
- [Craig Reynolds — Boids](https://www.red3d.com/cwr/boids/): 떼 지어 움직이기
- [WebGPU Fundamentals — Compute Shader Basics](https://webgpufundamentals.org/webgpu/lessons/webgpu-compute-shaders.html): 컴퓨트 셰이더의 기초
:::

## 근거와 참고 자료

2026년 12월 29일에 본문의 서술을 아래 출처와 대조했다. 궤도가 벌어지는 모습, 비탈 아래로 밀면 뭉치는 모습은 이 예제에서 직접 본 것이다. 픽셀을 수십 번 다시 칠한다는 것은 알갱이의 크기와 수로 어림한 것이고 재지는 않았다.

::: silent
- [Reeves (1983)](https://www.cs.princeton.edu/courses/archive/spr15/cos426/papers/Reeves83.pdf): 알갱이의 속성, 태어나고 죽기, 영화에 쓴 이야기
- [Gaffer On Games — Integration Basics](https://gafferongames.com/post/integration_basics/): 두 가지 순서
- [Wikipedia — Semi-implicit Euler method](https://en.wikipedia.org/wiki/Semi-implicit_Euler_method): 에너지가 거의 지켜진다는 것
- [Fiedler — Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/): 시간을 모아 두었다가 나누기
- [Microsoft Learn — Alpha Blending, Part 3](https://learn.microsoft.com/en-us/archive/blogs/etayrien/alpha-blending-part-3): 더하기는 순서가 상관없다는 것
- [Shawn Hargreaves — Premultiplied alpha](https://shawnhargreaves.com/blog/premultiplied-alpha.html): 더하기와 덮기를 한 설정으로
- [NVIDIA — Soft Particles](https://developer.download.nvidia.com/whitepapers/2007/SDK10/SoftParticles_hi.pdf): 깊이의 차이로 흐리기
- [GPU Gems 3, 23장](https://developer.nvidia.com/gpugems/gpugems3/part-iv-image-effects/chapter-23-high-speed-screen-particles): 겹쳐 그리는 값
- [Bridson 외 (2007)](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph2007-curlnoise.pdf): 뭉치지 않는 까닭
- [Thomas (2014)](https://media.gdcvault.com/GDC2014/Presentations/Gareth_Thomas_Compute-based_GPU_Particle.pdf): 목록과 정렬
- [Unity — Choosing your particle system](https://docs.unity3d.com/Manual/ChoosingYourParticleSystem.html): 수백만 개
- [Craig Reynolds — Boids](https://www.red3d.com/cwr/boids/): 세 규칙
:::
