<!-- 디노이징과 시간적 누적 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 denoise.wgsl 전체가 들어간다. -->

::: lead
[패스 트레이싱](#/works/path-tracing)은 표본을 수백 개 모아야 깨끗해진다. 실시간에서는 한 프레임에 픽셀당 하나쯤밖에 쓸 수 없다. 앞의 두 장은 그 하나를 잘 뽑는 법이었다. 이 장은 뽑은 뒤의 이야기다. 모자란 표본을 **이웃 픽셀에서, 그리고 지난 프레임에서 빌려 온다.**
:::

:::: step noisy 표본 하나

## 1. 픽셀당 경로 하나

픽셀마다 경로를 하나씩만 따라간 그림이다. 프레임마다 다른 경로를 고르므로 노이즈가 계속 바뀐다.

방의 모양은 알아볼 수 있다. 그런데 각 픽셀의 값은 정답에서 크게 벗어나 있다. 정답에 가까워지려면 표본을 많이 모아 평균을 내야 하는데, 오차를 절반으로 줄이려면 표본이 네 배 필요하다. 한 프레임 안에 그릴 수 있는 양이 아니다. 실시간 디노이징 논문들은 하나같이 "픽셀당 경로 하나"를 전제로 삼는다.

여기서 발상을 바꾼다. **이웃한 픽셀은 대개 비슷한 것을 본다.** 같은 벽의 바로 옆 자리라면 들어오는 빛도 거의 같다. 그렇다면 이웃 픽셀의 표본을 내 표본처럼 써도 된다. 이웃 스물네 개와 평균을 내면 표본 스물다섯 개를 쓴 것과 비슷해진다.

이것이 디노이징이다. 표본을 더 뽑는 대신 이미 뽑은 표본을 나눠 쓴다. 이웃의 값은 비슷하고 이웃의 노이즈는 서로 무관하니, 평균을 내면 값은 남고 노이즈만 줄어든다.

::::

:::: step blur 그냥 흐리기

## 2. 그냥 흐리면

가장 단순한 방법은 이웃과 무조건 평균을 내는 것이다. 화면을 흐리게 하는 것과 같다.

노이즈는 사라졌다. 그런데 그림 전체가 뭉개졌다. 구의 윤곽이 번지고, 빨간 벽의 색이 흰 벽으로 새어 나오고, 바닥의 체크무늬가 흐려졌다.

"이웃은 비슷한 것을 본다"는 가정이 **가장자리에서 틀리기** 때문이다. 구의 가장자리에 있는 픽셀의 이웃 가운데 절반은 구가 아니라 뒤의 벽을 본다. 그것까지 섞으면 안 된다.

::: try
[[필터 없음|filter=0]] [[그냥 흐리기|filter=1]]
:::

필요한 것은 **어느 이웃이 나와 같은 것을 보는지** 아는 방법이다.

사진 쪽에서는 이 문제를 오래전에 풀었다. **값이 비슷한 이웃하고만 섞는** 양방향 필터(bilateral filter, 1998)다. 그런데 우리 그림에는 그대로 쓸 수 없다. 노이즈가 너무 커서 값이 비슷한지를 값으로는 알 수 없다. 값 대신 볼 다른 그림이 필요하다.

::::

:::: step guide 길잡이

## 3. 노이즈 없는 길잡이

화면에 보이는 것은 각 픽셀에 보이는 표면의 **법선**이다. 색으로 나타냈다. 노이즈가 하나도 없다.

당연한 일이다. 노이즈는 빛을 어림하는 과정에서 생긴다. 카메라에서 나간 첫 광선이 **어디에 닿았는지**는 무작위가 아니다. 그 점의 법선, 카메라에서의 거리, 표면의 색은 정확히 알 수 있다.

::: try
[[법선|view=1]] [[거리|view=2]] [[표면의 색|view=3]] [[결과|view=0]]
:::

이 그림들이 길잡이가 된다. 법선이 다르면 다른 면이다. 거리가 뚝 떨어지면 다른 물체다. **길잡이에서 나와 닮은 이웃하고만 섞으면** 가장자리를 넘지 않는다.

이런 정보를 모아 둔 것을 G-버퍼라고 한다. 래스터화 렌더러에서 조명 계산을 미루려고 쓰던 것과 같은 것이다.

노이즈 낀 그림을 **다른 깨끗한 그림을 보고** 거르는 생각도 사진에서 왔다. 어두운 곳에서 플래시 없이 찍은 사진은 노이즈가 심하고, 플래시를 터뜨린 사진은 깨끗하지만 분위기가 죽는다. 2004년에 두 연구진이 플래시 사진의 윤곽을 길잡이 삼아 플래시 없는 사진을 거르는 방법을 내놓았다. 교차 양방향 필터, 또는 결합 양방향 필터라고 한다.

::::

:::: step edge 가장자리를 지키는 필터

## 4. 닮은 이웃하고만 섞는다

이웃마다 가중치를 곱해서 평균을 낸다. 가중치는 세 가지의 곱이다.

- **거리**: 가까운 이웃일수록 크다. 그냥 흐리기에도 있던 것이다.
- **법선**: 두 법선이 같은 쪽을 볼수록 크다. 방향이 조금만 달라도 급히 작아진다.
- **위치**: 이웃이 나와 같은 평면 위에 있을수록 크다. 앞뒤로 떨어져 있으면 작아진다.

$$w = w_\text{거리} \cdot \left(\max(0,\ \mathbf{n}_p \cdot \mathbf{n}_q)\right)^{64} \cdot \exp\!\left(-\frac{\left|\mathbf{n}_p \cdot (\mathbf{x}_q - \mathbf{x}_p)\right|}{0.05}\right)$$

구의 윤곽과 벽의 모서리가 또렷하게 남았다. 가장자리 건너편의 이웃은 가중치가 0에 가까워서 섞이지 않는다.

::: try
[[그냥 흐리기|filter=1]] [[가장자리 지키기|filter=2]]
:::

지금은 이웃 5×5칸만 본 것이라 노이즈가 많이 남아 있다. 더 넓게 봐야 한다.

::::

:::: step atrous 간격을 넓혀 가며

## 5. 구멍 난 필터를 여러 번

넓은 범위를 한 번에 평균 내면 비싸다. 65×65칸이면 픽셀마다 이웃 4,225개를 읽어야 한다.

요령이 있다. 5×5칸 필터를 그대로 쓰되, **돌 때마다 이웃 사이의 간격을 두 배로 벌린다.** 처음에는 바로 옆 칸, 다음에는 두 칸 건너, 그다음에는 네 칸 건너를 읽는다. 다섯 번째에는 열여섯 칸 건너를 읽으므로 필터의 폭이 65칸이 된다. 읽는 횟수는 25개씩 다섯 번, 125개다.

::: try
도는 횟수: [[1|passes=1]] [[2|passes=2]] [[3|passes=3]] [[4|passes=4]] [[5|passes=5]]
:::

이 방법을 **à-trous** 필터라고 한다. 프랑스어로 "구멍이 있는"이라는 뜻이고, 건너뛴 칸들이 구멍이다. 신호 처리에서 쓰던 것을 Dammertz와 동료들이 2010년에 가장자리를 지키는 가중치와 묶어 렌더링에 가져왔다.

다섯 번 돌면 벽이 매끈해진다. 그런데 바닥을 보면 문제가 하나 남아 있다. **체크무늬가 사라졌다.** 바닥은 법선도 같고 같은 평면이니, 필터가 보기에 밝은 칸과 어두운 칸은 구별할 이유가 없는 이웃이다.

::::

:::: step demod 표면의 색을 떼어 놓고

## 6. 무늬는 거르지 않는다

체크무늬는 노이즈가 아니다. 표면의 색이고, 우리가 정확히 아는 값이다. 그것까지 필터에 넣을 이유가 없다.

픽셀의 색은 두 가지의 곱이다.

$$\text{색} = \text{표면의 색} \times \text{들어오는 빛}$$

노이즈는 **들어오는 빛** 쪽에만 있다. 그래서 순서를 바꾼다. 표면의 색을 떼어 놓고, 빛만 거르고, 다 거른 뒤에 표면의 색을 다시 곱한다.

::: try
표면의 색: [[함께 거르기|demod=0]] [[떼어 놓기|demod=1]]
:::

체크무늬가 또렷하게 돌아왔다. 들어오는 빛은 무늬와 상관없이 완만하게 변하므로 마음껏 넓게 평균 내도 된다. 이 요령은 거의 모든 실시간 디노이저가 쓴다.

::::

:::: step temporal 시간으로 평균

## 7. 지난 프레임에서 빌린다

표본을 빌릴 곳이 하나 더 있다. **지난 프레임**이다. 카메라가 멈춰 있으면 같은 픽셀은 계속 같은 점을 본다. 프레임마다 나온 값을 계속 섞어 가면 표본이 쌓인다.

공간 필터는 껐다. 지금 보이는 것은 시간으로만 평균 낸 그림이다. 흐려진 곳이 없는데도 노이즈가 많이 줄었다.

섞는 식은 간단하다.

$$\text{누적} \leftarrow (1 - \alpha)\cdot\text{누적} + \alpha\cdot\text{새 프레임}$$

$\alpha$가 새 프레임의 몫이다. 0.1이면 새 프레임을 10퍼센트만 받아들인다.

::: try
새 프레임의 몫: [[100% (누적 없음)|alpha=1]] [[50%|alpha=0.5]] [[20%|alpha=0.2]] [[10%|alpha=0.1]] [[5%|alpha=0.05]]
:::

몫이 작을수록 오래된 프레임이 많이 남아서 깨끗하다. 몫이 10퍼센트면 충분히 쌓였을 때 표본 열아홉 개를 고르게 평균 낸 것과 같은 효과가 난다. 대신 장면이 바뀌었을 때 따라가는 데 오래 걸린다. 패스 트레이싱 장에서는 모든 프레임을 똑같은 비중으로 평균 냈다. 멈춘 그림에는 그것이 가장 좋지만, 움직이는 장면에서는 오래된 프레임을 서서히 잊어야 한다.

::::

:::: step ghost 움직이면

## 8. 카메라가 움직이면

카메라를 좌우로 움직였다. 그림이 **끌리면서 번진다.** 구와 상자 옆에 잔상이 남고 조명의 윤곽이 찢어진다.

같은 픽셀이 더는 같은 점을 보지 않기 때문이다. 지난 프레임에서 이 픽셀에 있던 것은 벽이었는데 지금은 구다. 그 둘을 섞었다.

::: try
[[재투영 끄기|reproject=0]] [[재투영 켜기|reproject=1]]
:::

해결은 지난 프레임에서 **이 점이 있던 자리를 찾아가는 것**이다. 이 픽셀에 보이는 점의 세계 좌표는 길잡이의 거리로 알 수 있다. 그 점을 지난 프레임의 카메라로 다시 찍으면 그때의 픽셀 좌표가 나온다. 거기서 누적값을 가져온다. 이것을 **재투영**이라고 한다.

이 생각은 2007년에 셰이딩 결과를 재활용하는 기법으로 처음 나왔다.

찾아간 자리에 정말 같은 표면이 있었는지도 확인해야 한다. 지난 프레임에서는 구 뒤에 가려져 있던 벽이 지금 드러났다면, 그 자리에 있던 값은 구의 것이다. 법선과 거리가 맞지 않으면 누적을 버리고 처음부터 다시 쌓는다.

::: try
[[누적된 프레임 수 보기|view=4]] [[결과|view=0]]
:::

빨간 곳이 방금 누적을 버린 픽셀이다. 움직이는 방향의 물체 가장자리에 띠 모양으로 나타난다. 그 띠에서는 표본이 다시 하나부터 시작하므로 노이즈가 잠깐 보인다.

::::

:::: step both 둘을 함께

## 9. 시간과 공간을 함께

두 가지를 이어 붙였다. 먼저 지난 프레임들과 섞고, 그 결과를 가장자리를 지키는 필터로 거른다.

- 시간적 누적은 흐리지 않고 표본을 늘린다. 다만 새로 드러난 곳에서는 쓸 수 없다.
- 공간 필터는 어디서나 쓸 수 있다. 다만 넓게 볼수록 세부가 뭉개진다.

둘은 서로의 약점을 메운다. 시간으로 먼저 노이즈를 줄여 두면 공간 필터가 적게 일해도 되고, 누적이 끊긴 곳은 공간 필터가 받쳐 준다.

::: try
[[표본 그대로|filter=0,alpha=1]] [[시간만|filter=0,alpha=0.2]] [[공간만|filter=2,alpha=1]] [[둘 다|filter=2,alpha=0.2]]
:::

픽셀당 경로 하나로 그린 그림이 볼 만한 그림이 되었다. 이 구성은 2017년의 **SVGF**(Spatiotemporal Variance-Guided Filtering)를 줄인 것이다. SVGF 논문은 새 프레임의 몫을 20퍼센트로, 필터를 다섯 번 돌리는 것으로 잡았다.

::::

:::: step shadow 번지는 그림자

## 10. 공짜는 아니다

조명을 작게 줄였다. 구 아래에 또렷한 그림자가 있어야 하는데 **희미하게 번져 있다.**

그림자의 경계는 길잡이에 없다. 그림자 안쪽과 바깥쪽은 같은 바닥이고, 법선도 거리도 같다. 필터는 둘을 구별하지 못하고 섞는다.

::: try
[[필터 끄기|filter=0]] [[필터 켜기|filter=2]] · 밝기 차이로 막기: [[끄기|luma=0]] [[켜기|luma=1]]
:::

가중치에 한 가지를 더할 수 있다. **밝기가 많이 다른 이웃은 덜 섞는다.** 켜 보면 그림자가 돌아온다. 그런데 이 기준은 양날의 칼이다. 노이즈도 밝기의 차이다. 너무 엄하게 막으면 노이즈까지 지켜 주게 된다.

SVGF의 이름에 든 "분산"이 이 문제의 답이다. 픽셀마다 밝기가 프레임 사이에 **얼마나 출렁이는지**를 재 둔다. 많이 출렁이는 픽셀은 아직 노이즈가 큰 것이니 밝기 차이를 너그럽게 봐주고 넓게 섞는다. 잠잠한 픽셀은 값이 믿을 만한 것이니 밝기 차이를 엄하게 따진다. 이 예제에는 그 장치가 없어서 어디서나 같은 기준을 쓴다.

이 문제가 디노이징의 본질을 보여 준다. 디노이저는 **노이즈를 흐림으로 바꾼다.** 통계의 말로는 분산을 줄이는 대신 편향을 들인다. 노이즈는 틀린 값이 사방으로 흩어진 것이고, 흐림은 틀린 값이 한쪽으로 쏠린 것이다. 거른 그림은 깨끗해 보여도 정답은 아니다.

시간적 누적도 마찬가지다. 장면이 멈춰 있고 재투영이 정확할 때만 흐림이 없다. 조명이 움직이면 표면은 그대로인데 빛이 바뀌므로, 누적은 옛 빛을 붙들고 있다가 뒤늦게 따라간다. 그림자가 물체보다 늦게 따라오는 모습으로 나타난다.

::::

:::: step free 직접 만져 보기

## 11. 직접 만져 보기

화면 왼쪽 위의 "파라미터"를 열면 모든 값을 직접 바꿀 수 있다. 장면을 끌면 카메라가 돈다.

- **새 프레임 비율**을 낮추고 카메라를 끌어 보면, 깨끗함과 반응 속도를 맞바꾸는 것이 보인다.
- **보기**를 "누적 수"로 두고 카메라를 움직이면 어디서 누적이 끊기는지 보인다.
- **조명 크기**를 줄이면 그림자가 또렷해져서 필터의 한계가 잘 드러난다.

::::

## 정리

| 단계 | 하는 일 | 대가 |
| --- | --- | --- |
| 길잡이 만들기 | 첫 광선이 닿은 점의 법선, 거리, 표면의 색을 따로 적는다 | 그림 몇 장의 메모리 |
| 표면의 색 떼기 | 들어오는 빛만 거르고 색은 나중에 곱한다 | 없다시피 하다 |
| 시간적 누적 | 지난 프레임에서 같은 점의 값을 찾아 섞는다 | 움직임을 늦게 따라간다. 새로 드러난 곳은 못 쓴다 |
| 공간 필터 | 길잡이가 닮은 이웃하고만 평균 낸다 | 길잡이에 없는 경계(그림자)가 번진다 |

## 주의할 점과 한계

- **이 예제는 뼈대만 있다.** 실제 디노이저는 픽셀마다 "지금 값이 얼마나 믿을 만한가"를 재서 필터의 세기를 조절한다. 이 예제는 그것 없이 어디서나 같은 세기로 거른다.
- **길잡이는 난반사 표면의 첫 교차점에서만 깨끗하다.** 거울이나 유리 너머로 보이는 것, 초점이 나간 것, 움직여서 흐려진 것에는 픽셀 하나에 여러 표면이 섞이므로 법선과 거리가 하나로 정해지지 않는다.
- **재투영은 가장 가까운 픽셀 하나를 읽는다.** 이전 프레임의 자리는 픽셀 사이에 떨어지는데, 이 예제는 주변 넷을 섞지 않고 가까운 하나를 고른다.
- **움직이는 것은 카메라뿐이다.** 물체가 움직이면 물체마다 이전 프레임에서의 자리를 따로 적어 둬야 한다. 조명이 움직이면 표면은 그대로인데 빛이 바뀌므로 재투영으로는 알아챌 수 없다.
- **밝은 표본을 잘랐다.** 유난히 밝은 표본 하나가 필터를 타고 주변으로 퍼지는 것을 막으려고 상한을 뒀다. 그만큼 그림이 조금 어두워진다. 흔히 쓰는 방법이지만 에너지를 잃는다는 것이 알려진 약점이다.
- **"65칸"은 마지막 단계의 폭이다.** SVGF 논문은 다섯 번 돈 필터를 "실질적으로 65×65"라고 부르고, à-trous 논문은 "80×80"이라고 적었다. 다섯 단계가 닿는 가장 먼 이웃까지 다 세면 더 넓다. 숫자보다 "간격을 두 배씩 벌린다"는 것만 기억하면 된다.
- **가중치의 식과 상수는 이 예제의 것이다.** 법선의 지수 64, 평면 거리의 0.05, 밝기의 0.25는 이 장면에 맞춰 고른 값이다. SVGF는 법선에 지수 128을 쓰고, 위치 대신 깊이와 그 기울기를 쓴다.
- **TAA의 잔상 대책은 여기에 그대로 못 쓴다.** 안티에일리어싱에서는 지난 값을 지금 이웃들의 색 범위 안으로 잘라 넣어 잔상을 막는다. 픽셀당 표본 하나짜리 그림은 이웃들의 색이 노이즈라서 그 범위를 믿을 수 없다. 그래서 색 대신 법선과 거리로 확인한다.

## 이 예제의 구현

한 프레임에 네 가지를 차례로 그린다. 경로 추적, 시간적 누적, 공간 필터(여러 번), 화면 표시다.

```
{{shader}}
```

## 더 나아가기

여기서 갈 수 있는 방향은 네 가지다. 첫째는 **SVGF를 제대로 읽기**다. 이 장에 없는 분산 추정과 그것으로 필터를 조절하는 부분이 핵심이다. 둘째는 **시간 쪽을 고치기**로, 빛이 바뀐 것을 알아채고 누적을 스스로 줄이는 A-SVGF와, 그림자나 반사처럼 표면과 다르게 움직이는 것의 자리를 찾는 연구다. 셋째는 **다른 계열의 디노이저**로, 회귀로 푸는 BMFR, 누적된 프레임 수에 따라 흐림의 반경을 줄이는 ReBLUR, 그리고 신경망이다. 넷째는 **TAA**다. 같은 누적과 재투영을 안티에일리어싱에 쓰는 기법이고, 잔상을 다루는 방법이 잘 정리되어 있다.

::: silent
**이 장의 뼈대가 된 논문**

- [Dammertz 외 — Edge-Avoiding À-Trous Wavelet Transform for fast Global Illumination Filtering (HPG 2010)](https://jo.dreggn.org/home/2010_atrous.pdf): 공간 필터의 원 논문. 30줄짜리 셰이더가 실려 있다
- [Schied 외 — Spatiotemporal Variance-Guided Filtering (HPG 2017)](https://cg.ivd.kit.edu/publications/2017/svgf/svgf_preprint.pdf): 픽셀당 경로 하나를 전제로 한 실시간 디노이저의 기준
- [Falcor의 SVGF 구현](https://github.com/NVIDIAGameWorks/Falcor/tree/master/Source/RenderPasses/SVGFPass): 논문과 나란히 읽을 코드. 기본값이 논문과 다르다
- [Schied, Peters, Dachsbacher — Gradient Estimation for Real-Time Adaptive Temporal Filtering (2018)](https://cg.ivd.kit.edu/publications/2018/adaptive_temporal_filtering/adaptive_temporal_filtering.pdf): 빛이 바뀐 정도를 재서 누적의 몫을 픽셀마다 바꾼다
- [Q2RTX](https://github.com/NVIDIA/Q2RTX): 이 방법으로 출시된 패스 트레이싱 게임의 소스

**시간적 누적과 재투영**

- [Nehab 외 — Accelerating Real-Time Shading with Reverse Reprojection Caching (2007)](https://gfx.cs.princeton.edu/pubs/Nehab_2007_ARS/NehEtAl07.pdf): 재투영과 "지난 프레임에 없던 점"의 판정
- [Yang, Liu, Salvi — A Survey of Temporal Antialiasing Techniques (2020)](https://research.nvidia.com/labs/rtr/publication/yang2020survey/): 누적, 버리기와 고쳐 쓰기, 실효 표본 수를 한자리에서
- [Karis — High Quality Temporal Supersampling (SIGGRAPH 2014)](https://de45xmedrsdbp.cloudfront.net/Resources/files/TemporalAA_small-59732822.pdf): 이웃 색 범위로 잘라 넣는 방법의 출발점
- [Zeng 외 — Temporally Reliable Motion Vectors for Real-time Ray Tracing (2021)](https://sites.cs.ucsb.edu/~lingqi/publications/paper_trmv.pdf): 그림자와 반사에서 보통의 재투영이 왜 틀리는지

**다른 계열**

- [Koskela 외 — Blockwise Multi-Order Feature Regression for Real-Time Path Tracing Reconstruction (2019)](https://webpages.tuni.fi/foi/papers/Koskela-TOG-2019-Blockwise_Multi_Order_Feature_Regression_for_Real_Time_Path_Tracing_Reconstruction.pdf): 길잡이 그림들로 회귀를 푸는 방법
- [NVIDIA Real-Time Denoisers (NRD)](https://github.com/NVIDIA-RTX/NRD): ReBLUR, ReLAX가 든 라이브러리. 설명서가 실무 지침을 겸한다
- [Zhdan — Fast Denoising with Self-Stabilizing Recurrent Blurs (GTC 2020)](https://developer.download.nvidia.com/video/gputechconf/gtc/2020/presentations/s22699-fast-denoising-with-self-stabilizing-recurrent-blurs.pdf): ReBLUR의 발표 자료
- [Chaitanya 외 — Interactive Reconstruction of Monte Carlo Image Sequences using a Recurrent Denoising Autoencoder (2017)](https://research.nvidia.com/sites/default/files/publications/dnn_denoise_author.pdf), [Intel Open Image Denoise](https://www.openimagedenoise.org/): 신경망 계열의 출발점과 공개 라이브러리

**배경과 개관**

- [Paris 외 — A Gentle Introduction to Bilateral Filtering and its Applications](https://people.csail.mit.edu/sparis/bf_course/): 양방향 필터 강의 자료
- [Zwicker 외 — Recent Advances in Adaptive Sampling and Reconstruction for Monte Carlo Rendering (2015)](https://cs.dartmouth.edu/~wjarosz/publications/zwicker15star.pdf): 오프라인 디노이징 개관. 편향과 분산의 틀
- [Ray Tracing Gems (2019)](https://www.realtimerendering.com/raytracinggems/unofficial_RayTracingGems_v1.9.pdf): 17장(밝은 표본 다루기), 19장(효과마다 따로 둔 디노이저)
- [Alain Galvan — Ray Tracing Denoising (2020)](https://alain.xyz/blog/ray-tracing-denoising): 디노이저의 구성을 훑는 글
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. 읽지 못한 것이 있다. Ray Tracing Gems II의 ReBLUR 장은 열리지 않아 저자의 발표 자료와 NRD 설명서로 대신했다. 누적의 몫이 10퍼센트일 때 표본 열아홉 개와 같다는 숫자는 TAA 개관 논문의 것이다. 다른 몫에 대한 일반식은 그 논문에 없어서 본문에 적지 않았다.

::: silent
- [Tomasi & Manduchi — Bilateral Filtering for Gray and Color Images (1998)](https://www.cs.jhu.edu/~misha/ReadingSeminar/Papers/Tomasi98.pdf): 흐리기가 가장자리에서 틀리는 이유, 양방향 필터
- [Eisemann & Durand — Flash Photography Enhancement via Intrinsic Relighting (2004)](https://people.csail.mit.edu/fredo/PUBLI/flash/flash.pdf), [Petschnigg 외 — Digital Photography with Flash and No-Flash Image Pairs (2004)](https://hhoppe.com/flash.pdf): 다른 그림을 길잡이로 쓰는 필터
- [Dammertz 외 (2010)](https://jo.dreggn.org/home/2010_atrous.pdf): 5×5 필터와 간격을 두 배씩 벌리는 것, 법선과 위치의 가중치, 빛만 거르고 색을 나중에 곱하는 것, "80×80"이라는 표현
- [Schied 외 (2017)](https://cg.ivd.kit.edu/publications/2017/svgf/svgf_preprint.pdf): 픽셀당 경로 하나라는 전제, 길잡이에 노이즈가 없다는 것과 그 조건, 표면의 색 떼기, 새 프레임의 몫 0.2, 재투영의 확인(깊이, 법선, 물체 번호), 분산으로 밝기 가중치를 조절하는 것, "65×65", 디노이징이 분산을 줄이고 편향을 들인다는 것, 한계(늦게 따라오는 그림자 등), 색으로 하는 판정이 노이즈 큰 입력에서 틀린다는 것
- [Nehab 외 (2007)](https://gfx.cs.princeton.edu/pubs/Nehab_2007_ARS/NehEtAl07.pdf): 재투영의 방법과 깊이 비교
- [Yang, Liu, Salvi (2020)](https://research.nvidia.com/labs/rtr/publication/yang2020survey/): 몫이 작을수록 안정되고 늦어진다는 것, 몫 0.1의 실효 표본 수 19, 잔상과 지연의 구분
- [Karis (2014)](https://de45xmedrsdbp.cloudfront.net/Resources/files/TemporalAA_small-59732822.pdf): 이웃 색 범위로 잘라 넣기
- [Schied, Peters, Dachsbacher (2018)](https://cg.ivd.kit.edu/publications/2018/adaptive_temporal_filtering/adaptive_temporal_filtering.pdf): 고정된 몫이 빛의 변화에 늦다는 것
- [NVIDIA Real-Time Denoisers (NRD)](https://github.com/NVIDIA-RTX/NRD): 거울 너머의 길잡이 다루기, 밝은 표본을 피하라는 요구
- [Ray Tracing Gems 17장 (Pharr, 2019)](https://www.realtimerendering.com/raytracinggems/unofficial_RayTracingGems_v1.9.pdf): 밝은 표본을 자르면 에너지를 잃는다는 것
:::
