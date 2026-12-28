<!-- MSAA, FXAA, TAA 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 자리표시자에는 post.wgsl 전체가 들어간다. -->

::: lead
[앞 장](#/works/sampling-theory)의 답은 단순했다. 픽셀마다 여러 번 재서 평균을 내라. 문제는 값이다. 네 번 재면 네 배가 든다. 이 장은 그 값을 아끼는 방법 셋을 본다. **모서리에서만** 여러 번 재거나, **다 그린 그림에서** 계단을 찾아 다듬거나, **지난 프레임에서** 샘플을 빌려 온다. 저마다 잘 고치는 것과 못 고치는 것이 다르다. 이 예제는 흉내가 아니라 실제로 그 방법들로 그린다.
:::

:::: step none 다듬지 않은 그림

## 1. 다듬지 않은 그림

픽셀을 크게 해서 그렸다. 이 장면에는 저마다 다르게 말썽을 부리는 것들이 들어 있다.

- **상자의 변, 가는 기둥, 전깃줄**: 도형의 모서리다. 전깃줄은 픽셀보다 가늘어서 토막이 났다.
- **체크무늬 바닥**: 도형은 네모 하나뿐이고 무늬는 셰이더가 계산한다. 먼 곳이 어지럽다.
- **초록 그물**: 도형은 네모난 판 하나이고, 구멍은 셰이더가 "여기는 그리지 마라"라고 해서 뚫었다.
- **파란 공**: 표면의 잔물결 때문에 하이라이트가 픽셀보다 잘게 부서진다.

::: try
픽셀의 크기: [[2|pix=2]] [[4|pix=4]] [[8|pix=8]] · [[움직이기|move=1]] [[멈추기|move=0]]
:::

::::

:::: step ssaa 전부 네 번

## 2. SSAA: 전부 네 번

가로세로 두 배로 그려서 줄였다. 픽셀마다 색을 **네 번 계산**해서 평균을 낸 것이다. 슈퍼샘플링 안티에일리어싱, 줄여서 SSAA다.

::: try
방법: [[다듬지 않음|method=0]] [[SSAA|method=1]]
:::

모서리도, 바닥도, 그물도, 하이라이트도 모두 나아졌다. 가리는 것이 없다. 대신 색 계산이 네 배다. 셰이더가 무거운 장면에서는 감당하기 어렵다.

::::

:::: step msaa 덮였는지만 네 번

## 3. MSAA: 덮였는지만 네 번

멀티샘플링, MSAA는 이렇게 아낀다. 픽셀마다 샘플 자리는 넷을 두되, 자리마다 따로 하는 것은 **도형이 덮었는가**와 **깊이가 앞인가**뿐이다. 비싼 색 계산은 삼각형 하나가 픽셀 하나를 덮을 때 **한 번**만 하고, 그 색을 덮인 자리들에 나눠 준다. 다 그린 뒤에 네 자리의 색을 평균 낸다.

::: try
방법: [[다듬지 않음|method=0]] [[SSAA|method=1]] [[MSAA|method=2]]
:::

상자의 변과 기둥과 전깃줄이 SSAA만큼 매끄럽다. 삼각형의 안쪽에서는 네 자리가 모두 같은 삼각형에 덮이므로 색 계산이 한 번이다. 두 삼각형이 만나는 픽셀에서만 두 번이 된다.

이 기능은 그래픽 카드에 들어 있다. WebGPU에서는 파이프라인과 텍스처의 샘플 수를 4로 하고, 평균을 받을 텍스처를 일러 주면 된다. 고를 수 있는 수는 1과 4 둘뿐이다.

::::

:::: step msaaFail MSAA가 못 고치는 것

## 4. MSAA가 못 고치는 것

카메라를 움직이게 했다. 변은 매끄러운데 **바닥의 먼 곳, 그물, 공의 하이라이트**는 그대로 지글거린다.

모두 삼각형의 **안쪽에서** 벌어지는 일이기 때문이다. 바닥의 무늬도 하이라이트도 셰이더가 만든 것이고, MSAA는 셰이더를 한 번만 돌린다. 그물의 구멍은 셰이더가 픽셀을 통째로 버려서 만든 것이라, 네 자리가 함께 버려지거나 함께 남는다.

샘플마다 셰이더를 돌리게 할 수도 있다. 그러면 고쳐지지만 SSAA와 같은 값을 치른다.

::::

:::: step a2c 알파를 덮인 정도로

## 5. 그물 고치기: 알파를 덮인 정도로

그물은 따로 고칠 길이 있다. 셰이더가 "그린다, 안 그린다"를 딱 잘라 정하는 대신 **얼마나 덮였는지**를 알파로 내놓는다. 그래픽 카드가 그 값을 보고 네 자리 가운데 몇 자리를 칠할지 정한다. 알파가 절반이면 두 자리를 칠한다. 이름은 알파 투 커버리지다.

::: try
알파를 덮인 정도로: [[끔|a2c=0]] [[켬|a2c=1]]
:::

그물의 가장자리가 부드러워졌다. 자리가 넷뿐이라 단계는 거칠다. 나뭇잎이나 철망처럼 구멍 난 그림을 많이 쓰는 장면에서 요긴하다.

::::

:::: step fxaa 다 그린 그림에서

## 6. FXAA: 다 그린 그림에서 계단 찾기

전혀 다른 길이다. 도형은 잊고 **완성된 그림 한 장만** 본다. 이름은 FXAA이고, 2009년에 엔비디아의 티모시 로티스가 만들었다.

1. 픽셀마다 위아래 양옆의 밝기를 견준다. 차이가 작으면 그대로 둔다.
2. 차이가 크면 가장자리다. 가로로 누운 것인지 세로로 선 것인지 정한다.
3. 가장자리를 따라 **양쪽으로 걸어가며** 끝을 찾는다. 계단 한 칸의 길이를 재는 것이다.
4. 계단의 끝에 가까울수록 건너편 이웃의 색을 많이 섞는다.

주황으로 칠한 곳이 가장자리로 찾은 픽셀이다. 밝을수록 많이 섞는다. 바닥의 무늬와 공의 하이라이트도 잡힌 것을 보자. 그림만 보므로 무엇이 도형의 모서리인지 가리지 않는다.

::::

:::: step fxaaResult FXAA의 결과

## 7. FXAA의 결과

::: try
방법: [[다듬지 않음|method=0]] [[MSAA|method=2]] [[FXAA|method=3]]
:::

상자의 변이 부드러워졌다. 화면 전체에 셰이더 한 번이라 **싸고**, 이미 있는 렌더러의 끝에 끼워 넣기만 하면 된다. [디퍼드 렌더링](#/works/deferred)처럼 MSAA를 쓰기 어려운 구조에서도 된다.

그런데 전깃줄을 보자. **여전히 토막이다**. 그림에 없는 것은 되살릴 수 없다. 이미 잰 샘플만 갖고 다듬을 뿐 새로 재지 않기 때문이다. 그리고 진짜 무늬도 계단으로 여겨서 살짝 흐리게 만든다. 그래서 글자나 메뉴는 이것을 건 **뒤에** 그린다.

::::

:::: step taa 시간에 나눠 찍기

## 8. TAA: 시간에 나눠 찍는다

샘플 열여섯 개가 필요한데 한 프레임에 다 찍을 수 없다면, **열여섯 프레임에 나눠** 찍으면 된다. 프레임마다 장면 전체를 픽셀 하나보다 작은 거리만큼 흔들어서 매번 다른 자리를 잰다. 그리고 지난 프레임까지 모은 그림과 섞는다. 이번 것을 십 퍼센트, 지난 것을 구십 퍼센트쯤 쓴다.

::: try
자리 흔들기: [[끔|jitter=0]] [[켬|jitter=1]] · 방법: [[다듬지 않음|method=0]] [[SSAA|method=1]] [[TAA|method=4]]
:::

멈춘 장면에서는 결과가 놀랍다. 모서리, 바닥, 그물, 하이라이트가 모두 가라앉고 전깃줄도 이어진다. 프레임마다의 색 계산은 픽셀 하나에 **한 번**이다. 흔들기를 끄면 같은 자리만 되풀이해서 재므로 아무 소용이 없다.

::::

:::: step smear 번짐

## 9. 움직이면 번진다

카메라와 바람개비를 움직였다. 바람개비 날개에 **꼬리**가 생기고 상자의 가장자리가 겹쳐 보인다. 지난 그림의 같은 자리에는 **다른 것이** 있었기 때문이다. 이것을 고스팅이라고 한다. 유령처럼 따라붙는다는 뜻이다.

::::

:::: step follow 움직임 따라가기

## 10. 고치기 하나: 움직임을 따라간다

장면을 그릴 때 픽셀마다 "이 자리는 앞 프레임에 화면의 **어디에** 있었는가"를 함께 적어 둔다. 앞 프레임의 카메라 행렬과 물체의 지난 자세로 계산할 수 있다. 섞을 때는 같은 자리가 아니라 **그 자리에서** 지난 색을 가져온다.

::: try
움직임 따라가기: [[끔|follow=0]] [[켬|follow=1]]
:::

상자와 기둥이 또렷해졌다. 그런데 날개가 지나간 뒤에는 아직 자국이 남는다. 날개에 **가려져 있던** 배경은 지난 그림의 어디에도 없다. 따라가 봐야 엉뚱한 색이다.

::::

:::: step clamp 믿을 수 없으면 버린다

## 11. 고치기 둘: 이웃의 범위로 자른다

지난 색이 믿을 만한지를 따져 본다. 이번 프레임에서 둘레의 **아홉 픽셀**을 보고 색의 범위를 구한다. 지난 색이 그 범위를 벗어나면 지금 장면에 없는 색일 것이다. 범위 안으로 잘라 넣는다.

::: try
이웃의 범위로 자르기: [[끔|clamp=0]] [[켬|clamp=1]]
:::

꼬리가 사라졌다. 대신 치르는 것이 있다. 전깃줄을 보자. 끊어졌다 이어졌다 하며 **깜빡인다**. 이번 프레임의 샘플이 줄을 빗맞히면 둘레에는 하늘색뿐이고, 모아 둔 줄의 색이 "없는 색"으로 몰려 잘려 나간다. 번짐을 막는 것과 가는 것을 지키는 것이 서로 부딪친다. TAA를 다듬는 일의 대부분이 이 사이에서 균형을 잡는 일이다.

::::

:::: step free 직접 만져 보기

## 12. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

::: try
방법: [[없음|method=0]] [[SSAA|method=1]] [[MSAA|method=2]] [[FXAA|method=3]] [[TAA|method=4]] · 픽셀의 크기: [[1|pix=1]] [[2|pix=2]] [[4|pix=4]]
:::

- 픽셀의 크기를 1로 하면 실제 화면의 크기로 견줄 수 있다. 차이가 작아 보이지만 움직이면 드러난다.
- TAA에서 이번 프레임의 무게를 낮추면 잔잔해지고 느리게 반응한다. 높이면 그 반대다.

::::

## 정리

| 방법 | 무엇을 더 하는가 | 도형의 모서리 | 셰이더가 만든 무늬 | 픽셀보다 가는 것 | 탈 |
|---|---|---|---|---|---|
| SSAA | 색 계산까지 네 번 | 좋음 | 좋음 | 좋음 | 비싸다 |
| MSAA | 덮임과 깊이만 네 번 | 좋음 | 그대로 | 좋음 | 메모리, 디퍼드와 안 맞음 |
| FXAA | 다 그린 그림에 한 번 | 꽤 좋음 | 조금 | 못 고침 | 무늬가 흐려진다 |
| TAA | 지난 프레임과 섞기 | 좋음 | 좋음 | 움직이면 깜빡임 | 번짐, 흐림 |

- 새로 재는 방법(SSAA, MSAA, TAA)과 이미 잰 것을 다듬는 방법(FXAA)은 뿌리가 다르다. 뒤의 것은 없는 것을 되살리지 못한다.
- 요즘의 게임에서는 TAA와 그 후손이 널리 쓰인다. 다른 후처리의 잡음까지 함께 가라앉혀 주기 때문이다.

## 주의할 점과 한계

- **십 퍼센트는 정해진 값이 아니다.** 흔히 쓰는 값일 뿐이고 장면과 프레임 수에 맞춰 조절한다.
- **평균을 내는 순서가 중요하다.** 아주 밝은 것과 어두운 것이 만나는 모서리를 HDR 값 그대로 평균 내면, 밝은 쪽이 이겨서 계단이 남는다. 톤 매핑을 한 셈 치고 무게를 두어 평균 낸다.
- **FXAA는 거꾸로 톤 매핑 뒤에 건다.** 사람이 느끼는 밝기로 견주어야 하므로 화면에 맞춘 값을 받는다. 이 예제는 밝기의 제곱근으로 대신했다.
- **이 예제의 FXAA는 단순하게 다시 쓴 것이다.** 생각의 뼈대만 따랐고, 픽셀보다 작은 티를 지우는 단계는 뺐다.
- **이 예제의 TAA도 기본형이다.** 자를 때는 자르지 않고 범위의 가운데 쪽으로 끌어오는 방법, 평균과 표준편차로 범위를 정하는 방법, 움직임을 이웃에서 빌려 오는 방법이 더 있다.
- **움직임을 모르는 것은 번진다.** 유리에 비친 상, 움직이는 텍스처, 불꽃 같은 것은 움직임을 제대로 적기 어렵다.

## 이 예제의 구현

FXAA와 TAA를 하는 셰이더다. MSAA에는 셰이더가 따로 없다. 파이프라인의 샘플 수를 4로 하는 것이 전부다.

```
{{shader}}
```

## 더 나아가기

지난 프레임에서 샘플을 빌려 올 수 있다면, 아예 **작게 그려서** 모자란 픽셀까지 빌려 오면 어떨까. DLSS, FSR 2, XeSS가 그렇게 한다. 낮은 해상도로 그리되 자리를 흔들고, 여러 프레임의 샘플을 모아 높은 해상도의 그림을 만든다. 어느 지난 색을 믿을지 고르는 일을 DLSS는 신경망에 맡기고, FSR 2는 사람이 짠 규칙으로 한다.

다 그린 그림을 다듬는 쪽에도 갈래가 있다. SMAA는 가장자리의 모양을 더 꼼꼼히 가려내고, 원하면 MSAA나 지난 프레임까지 함께 쓴다.

::: silent
- [Matt Pettineo — A Quick Overview of MSAA](https://therealmjp.github.io/posts/msaa-overview/): MSAA가 실제로 하는 일
- [WebGPU Fundamentals — Multisampling](https://webgpufundamentals.org/webgpu/lessons/webgpu-multisampling.html): WebGPU에서 MSAA 켜기
- [Timothy Lottes — FXAA](https://developer.download.nvidia.com/assets/gamedev/files/sdk/11/FXAA_WhitePaper.pdf): 만든 사람이 쓴 설명
- [SMAA](https://www.iryoku.com/smaa/): 논문과 코드
- [Brian Karis — High Quality Temporal Supersampling](https://de45xmedrsdbp.cloudfront.net/Resources/files/TemporalAA_small-59732822.pdf): 언리얼 엔진의 TAA 발표
- [Yang, Liu, Salvi — A Survey of Temporal Antialiasing Techniques](http://behindthepixels.io/assets/files/TemporalAA.pdf): TAA의 문제와 해법을 모은 글
- [Playdead — Temporal Reprojection Anti-Aliasing](https://github.com/playdeadgames/temporal): 게임 인사이드의 TAA 코드
- [FSR 2](https://gpuopen.com/fidelityfx-superresolution-2/): 공개된 시간 업스케일러
:::

## 근거와 참고 자료

2026년 12월 28일에 본문의 서술을 아래 출처와 대조했다. MSAA의 동작은 블로그와 위키백과로, WebGPU의 샘플 수가 1과 4뿐이라는 것은 명세의 텍스처 부분과 WebGPU Fundamentals로 확인했다. TAA가 요즘 게임에서 널리 쓰인다는 것과 표의 "좋음, 꽤 좋음" 같은 평가는 이 예제의 화면을 보고 정리한 것이다.

::: silent
- [Matt Pettineo — A Quick Overview of MSAA](https://therealmjp.github.io/posts/msaa-overview/): 덮임과 깊이는 샘플마다, 색은 삼각형마다 한 번, HDR 값을 평균 낼 때의 문제
- [Multisample anti-aliasing — Wikipedia](https://en.wikipedia.org/wiki/Multisample_anti-aliasing): 셰이더에서 버리는 픽셀에는 효과가 없다는 것
- [WebGPU 명세](https://gpuweb.github.io/gpuweb/), [MDN — beginRenderPass](https://developer.mozilla.org/en-US/docs/Web/API/GPUCommandEncoder/beginRenderPass), [MDN — createRenderPipeline](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipeline): 샘플 수, 평균을 받을 텍스처, 알파 투 커버리지
- [WebGPU Fundamentals — Multisampling](https://webgpufundamentals.org/webgpu/lessons/webgpu-multisampling.html): 샘플마다 셰이더를 돌리는 법
- [Timothy Lottes (2009)](https://developer.download.nvidia.com/assets/gamedev/files/sdk/11/FXAA_WhitePaper.pdf): 밝기 차이 검사, 가로세로 판정, 가장자리의 끝 찾기, 톤 매핑 뒤와 메뉴 앞에 건다는 것
- [SMAA (2012)](https://www.iryoku.com/smaa/): 가장자리 모양 가려내기, 다른 방법과 함께 쓰기
- [Brian Karis (2014)](https://de45xmedrsdbp.cloudfront.net/Resources/files/TemporalAA_small-59732822.pdf): 자리 흔들기, 움직임 따라가기, 이웃의 범위로 자르기, 번짐과 깜빡임
- [Marco Salvi (2016)](https://developer.download.nvidia.com/gameworks/events/GDC2016/msalvi_temporal_supersampling.pdf): 십 퍼센트와 구십 퍼센트, 평균과 표준편차로 범위 정하기
- [Yang, Liu, Salvi (2020)](https://research.nvidia.com/labs/rtr/publication/yang2020survey): 모으기와 믿을 만한지 따지기라는 두 부분
- [DLSS 2.0](https://www.nvidia.com/en-us/geforce/news/nvidia-dlss-2-0-a-big-leap-in-ai-rendering/), [FSR 2](https://gpuopen.com/fidelityfx-superresolution-2/), [XeSS](https://www.intel.com/content/www/us/en/developer/articles/technical/xess-sr-developer-guide.html): 지난 프레임을 써서 해상도를 높인다는 것
:::
