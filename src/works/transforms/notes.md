<!-- 행렬 변환과 동차 좌표 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 math.ts 전체가 들어간다. -->

::: lead
물체를 옮기고, 돌리고, 키우는 일은 전부 **행렬 하나를 곱하는 것**으로 한다. 행렬은 숫자가 든 표처럼 보이지만, 읽는 법을 알면 그림이 보인다. 이 장은 행렬을 "축이 어디로 가는지 적어 둔 것"으로 읽는 법과, 이동까지 행렬에 담으려고 숫자 하나를 더 붙이는 **동차 좌표**를 다룬다.
:::

:::: step basis 행렬 읽기

## 1. 행렬의 열은 축이 가는 곳

화면에 모눈과 글자 F가 있다. 흐린 선이 원래 모양이고, 색이 있는 것이 변환된 모양이다. 빨간 화살표는 **x축의 한 칸**이 간 곳이고, 초록 화살표는 **y축의 한 칸**이 간 곳이다.

왼쪽 위의 행렬을 보자. 빨간 열이 빨간 화살표의 끝 좌표고, 초록 열이 초록 화살표의 끝 좌표다.

**행렬의 열은 각 축이 변환 뒤에 가는 곳이다.** 이것이 행렬을 읽는 법의 전부다.

이것만으로 충분한 이유가 있다. 어떤 점이든 "x축으로 몇 칸, y축으로 몇 칸"으로 적을 수 있다. 점 $(2, 3)$은 x축 두 칸에 y축 세 칸이다. 변환 뒤에는 **새 x축으로 두 칸, 새 y축으로 세 칸**을 가면 된다.

$$\begin{pmatrix} a & c \\ b & d \end{pmatrix} \begin{pmatrix} x \\ y \end{pmatrix} = x \begin{pmatrix} a \\ b \end{pmatrix} + y \begin{pmatrix} c \\ d \end{pmatrix}$$

행렬과 벡터의 곱셈 규칙이 바로 이 말을 식으로 적은 것이다. 모눈 전체가 두 화살표를 따라 함께 움직이는 것이 보인다. 직선은 직선으로 남고, 평행한 선은 평행하게 남고, 원점은 제자리에 있다. 이런 변환을 **선형 변환**이라고 한다.

::::

:::: step scale 크기

## 2. 크기 바꾸기

x축을 두 배로 늘이고 y축을 절반으로 줄였다. 빨간 화살표는 $(2, 0)$으로, 초록 화살표는 $(0, 0.5)$로 갔다. 행렬에는 그 숫자가 그대로 적혀 있다.

$$\begin{pmatrix} s_x & 0 \\ 0 & s_y \end{pmatrix}$$

::: try
[[두 배|sx=2,sy=2]] [[가로만 두 배|sx=2,sy=1]] [[납작하게|sx=2,sy=0.5]] [[원래대로|sx=1,sy=1]]
:::

::::

:::: step rotate 회전

## 3. 돌리기

30도 돌렸다. 길이가 1인 화살표를 각도 $\theta$만큼 돌리면 끝이 $(\cos\theta, \sin\theta)$에 온다. 그것이 빨간 열이다. y축은 x축보다 90도 앞서 있으니 $(-\sin\theta, \cos\theta)$로 간다. 그것이 초록 열이다.

$$\begin{pmatrix} \cos\theta & -\sin\theta \\ \sin\theta & \cos\theta \end{pmatrix}$$

외울 필요가 없다. 두 축이 어디로 가는지 그려 보면 나온다.

::: try
[[0도|angle=0]] [[30도|angle=30]] [[90도|angle=90]] [[180도|angle=180]] [[−45도|angle=-45]]
:::

양의 각도가 반시계 방향인 것은 y축이 위를 향하게 그렸기 때문이다. 화면 좌표처럼 y가 아래로 커지는 곳에서는 같은 행렬이 시계 방향으로 돌린다.

::::

:::: step shear 기울이기

## 4. 기울이기

x축은 그대로 두고 y축만 옆으로 눕혔다. 위로 갈수록 오른쪽으로 더 많이 밀린다. 초록 열이 $(1, 1)$이 되었다.

$$\begin{pmatrix} 1 & k \\ 0 & 1 \end{pmatrix}$$

::: try
[[없음|shear=0]] [[조금|shear=0.5]] [[많이|shear=1]] [[반대로|shear=-1]]
:::

크기, 회전, 기울이기를 섞으면 원점을 지키는 변환은 무엇이든 만들 수 있다. 행렬의 숫자 네 개가 두 화살표의 끝을 마음대로 정하기 때문이다.

::::

:::: step det 행렬식

## 5. 넓이와 뒤집힘: 행렬식

초록 네모는 원래 한 칸짜리 정사각형이었다. 변환 뒤의 넓이가 **행렬식**이다. 두 화살표가 만드는 평행사변형의 넓이이고, [앞 장](#/works/vectors)의 2차원 외적과 같은 식이다.

$$\det = ad - bc$$

지금은 x축 배율이 −1이다. F가 **거울에 비친 모양**이 되었고 행렬식이 음수다.

::: try
[[뒤집기|sx=-1,sy=1]] [[두 배로|sx=2,sy=2]] [[한 줄로|sx=0,sy=1]] [[원래대로|sx=1,sy=1]]
:::

| 행렬식 | 뜻 |
| --- | --- |
| 1보다 크다 | 넓이가 늘어난다 |
| 0과 1 사이 | 넓이가 줄어든다 |
| 0 | 도형이 선이나 점으로 납작해진다. 되돌릴 수 없다 |
| 음수 | 뒤집혔다. 시계 방향으로 돌던 것이 반시계 방향이 된다 |

뒤집힘은 실제로 문제를 일으킨다. 삼각형의 앞면과 뒷면은 꼭짓점이 도는 방향으로 정하므로, 음수 배율을 준 물체는 안팎이 바뀌어 보인다.

::::

:::: step translate 이동

## 6. 이동은 선형이 아니다

F를 오른쪽으로 2, 위로 1 옮겼다. 단순해 보이지만 지금까지의 방식으로는 할 수 없는 일이다.

2×2 행렬은 무엇을 곱해도 원점 $(0, 0)$을 $(0, 0)$으로 보낸다. 0에 무엇을 곱해도 0이기 때문이다. 이동은 원점을 다른 곳으로 보내야 한다.

해결책은 좌표에 **숫자 하나를 더 붙이는 것**이다. 점 $(x, y)$를 $(x, y, 1)$로 적고 행렬을 3×3으로 키운다.

$$\begin{pmatrix} 1 & 0 & t_x \\ 0 & 1 & t_y \\ 0 & 0 & 1 \end{pmatrix} \begin{pmatrix} x \\ y \\ 1 \end{pmatrix} = \begin{pmatrix} x + t_x \\ y + t_y \\ 1 \end{pmatrix}$$

덧붙인 1이 셋째 열과 곱해져서 이동이 더해진다. 화면의 행렬에서 회색 셋째 열이 그것이다. **셋째 열은 원점이 가는 곳**이다. 이렇게 숫자를 하나 더 붙인 좌표를 **동차 좌표**라고 한다.

덧붙이는 숫자가 꼭 1일 필요는 없다. **0을 붙이면 이동이 곱해지지 않는다.**

| 덧붙인 수 | 뜻 | 이동하면 |
| --- | --- | --- |
| 1 | 점 (위치) | 옮겨진다 |
| 0 | 방향 | 그대로다 |

이치에 맞는다. 물체를 옮기면 꼭짓점은 따라가야 하지만, 법선이나 빛의 방향은 물체를 옮겼다고 달라지면 안 된다. 3차원에서는 같은 이유로 4×4 행렬을 쓰고, 넷째 숫자를 $w$라고 부른다.

::::

:::: step compose 순서

## 7. 곱하는 순서

변환 여러 개를 차례로 하는 것은 **행렬을 곱하는 것**이다. 곱한 결과도 행렬 하나이므로, 변환이 몇 개든 꼭짓점마다 곱셈은 한 번이면 된다.

주의할 것은 순서다. 지금은 45도 돌린 뒤에 오른쪽으로 옮겼다.

::: try
[[돌리고 나서 옮기기|order=0]] [[옮기고 나서 돌리기|order=1]]
:::

순서를 바꾸면 F가 전혀 다른 곳에 간다. 먼저 옮기고 나서 돌리면, 옮겨진 채로 **원점을 중심으로** 돌기 때문이다. 회전 행렬은 늘 원점을 축으로 돌린다.

식으로 적을 때는 **오른쪽에 있는 행렬이 먼저 적용된다.**

$$\mathbf{p}' = T \cdot R \cdot S \cdot \mathbf{p}$$

점에 가장 가까운 $S$(크기)가 먼저, 그다음 $R$(회전), 마지막에 $T$(이동)다. 물체를 제자리에서 키우고 돌린 다음 놓을 자리로 옮기는 이 순서가 가장 흔하다.

::: warn
"오른쪽이 먼저"는 점을 **세로로 적고 행렬의 오른쪽에 둘 때**의 규칙이다. 이 글과 WGSL, OpenGL 계열의 관례다. Direct3D 문서처럼 점을 가로로 적고 행렬의 왼쪽에 두는 관례에서는 왼쪽이 먼저다. 두 관례의 행렬은 서로 행과 열을 맞바꾼 것이다. 남의 코드를 읽을 때는 어느 쪽인지부터 확인해야 한다.
:::

::::

:::: step inverse 되돌리기

## 8. 되돌리기: 역행렬

변환을 되돌리는 행렬을 **역행렬**이라고 한다. 지금 화면은 변환 행렬에 그 역행렬을 한 번 더 곱한 결과다. 아무 일도 하지 않는 행렬이 되었고 F가 제자리에 있다.

::: try
[[변환만|undo=0]] [[역행렬까지|undo=1]]
:::

역행렬은 그래픽스에서 "관점을 바꾸는" 데 쓴다. 카메라를 세계에 놓는 행렬이 있으면, 그 역행렬은 **세계를 카메라 기준으로 옮기는** 행렬이다. 다음 장의 뷰 행렬이 이것이다.

행렬식이 0이면 역행렬이 없다. 도형이 선으로 납작해지면 원래 어디에 있었는지 알 길이 없기 때문이다.

::::

:::: step free 직접 만져 보기

## 9. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 가며 행렬의 숫자가 어떻게 달라지는지 보자.

- 값 하나만 바꾸고 행렬의 어느 칸이 달라지는지 본다.
- 회전을 주고 x 배율과 y 배율을 다르게 하면 빨간 열과 초록 열이 더는 직각이 아니다.
- 순서를 바꿔 가며 x 이동을 움직여 보면, 한쪽에서는 F가 옆으로 가고 다른 쪽에서는 비스듬히 간다.

::::

## 정리

| 변환 | 축이 가는 곳 | 원점 |
| --- | --- | --- |
| 크기 | 각 축이 제 방향으로 늘거나 준다 | 그대로 |
| 회전 | 두 축이 함께 돈다 | 그대로 |
| 기울이기 | 한 축이 다른 축 쪽으로 눕는다 | 그대로 |
| 이동 | 축은 그대로다 | 옮겨진다 (셋째 열) |

- 행렬의 열은 축이 가는 곳이고, 마지막 열은 원점이 가는 곳이다.
- 변환을 잇는 것은 행렬을 곱하는 것이고, 순서를 바꾸면 결과가 달라진다.
- 점에는 1을, 방향에는 0을 붙인다.

## 주의할 점과 한계

- **법선은 같은 행렬로 옮기면 안 된다.** 가로로만 늘인 물체의 법선을 같은 행렬로 옮기면 표면에 수직이 아니게 된다. 법선에는 역행렬의 행과 열을 맞바꾼 행렬을 쓴다. 돌리기만 했거나 크기를 모든 축에 똑같이 줬을 때는 같은 행렬을 써도 된다. 크기를 줬다면 길이만 1로 되돌린다.
- **"열 우선"은 저장 순서의 이야기다.** 이 글의 코드와 WGSL은 행렬의 숫자를 열 단위로 늘어놓는다. 이것은 메모리에 적는 순서이고, 곱하는 순서와는 별개의 문제다. 곱하는 순서는 점을 세로로 적느냐 가로로 적느냐가 정한다.
- **덧붙인 수는 0과 1만 있는 것이 아니다.** 이 장에서는 마지막 행이 늘 $(0, 0, 1)$이라 덧붙인 수가 변하지 않았다. 마지막 행을 바꾸면 덧붙인 수가 달라지고, 그 수로 나누는 것이 원근 투영이다. 뒤의 투영 장에서 다룬다.

## 이 예제의 구현

```
{{code}}
```

## 더 나아가기

다음 장은 이 행렬들을 이어서 물체를 화면까지 보내는 [좌표계 변환](#/works/coordinate-spaces)이다. 이 장에서 갈 수 있는 다른 방향은 세 가지다. 첫째는 **법선의 변환**으로, 왜 역행렬의 전치가 필요한지 유도해 보는 것이다. 둘째는 **행렬을 다시 쪼개기**로, 행렬 하나에서 이동, 회전, 크기를 되찾는 분해다. 애니메이션에서 두 변환 사이를 보간할 때 필요하다. 셋째는 **동차 좌표의 본뜻**이다. 덧붙인 수가 0인 점은 "무한히 먼 곳의 점"이고, 여기서 사영 기하와 원근 투영이 나온다. 동차 좌표는 Möbius가 1827년에 내놓았고, 컴퓨터 그래픽스에는 1960년대에 Roberts가 들여왔다.

::: silent
- [3Blue1Brown — Linear transformations and matrices (2016)](https://www.3blue1brown.com/lessons/linear-transformations): 행렬의 열을 축이 가는 곳으로 읽는 법
- [3Blue1Brown — The determinant (2016)](https://www.3blue1brown.com/lessons/determinant): 넓이 배율과 뒤집힘
- [LearnOpenGL — Transformations](https://learnopengl.com/Getting-started/Transformations): 동차 좌표와 곱하는 순서
- [WebGPU Fundamentals — Matrix Math](https://webgpufundamentals.org/webgpu/lessons/webgpu-matrix-math.html): 같은 내용을 WGSL과 자바스크립트로
- [Scratchapixel — Row Major vs Column Major Vector](https://www.scratchapixel.com/lessons/mathematics-physics-for-computer-graphics/geometry/row-major-vs-column-major-vector.html): 저장 순서와 곱하는 순서를 갈라서 설명
- [Scratchapixel — Transforming Normals](https://www.scratchapixel.com/lessons/mathematics-physics-for-computer-graphics/geometry/transforming-normals.html): 법선에 역행렬의 전치를 쓰는 이유
- [Real-Time Rendering 4판 자료](https://www.realtimerendering.com/): 선형대수 부록을 무료로 받을 수 있다
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. Roberts의 1965년 보고서는 원문을 찾지 못해 연대만 이차 자료로 확인했다.

::: silent
- [3Blue1Brown — Linear transformations and matrices](https://www.3blue1brown.com/lessons/linear-transformations), [Transformation matrix — Wikipedia](https://en.wikipedia.org/wiki/Transformation_matrix): 선형 변환의 뜻, 행렬의 열이 기저의 상이라는 것, 크기와 기울이기 행렬, 이동이 선형이 아니라는 것과 동차 행렬, 합성이 곱이라는 것
- [Rotation matrix — Wikipedia](https://en.wikipedia.org/wiki/Rotation_matrix): 회전 행렬, y가 아래로 커지면 같은 행렬이 시계 방향으로 돌린다는 것
- [3Blue1Brown — The determinant](https://www.3blue1brown.com/lessons/determinant), [Invertible matrix — Wikipedia](https://en.wikipedia.org/wiki/Invertible_matrix): 행렬식이 넓이 배율이라는 것, 음수면 뒤집힌다는 것, 0이 아니어야 역행렬이 있다는 것
- [LearnOpenGL — Transformations](https://learnopengl.com/Getting-started/Transformations), [Homogeneous coordinates — Wikipedia](https://en.wikipedia.org/wiki/Homogeneous_coordinates): 덧붙인 수가 0이면 이동하지 않는다는 것, 오른쪽부터 읽는 순서, 무한히 먼 점, Möbius 1827
- [WGSL 명세](https://www.w3.org/TR/WGSL/): 행렬이 열 벡터의 묶음이라는 것, 열 우선 생성자, 행렬과 벡터를 곱하는 두 가지 순서
- [Microsoft — Transforms (Direct3D 9)](https://learn.microsoft.com/en-us/windows/win32/direct3d9/transforms), [Scratchapixel — Row Major vs Column Major Vector](https://www.scratchapixel.com/lessons/mathematics-physics-for-computer-graphics/geometry/row-major-vs-column-major-vector.html): 왼쪽부터 읽는 관례, 저장 순서와 벡터 관례가 별개라는 것
- [LearnOpenGL — Basic Lighting](https://learnopengl.com/Lighting/Basic-Lighting), [Song Ho Ahn — Normal Vector Transformation](https://www.songho.ca/opengl/gl_normaltransform.html): 법선 행렬
- [History of Information — Roberts](https://www.historyofinformation.com/detail.php?entryid=2528): 그래픽스에서의 동차 좌표
:::
