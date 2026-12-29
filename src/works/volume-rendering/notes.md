<!-- 볼륨 렌더링과 참여 매질 설명 글. 문법은 vite-plugin-notes.ts 의 머리말과 README 참고. 끝의 자리표시자에는 volume.wgsl 전체가 들어간다. -->

::: lead
지금까지 빛은 표면에서만 튀었다. 표면과 표면 사이는 텅 비었다고 쳤다. 그런데 구름과 안개와 불꽃에는 **표면이 없다**. 작은 알갱이가 떠 있고, 빛은 그 속을 지나며 조금씩 막히고 튄다. 이런 것을 **참여 매질**이라고 한다. 빛의 여행에 끼어든다는 뜻이다.
:::

:::: step scene 표면이 없는 물체

## 1. 표면이 없는 물체

구름 한 덩이다. 끌면 둘러볼 수 있다. 어디부터가 구름인지 가장자리를 짚을 수 없고, 얇은 곳은 뒤의 하늘이 비친다. 볕을 받는 쪽은 희고 반대쪽은 그늘졌다.

삼각형으로는 그리기 어렵다. 대신 **"이 자리에 알갱이가 얼마나 짙게 있는가"** 를 돌려주는 함수를 두고, 픽셀마다 광선을 따라 구름 속을 걸어간다.

::::

:::: step beam 빛줄기 하나

## 2. 빛줄기 하나가 안개를 지난다

왼쪽에서 들어온 빛이 안개를 지나 오른쪽의 눈으로 간다. 안개를 열 칸으로 나누고, 칸을 지날 때마다 살아남은 빛을 아래에 막대로 그렸다. 붉은 부분이 그 칸에서 잃은 몫이다.

첫 칸에서 많이 잃고 뒤로 갈수록 적게 잃는다. 칸마다 일정한 **양**이 아니라 일정한 **비율**을 잃기 때문이다. 남은 것이 적으면 잃는 것도 적다.

::: try
짙기: [[2|density=2]] [[6|density=6]] [[12|density=12]] [[30|density=30]]
:::

비율로 줄어드는 것을 끝없이 잘게 나누면 지수 함수가 된다.

$$T = e^{-\sigma_t d}$$

$d$는 지나온 거리, $\sigma_t$는 매질이 빛을 막는 세기다. 남는 비율 $T$를 **투과율**이라고 하고, 이 법칙을 비어–람베르트 법칙이라고 한다. 쓸모 있는 성질이 하나 있다. 두 구간을 이어 지나면 투과율을 **곱하면** 된다. 그래서 조금씩 걸어가며 곱해 나갈 수 있다.

::::

:::: step absorb 빛을 먹기만 하면

## 3. 빛을 먹기만 하면

똑같은 구름인데 알갱이가 빛을 삼키기만 하고 튕기지 않게 했다. 뒤의 하늘이 가려지기만 하니 새까만 그을음이 된다.

::: try
부딪힌 빛이 튀는 비율: [[0|albedo=0]] [[0.5|albedo=0.5]] [[0.9|albedo=0.9]] [[1|albedo=1]]
:::

빛이 막히는 까닭은 두 가지다. 알갱이에 **먹히거나**, 부딪혀 **다른 쪽으로 튀거나**. 어느 쪽이든 원래 가던 길에서는 사라진다. 부딪힌 것 가운데 튀는 쪽의 비율이 이 매질의 알베도다. 구름의 물방울은 눈에 보이는 빛을 거의 먹지 않아서 1에 아주 가깝다.

::::

:::: step scatter 빛이 튄다

## 4. 튀어 들어오는 빛

다른 쪽으로 튀어 나가는 빛이 있으면, 거꾸로 다른 곳에서 오다가 **눈 쪽으로 튀어 들어오는** 빛도 있다. 구름이 희게 보이는 것은 그 빛 덕이다. 걸음마다 이렇게 셈한다.

1. 이 자리에 해가 얼마나 드는가.
2. 그 가운데 얼마가 눈 쪽으로 튀는가. 짙을수록 많이 튄다.
3. 그 빛이 눈까지 오는 동안 얼마나 살아남는가. 지금까지 곱해 온 투과율이다.

이것을 다 더한다. 그런데 이 화면의 구름은 납작한 종이 같다. 구름 **어디에나 해가 똑같이 든다**고 쳤기 때문이다.

::::

:::: step shadow 제 몸의 그림자

## 5. 제 몸이 드리우는 그림자

해의 빛도 구름을 뚫고 와야 한다. 그래서 걸음마다 멈춰 서서 **해 쪽으로 한 번 더 걸어** 얼마나 짙은지를 재고, 그만큼 어둡게 했다. 그제야 덩어리가 생겼다.

::: try
구름 속 그림자: [[켬|shadow=1]] [[끔|shadow=0]] · 짙기: [[6|density=6]] [[24|density=24]] [[40|density=40]]
:::

값이 비싸다. 눈에서 예순네 걸음을 걷고 걸음마다 해 쪽으로 일곱 걸음을 걸으니, 픽셀 하나에 짙기를 많게는 오백 번쯤 잰다. 짙기가 0인 자리는 건너뛰고, 뒤가 거의 가려졌으면 그만 걷는다.

::::

:::: step phase 어느 쪽으로 튀는가

## 6. 어느 쪽으로 튀는가

구름 뒤에 해가 있다. 구름의 얇은 **가장자리가 은빛으로** 빛난다. 물방울에 부딪힌 빛은 사방으로 고르게 튀지 않고 가던 쪽, 곧 **앞으로** 많이 튄다. 그래서 해를 마주 보면 얇은 곳이 유난히 밝다.

::: try
앞으로 튀는 성질: [[뒤로 -0.4|g=-0.4]] [[고르게 0|g=0]] [[0.6|g=0.6]] [[0.8|g=0.8]] · 해: [[등 뒤|sun=0]] [[옆|sun=90]] [[맞은편|sun=165]]
:::

방향마다 튀는 비율을 적은 함수를 **위상 함수**라고 한다. [표면의 BRDF](#/works/rendering-equation)가 하던 일을 매질에서 맡는다. 가장 널리 쓰는 것은 헤니에이와 그린스타인의 식이다. 두 사람이 1941년에 별 사이의 먼지를 다루며 만들었는데, 수 하나로 뒤로 튀는 것부터 앞으로 튀는 것까지 나타낸다.

$$p(\theta) = \frac{1}{4\pi}\,\frac{1 - g^2}{(1 + g^2 - 2g\cos\theta)^{3/2}}$$

$\theta$는 빛이 꺾인 각이다. $g$가 0이면 고르게, 1에 가까울수록 앞으로 튄다.

::::

:::: step multi 여러 번 튄다

## 7. 여러 번 튄다

지금까지는 빛이 구름 속에서 **한 번만** 튄다고 쳤다. 그러면 짙은 구름의 그늘이 먹구름처럼 시커메진다.

::: try
여러 번 튀는 빛: [[흉내 내기|multi=1]] [[한 번만|multi=0]]
:::

진짜 구름에서는 빛이 수십 번씩 튀며 깊은 곳까지 스민다. 먹히는 빛이 거의 없으니 돌고 돌아 결국 밖으로 나온다. 구름이 환한 까닭이다. 그것을 다 좇으려면 [패스 트레이싱](#/works/path-tracing)을 해야 한다.

실시간에서는 꾀를 쓴다. 한 번 튄 빛의 식을 몇 번 더 더하되, 더할 때마다 **세기는 약하게, 막히는 정도도 약하게, 방향은 더 고르게** 한다. 여러 번 튄 빛이 가질 법한 성질만 흉내 낸 것이고, 물리로 풀어낸 값은 아니다.

::::

:::: step room 빛줄기가 보인다

## 8. 빛줄기가 보인다

창으로 볕이 드는 방이다. 빛줄기는 원래 옆에서 보이지 않는다. 눈으로 들어오지 않기 때문이다. 방 안에 먼지가 떠 있으면 지나가던 빛의 일부가 눈 쪽으로 튀어, **빛이 지나는 길**이 드러난다.

::: try
먼지: [[없음|density=0]] [[3|density=3]] [[8|density=8]] [[20|density=20]] · 그림자: [[켬|shadow=1]] [[끔|shadow=0]]
:::

셈은 구름과 똑같다. 걸음마다 "여기서 해가 보이는가"를 묻는다. 이 예제는 창을 지나는지 식으로 알아내지만, 게임에서는 이미 만들어 둔 [섀도 맵](#/works/shadow-mapping)을 들여다본다.

::::

:::: step march 걸음이 성기면

## 9. 걸음이 성기면

걸음을 열 번으로 줄였다. 빛줄기가 **썬 무처럼 토막** 났다. 광선 위의 열 곳에서만 물었으니, 창살의 그림자가 열 겹으로 겹쳐 보인다.

::: try
걸음 수: [[5|steps=5]] [[10|steps=10]] [[30|steps=30]] [[100|steps=100]]
:::

걸음을 늘리면 되지만 느려진다.

::::

:::: step jitter 흩뜨리기

## 10. 줄무늬를 지직거림으로

똑같이 열 걸음인데 **첫걸음의 자리를 픽셀마다 다르게** 했다. 층이 사라지고 고운 지직거림이 남았다.

::: try
흩뜨리기: [[켬|jitter=1]] [[끔|jitter=0]] · 걸음 수: [[5|steps=5]] [[10|steps=10]] [[30|steps=30]]
:::

틀린 정도는 비슷한데, 눈은 가지런한 줄에는 예민하고 고른 지직거림에는 너그럽다. 게다가 지직거림은 지울 수 있다. 이웃 픽셀끼리 흐리거나 지난 프레임들과 섞으면 된다. [블루 노이즈](#/works/low-discrepancy)가 여기서 다시 쓰인다.

::::

:::: step flame 스스로 빛난다

## 11. 스스로 빛나는 매질

불꽃은 빛을 튕기는 것이 아니라 **스스로 낸다**. 걸음마다 해의 빛 대신 그 자리의 뜨거움에 맞는 색을 더했다. 뜨거운 가운데는 노랗고, 식어 가는 가장자리는 붉다.

이로써 매질이 빛에게 하는 일 네 가지가 다 나왔다.

- **먹는다.** 빛이 열로 바뀐다.
- **튕겨 내보낸다.** 가던 길에서 벗어난다.
- **튕겨 들인다.** 다른 데서 오던 빛이 이 길로 든다.
- **낸다.** 스스로 빛난다.

앞의 둘은 투과율로, 뒤의 둘은 더하는 빛으로 셈한다.

::::

:::: step free 직접 만져 보기

## 12. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

- "걸음 안의 흐려짐까지 치기"를 끄고 짙기를 올린 뒤 걸음을 줄이면, 구름이 터무니없이 밝아진다. 한 걸음 안에서도 빛이 막힌다는 것을 잊었기 때문이다.
- 튀는 비율을 0.95로만 낮춰도 구름이 눈에 띄게 어두워진다.

::: try
[[잊은 구름|exact=0,steps=10,density=30]] [[제대로|exact=1,steps=10,density=30]] · [[먹구름|albedo=0.8,density=30]] [[노을 진 가장자리|sun=170,g=0.7]] [[안개 낀 방|view=2,density=8]]
:::

::::

## 정리

| 매질이 하는 일 | 셈하는 법 |
|---|---|
| 막는다 (먹기와 튕겨 내보내기) | 투과율을 걸음마다 곱한다 |
| 튕겨 들인다 | 해의 빛 × 위상 함수 × 투과율을 더한다 |
| 낸다 | 스스로 내는 빛 × 투과율을 더한다 |
| 제 몸에 그늘을 드리운다 | 걸음마다 해 쪽으로 또 걷는다 |

- 매질은 "이 자리가 얼마나 짙은가"라는 함수다. 표면은 없다.
- 투과율은 지수로 줄고, 이어 붙이면 곱해진다.
- 걸음을 줄이면 줄무늬가 생긴다. 시작을 흩뜨리면 지직거림으로 바뀐다.

## 주의할 점과 한계

- **일정하게 걷는 방법은 참값이 아니다.** 걸음을 늘려야만 가까워진다. 영화용 렌더러는 걸음 대신 다음에 부딪힐 곳을 무작위로 뽑는 방법을 써서, 평균이 참값과 같게 한다.
- **빛이 여러 번 튀는 것은 흉내다.** 이 예제의 구름은 그럴듯할 뿐, 밝기를 재는 데에 쓸 수 없다.
- **짙기는 텍스처에 구워 둔다.** 걸음마다 노이즈를 새로 셈하면 너무 느리다. 이 예제도 처음에 한 번 3차원 텍스처를 구웠다.
- **보통의 물체와 섞으려면** 광선이 깊이 버퍼의 거리에서 멈춰야 한다. 그러지 않으면 벽 뒤의 안개까지 더한다.
- **불꽃의 색은 눈대중이다.** 온도에서 색을 물리로 구하지 않았다.

## 이 예제의 구현

구름, 방, 불꽃이 한 셰이더에 들어 있다. 노이즈를 굽는 셰이더는 따로 있다.

```
{{shader}}
```

## 더 나아가기

게임의 구름으로는 2015년에 발표된 호라이즌 제로 던의 하늘이 널리 알려졌다. 128칸짜리 3차원 노이즈로 큰 모양을, 32칸짜리로 가장자리를 만들고, 열여섯 픽셀 가운데 하나씩만 새로 그려 지난 프레임과 이어 붙였다. 방과 거리의 안개는 화면에 맞춘 3차원 격자에 한꺼번에 셈해 둔다. 브론스키가 2014년에 소개한 방법이다. 영화에서는 비어 있는 곳을 저장하지 않는 형식을 쓰는데, 드림웍스에서 만든 오픈브이디비가 대표다.

뜻밖의 친척도 있다. 사진 여러 장으로 장면을 되살리는 [너프](#/works/nerf)는 이 장의 식 그대로 광선을 따라 짙기와 색을 더한다. 3차원 가우시안 스플래팅은 똑같은 식을, 걷는 대신 뒤섞인 얼룩을 순서대로 겹쳐서 푼다.

::: silent
- [Andrew Schneider — The Real-time Volumetric Cloudscapes of Horizon Zero Dawn](https://advances.realtimerendering.com/s2015/The%20Real-time%20Volumetric%20Cloudscapes%20of%20Horizon%20-%20Zero%20Dawn%20-%20ARTR.pdf): 게임의 구름
- [Sébastien Hillaire — Physically Based Sky, Atmosphere and Cloud Rendering in Frostbite](https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/s2016-pbs-frostbite-sky-clouds-new.pdf): 걸음 안의 흐려짐과 여러 번 튀는 빛
- [Bart Wronski — Volumetric Fog](https://advances.realtimerendering.com/s2014/wronski/bwronski_volumetric_fog_siggraph2014.pdf): 화면에 맞춘 격자의 안개
- [Physically Based Rendering — Volume Scattering](https://pbr-book.org/4ed/Volume_Scattering/Volume_Scattering_Processes): 물리와 식
- [Novák 외 — Monte Carlo Methods for Volumetric Light Transport Simulation](https://wojtek.cs.dartmouth.edu/publications/novak18monte.pdf): 걸음 없이 부딪힐 곳을 뽑는 법
- [NeRF](https://arxiv.org/pdf/2003.08934), [3D Gaussian Splatting](https://arxiv.org/pdf/2308.04079): 사진에서 장면을 되살리기
- [OpenVDB](https://www.openvdb.org/about/): 빈 곳을 저장하지 않는 형식
:::

## 근거와 참고 자료

2026년 12월 29일에 본문의 서술을 아래 출처와 대조했다. 걸음을 줄였을 때와 흩뜨렸을 때의 모습은 이 예제에서 직접 본 것이다. 카지야와 폰 헤르첸이 1984년에 이미 짙기의 격자를 광선으로 그렸다는 것은 논문의 요약으로만 확인했다.

::: silent
- [pbr-book — Volume Scattering Processes](https://pbr-book.org/4ed/Volume_Scattering/Volume_Scattering_Processes): 매질이 하는 네 가지 일, 알베도
- [pbr-book — Transmittance](https://pbr-book.org/4ed/Volume_Scattering/Transmittance): 투과율은 지수로 줄고 곱해진다는 것
- [pbr-book — Phase Functions](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions): 헤니에이와 그린스타인의 식
- [Henyey, Greenstein (1941)](https://articles.adsabs.harvard.edu/pdf/1941ApJ....93...70H): 별 사이의 매질에서 나온 식
- [Frostbite (2016)](https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/s2016-pbs-frostbite-sky-clouds-new.pdf): 구름의 알베도, 여러 번 튀는 빛, 걸음 안의 적분
- [Wrenninge 외 — Oz: The Great and Volumetric](https://fpsunflower.github.io/ckulla/data/oz_volumes.pdf): 식을 거듭 더해 흉내 내는 꾀
- [demofox — Ray Marching Fog With Blue Noise](https://blog.demofox.org/2020/05/10/ray-marching-fog-with-blue-noise/): 줄무늬와 흩뜨리기
- [Novák 외 (2018)](https://wojtek.cs.dartmouth.edu/publications/novak18monte.pdf): 걷는 방법은 치우친다는 것
- [Schneider (2015)](https://advances.realtimerendering.com/s2015/The%20Real-time%20Volumetric%20Cloudscapes%20of%20Horizon%20-%20Zero%20Dawn%20-%20ARTR.pdf), [Wronski (2014)](https://advances.realtimerendering.com/s2014/wronski/bwronski_volumetric_fog_siggraph2014.pdf): 게임에서 쓴 방법
- [Kajiya, Von Herzen (1984)](https://history.siggraph.org/learning/ray-tracing-volume-densities-by-kajiya-and-von-herzen/): 이른 시기의 연구
- [NeRF](https://arxiv.org/pdf/2003.08934), [3D Gaussian Splatting](https://arxiv.org/pdf/2308.04079), [OpenVDB](https://www.openvdb.org/about/): 더 나아가기의 서술
:::
