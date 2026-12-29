<!-- 스키닝과 스켈레탈 애니메이션 설명 글. 문법은 vite-plugin-notes.ts 의 머리말과 README 참고. 끝의 자리표시자에는 skeleton.ts 와 skin.wgsl 전체가 들어간다. -->

::: lead
게임 속 사람은 삼각형 수만 개로 되어 있다. 걷게 하려고 그 꼭짓점을 하나하나 옮길 수는 없다. 그래서 몸속에 **뼈 몇십 개**를 넣고 뼈만 움직인다. 살은 가까운 뼈를 따라온다. 이 "따라온다"를 어떻게 셈하느냐가 이 장의 이야기다.
:::

:::: step scene 걷는 사람

## 1. 걷는 사람

삼각형 7천여 개가 걷고 있지만, 움직이는 것은 뼈 열세 개뿐이다. 끌면 둘러볼 수 있다.

이 몸은 모델링 프로그램으로 만든 것이 아니다. 뼈마다 두께가 있는 막대를 두고 [거리 함수](#/works/sdf-raymarching)로 매끄럽게 붙인 다음, [마칭 큐브](#/works/marching-cubes)로 삼각형을 뽑았다.

::::

:::: step skeleton 뼈대

## 2. 뼈대는 나무다

살을 벗기고 뼈만 남겼다. 뼈마다 **부모**가 있다. 아래팔의 부모는 위팔이고, 위팔의 부모는 등이다. 뼈에는 "부모에 대해 얼마나 돌았는가"만 적는다.

::: try
어깨 돌리기: [[-60도|shoulder=-60]] [[0도|shoulder=0]] [[60도|shoulder=60]] [[110도|shoulder=110]] · 살: [[없이|flesh=0]] [[입히기|flesh=1]]
:::

어깨만 돌렸는데 아래팔이 함께 따라온다. 뿌리인 골반부터 차례로 내려가며 부모의 움직임에 내 회전을 이어 붙이기 때문이다. [변환을 곱해 이어 붙이는 것](#/works/transforms)과 똑같다.

$$G_{\text{아래팔}} = G_{\text{위팔}} \cdot L_{\text{아래팔}}$$

::::

:::: step bind 처음 자세

## 3. 처음 자세

살을 처음 붙일 때의 자세다. 팔을 조금 벌려야 겨드랑이의 살이 어느 뼈의 것인지 헷갈리지 않는다.

꼭짓점의 자리는 이 자세에서 적은 것이다. 그러니 뼈가 움직이면 두 걸음으로 옮긴다.

1. **처음 자세의 그 뼈에서 보면** 이 꼭짓점이 어디인가. 처음 자세를 되돌리는 변환이다.
2. 그 뼈가 **지금 있는 곳**으로 데려간다.

$$M = G_{\text{지금}} \cdot G_{\text{처음}}^{-1}$$

뼈마다 이런 변환이 하나씩 나온다. 처음 자세를 되돌리는 쪽은 늘 같으므로 파일에 미리 적어 둔다.

::::

:::: step rigid 뼈 하나에만 붙이면

## 4. 뼈 하나에만 붙이면

팔 하나만 떼어 보자. 뼈는 둘이다. 꼭짓점마다 **가장 가까운 뼈 하나**만 따르게 했다. 로봇이나 갑옷이라면 이것으로 충분하다. 그런데 살이라면 굽힌 자리가 칼로 접은 듯 꺾이고, 안쪽은 서로 파고든다.

::: try
굽히기: [[0도|bend=0]] [[70도|bend=70]] [[130도|bend=130]]
:::

::::

:::: step weights 가중치

## 5. 여러 뼈를 조금씩 따른다

그래서 꼭짓점마다 **어느 뼈를 얼마나 따르는지**를 적는다. 색으로 보였다. 붉은 곳은 위팔만, 푸른 곳은 아래팔만 따르고, 가운데의 보라색은 둘을 반씩 따른다. 이 비율이 **가중치**이고, 모두 더하면 1이다.

::: try
겹치는 폭: [[0|band=0]] [[0.03|band=0.03]] [[0.08|band=0.08]] [[0.25|band=0.25]] · 색: [[가중치|paint=1]] [[살|paint=0]] · [[사람|scene=0]] [[팔|scene=1]]
:::

이 예제는 뼈까지의 거리로 가중치를 정했다. 실제로는 그렇게 어림한 다음 사람이 붓으로 칠하듯 고친다. 꼭짓점 하나가 따르는 뼈는 보통 **넷까지**로 묶는다. 셈할 양이 정해지고, 적어 두기도 쉽다.

::::

:::: step elbow 팔꿈치가 꺼진다

## 6. 팔꿈치가 꺼진다

섞는 방법은 이렇다. "위팔에 붙어 있었다면 갈 자리"와 "아래팔에 붙어 있었다면 갈 자리"를 구해서 **두 자리의 사이**를 가중치대로 고른다.

$$v' = \sum_i w_i\, M_i\, v$$

간단하고 빠르다. 정점 셰이더에서 곱셈 몇 번이면 된다. 그런데 많이 굽히면 팔꿈치가 **홀쭉하게 꺼진다**.

::: try
굽히기: [[45도|bend=45]] [[90도|bend=90]] [[130도|bend=130]] · 겹치는 폭: [[0.05|band=0.05]] [[0.12|band=0.12]] [[0.25|band=0.25]]
:::

::::

:::: step candy 사탕 껍질

## 7. 비틀면 사탕 껍질이 된다

이번에는 굽히지 않고 아래팔을 비틀었다. 손목을 돌리듯이. 가운데가 **사탕 껍질처럼** 졸아든다.

::: try
비틀기: [[45도|twist=45]] [[90도|twist=90]] [[135도|twist=135]] [[170도|twist=170]] [[180도|twist=180]]
:::

까닭은 간단하다. 팔 겉면의 한 점을 보자. 위팔을 따르면 제자리이고, 아래팔을 따르면 반 바퀴 돌아 **맞은편**에 있다. 두 자리의 한가운데는 어디인가. 팔의 **한복판**이다. 겉면을 따라 돌아가야 할 것을 곧은 선으로 질러간 것이다. 반씩 섞는 곳의 굵기는 비튼 각의 절반의 코사인만큼으로 준다. 180도면 0이 된다.

::::

:::: step dual 움직임을 섞는다

## 8. 자리 말고 움직임을 섞는다

자리를 섞은 것이 문제라면 **움직임을 섞으면** 된다. "0도 돌기"와 "170도 돌기"의 한가운데는 "85도 돌기"다. 그렇게 돌리면 점은 겉면 위에 그대로 있다.

::: try
[[자리를 섞기|method=0]] [[움직임을 섞기|method=1]] · 비틀기: [[90도|twist=90]] [[170도|twist=170]]
:::

회전만이라면 [사원수](#/works/quaternions)를 섞으면 된다. 그런데 뼈의 움직임에는 이동도 들어 있다. 회전과 이동을 사원수 **두 개**에 함께 담은 것이 **이중 사원수**다. 가중치대로 더하고 길이를 1로 되돌리면, 그 결과도 여전히 "돌리고 옮기기"다. 늘이거나 찌그러뜨리는 일이 끼어들 틈이 없다. 카반과 동료들이 2007년에 내놓았다.

같은 회전을 나타내는 사원수가 둘씩 있으므로, 섞기 전에 **부호를 맞춰야** 한다. 맞추지 않으면 먼 쪽으로 돌아간다.

::::

:::: step bulge 불거진다

## 9. 이번에는 불거진다

공짜는 아니다. 굽혀 보면 팔꿈치 바깥이 **불룩하게** 튀어나온다. 겉면의 점들이 관절을 중심으로 둥글게 돌기 때문이다.

::: try
[[자리를 섞기|method=0]] [[움직임을 섞기|method=1]] · 굽히기: [[70도|bend=70]] [[130도|bend=130]]
:::

그래서 둘 가운데 하나가 언제나 낫지는 않다. 비트는 곳에는 이중 사원수를, 나머지에는 보통의 방법을 쓰기도 한다. 비틀림을 나누어 맡는 보조 뼈를 손목과 팔꿈치 사이에 몇 개 더 넣는 방법도 흔하다. 어깨처럼 까다로운 곳은 굽힌 각에 맞춰 고쳐 놓은 모양을 덧붙인다.

::::

:::: step keys 열쇠 자세

## 10. 열쇠 자세만 적는다

이제 뼈를 움직이자. 자세를 프레임마다 다 적으면 너무 많다. **중요한 순간의 자세**만 적고 사이는 이어서 채운다. 이 걸음은 한 바퀴를 자세 네 개로 나타냈다.

::: try
사이: [[잇지 않기|interpolate=0]] [[잇기|interpolate=1]] · 자세의 수: [[2|keys=2]] [[4|keys=4]] [[8|keys=8]] [[16|keys=16]]
:::

뼈마다 회전 두 개의 사이를 구한다. 여기서도 사원수다. 자세가 넷뿐이면 이어도 어딘가 뻣뻣한데, 여덟이면 거의 알아볼 수 없다. 모델 파일의 표준인 glTF에는 잇는 법이 셋 있다. 잇지 않기, 고르게 잇기, 곡선으로 잇기다.

::::

:::: step blend 동작 섞기

## 11. 동작을 섞는다

걷기와 뛰기를 반씩 섞었다. 빠른 걸음이 되었다. 뼈마다 두 동작의 회전 사이를 구한 것이 전부다.

::: try
[[걷기|run=0]] [[반반|run=0.5]] [[뛰기|run=1]]
:::

조건이 하나 있다. **발을 디디는 때가 맞아야** 한다. 한쪽은 왼발을, 다른 쪽은 오른발을 디딘 채로 섞으면 두 다리가 어정쩡하게 모인다. 이 예제는 두 동작이 같은 시계를 쓴다. 게임에서 조이스틱을 살짝 밀면 걷고 끝까지 밀면 뛰는 것이 이런 섞기다.

::::

:::: step reach 거꾸로 풀기

## 12. 손을 먼저 정하고 거꾸로 푼다

손이 움직이는 공을 쫓는다. 지금까지는 어깨부터 정하면 손의 자리가 따라 나왔다. 여기서는 **손의 자리를 먼저** 정하고 어깨와 팔꿈치가 얼마나 돌아야 하는지를 거꾸로 구한다. 역운동학, 줄여서 IK라고 한다.

팔은 뼈가 둘이라 쉽다. 위팔, 아래팔, 어깨에서 공까지. 세 변의 길이를 아는 **삼각형**이니 코사인 법칙으로 각이 나온다.

$$\cos\alpha = \frac{a^2 + d^2 - b^2}{2ad}$$

$a$와 $b$는 두 뼈의 길이, $d$는 어깨에서 공까지의 거리, $\alpha$는 위팔이 공 쪽에서 벌어진 각이다. 하나가 남는다. 팔꿈치는 어깨와 손을 잇는 줄을 축으로 어디로든 돌 수 있다. 그래서 **불거질 쪽**을 따로 정해 준다. 여기서는 아래와 바깥이다.

울퉁불퉁한 땅에 발을 붙이거나 문고리를 잡게 하는 데에 쓴다. 뼈가 여럿인 꼬리나 촉수는 끝에서부터 조금씩 고치기를 되풀이한다.

::::

:::: step free 직접 만져 보기

## 13. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

::: try
[[걸으며 공 잡기|reach=1,run=0]] [[뛰며 공 잡기|reach=1,run=1]] [[뻣뻣한 인형|keys=3,interpolate=0]] [[몸의 가중치|paint=1]] [[뼈만|bones=1,flesh=0]] [[붕 뜬 살|band=0.3]] [[찢긴 살|band=0]]
:::

::::

## 정리

| 하고 싶은 것 | 방법 |
|---|---|
| 뼈의 지금 자리 | 뿌리부터 부모의 움직임을 이어 붙인다 |
| 살 옮기기 | 처음 자세를 되돌리고 지금 자세로 |
| 관절을 부드럽게 | 뼈 넷까지 가중치로 섞는다 |
| 비틀어도 졸아들지 않게 | 자리 대신 움직임을 섞는다 |
| 움직임 채우기 | 열쇠 자세 사이를 잇는다 |
| 손을 정한 곳에 | 거꾸로 푼다 |

- 뼈가 움직이고 살은 따라온다.
- 자리를 섞으면 졸아들고, 움직임을 섞으면 불거진다.
- 동작 섞기도, 사이 잇기도 결국 회전 두 개의 사이를 구하는 일이다.

## 주의할 점과 한계

- **살은 근육이 아니다.** 굽힌다고 알통이 나오지 않고, 접힌 살끼리 밀어내지도 않는다. 필요하면 고친 모양을 덧붙인다.
- **법선도 함께 돌려야 한다.** 이 예제는 회전만 쓰므로 꼭짓점과 똑같이 돌렸다. 한쪽으로만 늘이는 변환이 있으면 [법선은 다르게 다뤄야](#/works/transforms) 한다. 가중치가 바뀌는 곳에서는 그것도 어림이다.
- **이중 사원수는 늘이기를 담지 못한다.** 만화처럼 늘어나는 팔은 그 부분을 따로 처리해야 한다.
- **이 걸음은 사인 곡선으로 지어냈다.** 진짜 게임의 동작은 사람의 움직임을 기록하거나 애니메이터가 만든다. 발이 바닥에 꼭 붙지도 않는다.

## 이 예제의 구현

뼈대와 자세, 가중치, 걷기, 거꾸로 풀기는 CPU에서 한다.

```
{{code}}
```

꼭짓점을 옮기는 것은 정점 셰이더다. 두 가지 섞는 법이 나란히 있다.

```
{{shader}}
```

## 더 나아가기

옮긴 꼭짓점을 그림자와 여러 패스에서 다시 쓰려면, 정점 셰이더 대신 컴퓨트 셰이더로 한 번만 옮겨 버퍼에 적어 둘 수 있다. 언리얼 엔진은 이것을 스킨 캐시라고 하며, 움직이는 몸을 광선 추적으로 그리려면 필요하다. 사람의 몸을 수로 나타내는 연구로는 스캔한 몸에서 모양과 자세의 버릇을 배운 SMPL이 널리 쓰인다. 살을 고치는 쪽에는 보통의 방법으로 옮긴 다음 매끄럽게 펴고 잔무늬를 되돌려 놓는 델타 머시가 있다.

동작 쪽에서는 섞을 동작을 사람이 짜는 대신, 많은 기록 가운데 지금과 **가장 잘 이어지는 순간**을 매번 찾아 재생하는 모션 매칭이 있다. 2016년에 유비소프트의 사이먼 클라벳이 소개했다.

::: silent
- [Jacobson, Deng, Kavan, Lewis — Skinning: Real-time Shape Deformation](https://skinning.org/direct-methods.pdf): 방법들을 견주어 놓은 강의
- [Kavan 외 — Geometric Skinning with Approximate Dual Quaternion Blending](https://users.cs.utah.edu/~ladislav/kavan08geometric/kavan08geometric.pdf): 이중 사원수
- [glTF 2.0 Specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html): 뼈와 가중치와 동작을 적는 법
- [Daniel Holden — Simple Two Joint IK](https://theorangeduck.com/page/simple-two-joint): 두 뼈로 닿기
- [Aristidou, Lasenby — FABRIK](http://andreasaristidou.com/publications/papers/FABRIK.pdf): 뼈가 여럿일 때
- [Loper 외 — SMPL](https://files.is.tue.mpg.de/black/papers/SMPL2015.pdf): 배워서 만든 사람의 몸
- [Mancewicz 외 — Delta Mush](https://history.siggraph.org/learning/delta-mush-smoothing-deformations-while-preserving-detail-by-mancewicz-derksen-and-wilson/): 매끄럽게 펴고 되돌리기
- [Simon Clavet — Motion Matching](https://gdcvault.com/play/1023280/Motion-Matching-and-The-Road): 이어지는 순간을 찾기
:::

## 근거와 참고 자료

2026년 12월 29일에 본문의 서술을 아래 출처와 대조했다. 졸아드는 굵기가 코사인을 따른다는 것은 두 자리의 한가운데를 직접 셈한 것이다. 보조 뼈를 넣는 관행과 사람이 가중치를 칠한다는 이야기는 널리 알려진 것이지만 출처를 따로 찾지 않았다. 스킨 캐시를 여러 패스에서 다시 쓴다는 것도 문서에서 그대로 확인하지는 못했다.

::: silent
- [Skinning 강의 노트 (2014)](https://skinning.org/direct-methods.pdf): 식, 사탕 껍질, 불거짐, 법선, 이 방법의 뿌리
- [Lewis 외 — Pose Space Deformation (2000)](http://www.scribblethink.org/Work/PSD/PSD.pdf): 꺼지는 팔꿈치, 자세에 맞춰 고친 모양
- [Kavan 외 (2007)](https://users.cs.utah.edu/~ladislav/kavan07skinning/kavan07skinning.pdf), [Kavan 외 (2008)](https://users.cs.utah.edu/~ladislav/kavan08geometric/kavan08geometric.pdf): 이중 사원수, 부호 맞추기, 늘이기를 따로 다루기
- [glTF 2.0 Specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html): 뼈 넷씩, 부모를 이어 붙이기, 잇는 법 셋
- [Khronos — glTF Tutorial, Skins](https://raw.githubusercontent.com/KhronosGroup/glTF-Tutorials/main/gltfTutorial/gltfTutorial_020_Skins.md): 처음 자세를 되돌리는 행렬
- [Jonathan Blow — Understanding Slerp, Then Not Using It](https://number-none.com/product/Understanding%20Slerp,%20Then%20Not%20Using%20It/): 섞고 길이를 되돌리는 방법
- [Unity — Blend Trees](https://docs.unity3d.com/Manual/class-BlendTree.html): 걷기와 뛰기 섞기
- [Simple Two Joint IK](https://theorangeduck.com/page/simple-two-joint): 코사인 법칙
- [Unreal Engine — Skeletal Mesh Rendering Paths](https://dev.epicgames.com/documentation/en-us/unreal-engine/skeletal-mesh-rendering-paths-in-unreal-engine): 스킨 캐시
- [SMPL (2015)](https://files.is.tue.mpg.de/black/papers/SMPL2015.pdf), [Motion Matching (GDC 2016)](https://gdcvault.com/play/1023280/Motion-Matching-and-The-Road): 더 나아가기의 서술
:::
