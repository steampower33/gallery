<!-- 좌표계 변환 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 math.ts 전체가 들어간다. -->

::: lead
3차원 물체의 꼭짓점이 화면의 픽셀이 되기까지는 좌표계를 여러 번 갈아탄다. 모델, 세계, 뷰, 클립, NDC, 화면. 이름이 많아서 어렵게 느껴지지만, 단계마다 하는 일은 하나씩이다. 이 장은 같은 장면을 **공간을 바꿔 가며 바깥에서 지켜본다.** 빨간 점 하나의 좌표가 단계마다 어떻게 달라지는지도 함께 따라간다.
:::

:::: step model 모델 공간

## 1. 모델 공간: 물체 자신의 좌표

집 한 채가 있다. 이 집의 꼭짓점 좌표는 **집을 만든 사람이 정한 원점**을 기준으로 적혀 있다. 여기서는 바닥의 한가운데가 원점이다. 이것을 모델 공간이라고 한다. 물체 공간, 로컬 공간이라고도 부른다.

지붕 끝의 빨간 점은 모델 공간에서 $(0, 1.3, 0.5)$다. 왼쪽 위 목록의 첫 줄이다.

모델 공간의 좌표에는 "이 집이 세계의 어디에 있는가"가 들어 있지 않다. 그래서 같은 집을 마을 여기저기에 몇 채든 놓을 수 있다. 꼭짓점 데이터는 하나만 두고, 집마다 **놓는 방법**만 다르게 주면 된다.

장면을 끌면 돌려 볼 수 있다.

::::

:::: step world 세계 공간

## 2. 세계 공간: 모두가 함께 쓰는 좌표

집이 바닥 위의 제자리로 가서 놓였다. 나무와 카메라도 나타났다. 이제 모든 것이 **하나의 원점**을 기준으로 적혀 있다. 이것이 세계 공간이다.

집을 여기에 놓은 것이 **모델 행렬**이다. [앞 장](#/works/transforms)에서 본 크기, 회전, 이동을 곱한 행렬이고, 물체마다 하나씩 있다.

$$\mathbf{p}_\text{세계} = M \cdot \mathbf{p}_\text{모델}$$

::: try
집 돌리기: [[0도|turn=0]] [[30도|turn=30]] [[90도|turn=90]] [[180도|turn=180]]
:::

집을 돌려도 목록의 모델 좌표는 그대로고 세계 좌표만 바뀐다. 꼭짓점 데이터는 건드리지 않고 행렬만 바꾼 것이다.

파란 틀은 카메라가 볼 수 있는 영역이다. 카메라에서 퍼져 나가는 사각뿔에서 앞뒤를 잘라 낸 모양이고, **절두체**(frustum)라고 한다. 가까운 면보다 앞에 있거나 먼 면보다 뒤에 있는 것은 그려지지 않는다.

오른쪽 아래의 작은 화면이 이 카메라가 찍은 결과다. 우리가 지금부터 따라갈 길의 끝이 저기다.

::::

:::: step view 뷰 공간

## 3. 뷰 공간: 카메라가 원점이다

장면 전체가 움직였다. 카메라가 **원점**에 왔고, 정면으로 $-z$ 쪽을 보고 있다. 집과 나무와 바닥이 통째로 따라 움직였으므로 서로의 위치 관계는 그대로다.

달라진 것은 기준뿐이다. 이제 모든 좌표가 "카메라에서 오른쪽으로 얼마, 위로 얼마, 앞으로 얼마"를 뜻한다. 이것이 뷰 공간이다. 카메라 공간, 눈 공간이라고도 한다.

이 일을 하는 것이 **뷰 행렬**이다. 카메라를 움직이는 것과 세계를 반대로 움직이는 것은 화면에서 구별되지 않는다. 그래서 뷰 행렬은 **카메라를 세계에 놓는 행렬의 역행렬**이다.

$$\mathbf{p}_\text{뷰} = V \cdot \mathbf{p}_\text{세계}, \qquad V = (\text{카메라를 놓는 행렬})^{-1}$$

::: try
카메라 위치: [[왼쪽|camYaw=-40]] [[가운데|camYaw=0]] [[오른쪽|camYaw=40]]
:::

카메라를 옮겨도 이 그림에서 카메라는 원점에 그대로 있고 세계가 대신 움직인다.

::: note
카메라가 $-z$를 본다는 것은 약속이다. 오른쪽이 $+x$, 위가 $+y$인 오른손 좌표계에서는 앞이 $-z$가 된다. OpenGL 계열에서 굳어진 관례이고, WebGPU 자체는 어느 쪽을 보라고 정해 두지 않았다. 어느 쪽을 보는지는 다음 단계의 투영 행렬을 어떻게 짜느냐에 달려 있다.
:::

::::

:::: step clip 클립 공간과 NDC

## 4. 투영: 절두체를 상자로

가장 큰 변화가 일어났다. 사각뿔 모양이던 파란 절두체가 **반듯한 상자**가 되었다. 그 안에 든 집과 나무는 함께 찌그러졌다. 멀리 있던 나무가 집보다 작아졌다.

이 상자가 **NDC**(정규화된 장치 좌표)다. 범위가 정해져 있다.

| 축 | 범위 | 뜻 |
| --- | --- | --- |
| x | −1 ~ 1 | 화면의 왼쪽 끝에서 오른쪽 끝 |
| y | −1 ~ 1 | 화면의 아래 끝에서 위 끝 |
| z | 0 ~ 1 | 가까운 면에서 먼 면 (깊이) |

화면의 크기나 비율이 무엇이든, 보이는 것은 모두 이 상자 안에 들어온다. 상자 밖에 있는 것은 보이지 않는 것이다.

여기까지 오는 데는 두 걸음이 필요하다.

**첫째, 투영 행렬을 곱한다.** 결과는 숫자 네 개짜리 좌표고, 이것을 **클립 좌표**라고 한다.

$$\mathbf{p}_\text{클립} = P \cdot \mathbf{p}_\text{뷰}$$

**둘째, 넷째 숫자 $w$로 나머지를 나눈다.** 이것을 원근 나눗셈이라고 한다.

$$\mathbf{p}_\text{NDC} = \left(\frac{x}{w},\ \frac{y}{w},\ \frac{z}{w}\right)$$

목록에서 빨간 점의 클립 좌표와 뷰 좌표를 견주어 보자. **클립 좌표의 $w$가 뷰 좌표의 $z$에서 부호만 바꾼 값이다.** 투영 행렬이 "카메라 앞으로의 거리"를 $w$에 넣어 둔 것이다. 그 값으로 나누니 멀리 있는 것일수록 작아진다. 원근법은 이 나눗셈 하나다.

::: note
정점 셰이더가 내놓는 것은 클립 좌표까지다. 나눗셈은 GPU가 한다. 셰이더가 위치로 내보내는 값이 클립 좌표다.
:::

::::

:::: step divide 왜 나누기 전에 자르는가

## 5. 클립 공간이 따로 있는 이유

투영 행렬과 나눗셈을 한 번에 하지 않고 중간에 클립 좌표라는 단계를 두는 데는 이유가 있다. 이름 그대로 **잘라 내기**(클리핑)를 여기서 한다.

시야각을 넓혔다. 바닥의 선들이 상자의 벽에서 끊긴다. 상자 밖으로 나간 부분은 흐리게 그렸다.

::: try
시야각: [[좁게|fov=30]] [[보통|fov=50]] [[넓게|fov=80]] · 가까운 면: [[가까이|near=0.5]] [[멀리|near=3]]
:::

클립 좌표에서 "보이는 영역 안"의 조건은 단순하다.

$$-w \le x \le w, \qquad -w \le y \le w, \qquad 0 \le z \le w$$

나눗셈 뒤의 범위에 $w$를 곱해 놓은 것이다. 이 검사를 **나누기 전에** 해야 하는 까닭은 카메라 뒤에 있는 점 때문이다. 카메라 뒤의 점은 $w$가 음수다. 그대로 나누면 부호가 뒤집혀서 **화면 앞쪽에 거꾸로 나타난다.** 카메라 바로 옆의 점은 $w$가 0에 가까워서 나눈 값이 터진다. 그래서 먼저 자르고, 남은 것만 나눈다.

삼각형이 경계에 걸치면 GPU가 걸친 부분을 잘라 새 꼭짓점을 만든다. 이 장의 그림도 바닥의 선들을 같은 방법으로 잘랐다.

::::

:::: step screen 화면

## 6. 화면: 픽셀 좌표로

마지막 걸음이다. 상자를 깊이 방향으로 납작하게 눌러서 한 장의 그림으로 만들었다. 오른쪽 아래의 작은 화면과 같은 모양이 되었다.

NDC의 x와 y를 **픽셀 좌표**로 바꾸는 것을 뷰포트 변환이라고 한다. 범위를 늘이고 옮기는 것이 전부다.

$$x_\text{픽셀} = \frac{x + 1}{2} \cdot \text{너비}, \qquad y_\text{픽셀} = \frac{1 - y}{2} \cdot \text{높이}$$

y의 식에 **부호가 뒤집혀 있다.** NDC에서는 위쪽이 양수인데, 화면의 픽셀 좌표는 왼쪽 위가 $(0, 0)$이고 아래로 갈수록 커진다. 이 뒤집힘을 잊으면 그림이 위아래로 뒤집혀 나온다.

z는 버리지 않는다. 0에서 1 사이의 **깊이값**으로 남아서 깊이 버퍼에 적힌다. 어느 것이 앞에 있는지를 가리는 데 쓴다.

목록의 마지막 줄이 빨간 점의 최종 좌표다. 1280×720 화면이라면 그 픽셀에 지붕 끝이 찍힌다.

::::

:::: step free 직접 만져 보기

## 7. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 공간을 바꿔 가며 보자. 장면을 끌면 지켜보는 각도가 바뀐다.

::: try
[[모델|stage=0]] [[세계|stage=1]] [[뷰|stage=2]] [[NDC|stage=3]] [[화면|stage=4]]
:::

- 세계 공간에서 **가까운 면**을 멀리 밀면 집의 앞부분이 잘려 나간다. 작은 화면에서도 같이 잘린다.
- NDC에서 **시야각**을 바꾸면 상자는 그대로고 안의 물체가 커졌다 작아졌다 한다.
- 뷰 공간과 NDC를 오가며 바닥의 모눈을 보자. 고르던 간격이 NDC에서는 먼 쪽으로 갈수록 촘촘해진다.

::::

## 정리

꼭짓점 하나가 지나는 길이다.

| 공간 | 기준 | 여기로 오는 방법 | 누가 하는가 |
| --- | --- | --- | --- |
| 모델 | 물체 자신의 원점 | (꼭짓점 데이터) | |
| 세계 | 장면의 원점 | 모델 행렬 | 정점 셰이더 |
| 뷰 | 카메라 | 뷰 행렬 | 정점 셰이더 |
| 클립 | 보이는 영역 | 투영 행렬 | 정점 셰이더 |
| NDC | 정해진 상자 | $w$로 나눈다 | GPU |
| 화면 | 픽셀 | 뷰포트 변환 | GPU |

셰이더에서는 세 행렬을 미리 곱해 하나로 만들어 쓴다.

$$\mathbf{p}_\text{클립} = P \cdot V \cdot M \cdot \mathbf{p}_\text{모델}$$

## 주의할 점과 한계

- **NDC의 범위는 API마다 다르다.** x와 y는 어디서나 −1에서 1이다. z는 WebGPU와 Direct3D에서 0에서 1이고, OpenGL의 기본값은 −1에서 1이다. OpenGL용으로 짠 투영 행렬을 WebGPU에 그대로 쓰면 깊이의 절반이 잘려 나간다.
- **"왼손 좌표계", "오른손 좌표계"는 API가 아니라 행렬이 정한다.** WebGPU 명세는 NDC와 화면 좌표의 범위와 방향만 정해 두었다. 세계와 뷰 공간을 어느 손으로 쓸지는 우리가 짜는 행렬에 달렸다.
- **이 그림의 NDC는 실제보다 길쭉하다.** 실제 NDC는 x와 y가 같은 길이인 상자다. 여기서는 화면 비율을 알아보기 쉽게 가로로 늘여 그렸다. 깊이도 그림의 안쪽으로 커지게 놓았다.
- **깊이는 고르게 나뉘지 않는다.** NDC의 z는 거리에 비례하지 않는다. 다음 장의 주제다.

## 이 예제의 구현

```
{{code}}
```

## 더 나아가기

다음 장은 이 가운데 투영 행렬 하나를 파고든다. 원근과 직교의 차이, 그리고 깊이값이 왜 가까운 쪽에 몰리는지다. 그 밖에 갈 수 있는 방향은 세 가지다. 첫째는 **클리핑의 실제**로, GPU는 화면 밖으로 조금 나간 삼각형을 자르지 않고 넘어가는 여유 영역을 둔다. 둘째는 **거꾸로 가기**다. 화면의 픽셀과 깊이에서 세계 좌표를 되찾는 일로, 앞의 [디노이징 장](#/works/denoising)에서 재투영에 쓴 것이 이것이다. 셋째는 **법선과 접선의 공간**으로, 노멀 매핑은 여기에 접선 공간을 하나 더 얹는다.

::: silent
- [WebGPU 명세 3.3절 Coordinate Systems, 23.2절](https://www.w3.org/TR/webgpu/): 범위와 뷰포트 변환의 정의
- [LearnOpenGL — Coordinate Systems](https://learnopengl.com/Getting-started/Coordinate-Systems), [Camera](https://learnopengl.com/Getting-started/Camera): 다섯 공간을 차례로 따라가는 설명, 카메라 행렬
- [Song Ho Ahn — OpenGL Transformation](https://www.songho.ca/opengl/gl_transform.html), [OpenGL Projection Matrix](https://www.songho.ca/opengl/gl_projectionmatrix.html): 전체 유도
- [WebGPU Fundamentals — Cameras](https://webgpufundamentals.org/webgpu/lessons/webgpu-cameras.html), [Perspective Projection](https://webgpufundamentals.org/webgpu/lessons/webgpu-perspective-projection.html): 깊이가 0에서 1인 WebGPU 판
- [Scratchapixel — The Projection Matrix, the GPU Rendering Pipeline and Clipping](https://www.scratchapixel.com/lessons/3d-basic-rendering/perspective-and-orthographic-projection-matrix/projection-matrix-GPU-rendering-pipeline-clipping.html): 클립 공간이 있는 이유
- [Fabian Giesen — A trip through the Graphics Pipeline 2011, part 5](https://fgiesen.wordpress.com/2011/07/05/a-trip-through-the-graphics-pipeline-2011-part-5/): 하드웨어가 실제로 하는 클리핑
- [Microsoft — Viewports and Clipping (Direct3D 9)](https://learn.microsoft.com/en-us/windows/win32/direct3d9/viewports-and-clipping): Direct3D 쪽의 같은 내용
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했다. 목록에 보이는 좌표는 실린 코드가 계산한 값이다.

::: silent
- [WebGPU 명세](https://www.w3.org/TR/webgpu/): 정점 셰이더가 클립 좌표를 낸다는 것, 클립 영역의 부등식, NDC가 w로 나눈 값이라는 것, NDC의 범위와 y가 위쪽이라는 것, 화면 좌표의 원점이 왼쪽 위라는 것, 뷰포트 변환 식, 손 방향을 정해 두지 않았다는 것
- [LearnOpenGL — Coordinate Systems](https://learnopengl.com/Getting-started/Coordinate-Systems): 다섯 공간과 세 행렬의 이름, 곱하는 순서, 나눗셈과 클리핑을 GPU가 한다는 것
- [WebGPU Fundamentals — Cameras](https://webgpufundamentals.org/webgpu/lessons/webgpu-cameras.html), [LearnOpenGL — Camera](https://learnopengl.com/Getting-started/Camera): 뷰 행렬이 카메라 행렬의 역행렬이라는 것, 카메라의 세 축을 구하는 법, 카메라가 음의 z를 본다는 관례
- [WebGPU Fundamentals — Perspective Projection](https://webgpufundamentals.org/webgpu/lessons/webgpu-perspective-projection.html): 보는 방향은 투영 행렬이 정한다는 것
- [glClipControl 참조 문서](https://registry.khronos.org/OpenGL-Refpages/gl4/html/glClipControl.xhtml), [Microsoft — Viewports and Clipping](https://learn.microsoft.com/en-us/windows/win32/direct3d9/viewports-and-clipping): OpenGL과 Direct3D의 깊이 범위
- [Song Ho Ahn — OpenGL Projection Matrix](https://www.songho.ca/opengl/gl_projectionmatrix.html), [Scratchapixel — Clipping](https://www.scratchapixel.com/lessons/3d-basic-rendering/perspective-and-orthographic-projection-matrix/projection-matrix-GPU-rendering-pipeline-clipping.html): 나누기 전에 자른다는 것과 그 이유
:::
