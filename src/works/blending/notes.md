<!-- 블렌딩과 투명도 정렬 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자에는 math.ts 전체가 들어간다. -->

::: lead
지금까지는 픽셀에 색을 **덮어썼다**. 유리, 연기, 불꽃, 화면 위의 글자는 그렇게 그릴 수 없다. 뒤의 것이 비쳐 보여야 한다. 새 색을 원래 색과 **섞어서** 적는 것이 블렌딩이다. 식은 간단한데, [깊이 버퍼 장](#/works/depth-buffer)에서 없앴던 골칫거리 하나가 되돌아온다. 그리는 순서다.
:::

:::: step over 위에 올리기

## 1. 위에 올린다

체크무늬 벽 앞에 파란 판을 놓았다. 판이 반쯤 비친다.

픽셀마다 숫자를 하나 더 둔다. **알파**다. 그 픽셀을 얼마나 가리는지를 0에서 1 사이로 적는다. 1이면 완전히 가리고, 0이면 없는 것과 같다.

판의 알파가 0.5면, 판이 절반을 가리고 나머지 절반으로 벽이 보인다. 그래서 색은 이렇게 된다.

$$\text{결과} = \alpha \cdot \text{새 색} + (1 - \alpha) \cdot \text{원래 색}$$

화면에 동그라미 친 픽셀의 계산이 적혀 있다. 이 연산을 **위에 올리기**라고 한다. 영어로는 over다.

"원래 색"은 색 버퍼에 이미 적혀 있는 값이다. GPU는 프래그먼트 셰이더가 낸 색을 그대로 적지 않고, 버퍼의 값을 읽어 와 섞은 다음 다시 적는다.

::::

:::: step alpha 알파

## 2. 알파를 바꿔 보면

::: try
[[0 (안 보임)|alpha=0]] [[0.25|alpha=0.25]] [[0.5|alpha=0.5]] [[0.75|alpha=0.75]] [[1 (불투명)|alpha=1]]
:::

알파가 1이면 식의 뒤쪽 항이 사라져서 그냥 덮어쓰기가 된다. 0이면 앞쪽 항이 사라져서 아무 일도 없다. 그 사이에서는 두 색을 잇는 선 위의 한 점이 된다. [무게중심 좌표 장](#/works/barycentric)의 두 점 섞기와 같은 식이다.

WebGPU에서는 이 식을 **곱할 값 둘**로 설정한다. 새 색에 곱할 값과 원래 색에 곱할 값이다.

| 섞는 법 | 새 색에 곱할 값 | 원래 색에 곱할 값 |
| --- | --- | --- |
| 덮어쓰기 (기본값) | `one` | `zero` |
| 위에 올리기 | `src-alpha` | `one-minus-src-alpha` |
| 더하기 | `one` | `one` |

알파라는 생각은 1977년 말에 Ed Catmull과 Alvy Ray Smith가 내놓았다. 색과 함께 넷째 성분으로 저장하자는 것이었다. 위에 올리기를 비롯한 합성 연산들은 Porter와 Duff가 1984년 논문에서 정리했다.

::::

:::: step sorted 먼 것부터

## 3. 판이 여럿이면

판을 셋 놓았다. 빨강이 가장 멀고, 초록이 가운데, 파랑이 가장 가깝다. **먼 것부터** 차례로 그렸다.

겹친 곳을 보자. 파랑과 빨강이 겹친 곳은 파랑이 더 진하다. 파랑이 앞에 있으니 맞다. 셋이 다 겹친 곳에서도 맨 앞의 파랑이 가장 많이 보인다.

위에 올리기는 이름 그대로다. 나중에 올린 것이 **위**에 온다. 가까운 것을 나중에 그려야 가까운 것이 위에 온다.

::::

:::: step wrong 순서를 바꾸면

## 4. 순서가 결과를 바꾼다

같은 판을 **가까운 것부터** 그렸다. 깊이 테스트는 켜져 있지만 판이 깊이를 적지 않게 해 두었다.

::: try
[[먼 것부터|order=0]] [[가까운 것부터|order=1]]
:::

둘을 오가며 겹친 곳을 보자. 색이 다르다. 이번에는 빨강이 가장 진하다. 가장 먼 판이 맨 위에 올라온 것처럼 보인다.

위에 올리기는 **순서를 바꾸면 답이 달라지는 연산**이다. 빨강 위에 파랑을 올린 것과 파랑 위에 빨강을 올린 것은 다른 색이다. 불투명한 물체는 깊이 버퍼 덕에 순서가 상관없었다. 반투명한 물체는 그렇지 않다.

::::

:::: step holes 깊이를 적으면

## 5. 깊이 버퍼는 도와주지 못한다

그러면 깊이 버퍼를 쓰면 되지 않을까. 판이 깊이를 **적게** 했다. 순서는 여전히 가까운 것부터다.

더 나빠졌다. 파랑 뒤에 있어야 할 초록과 빨강이 **잘려 나갔다**. 파랑을 먼저 그리면서 깊이를 적었고, 뒤에 온 초록과 빨강은 그 자리에서 깊이 테스트에 떨어졌다. 유리창 너머가 안 보이는 셈이다.

::: try
깊이 쓰기: [[끔|write=0]] [[켬|write=1]]
:::

깊이 버퍼는 픽셀마다 깊이를 **하나**만 기억한다. "여기에 가장 가까운 것"을 적는 장치다. 반투명한 것은 가장 가까운 하나로 끝나지 않는다. 그 뒤의 것들도 다 보인다.

그래서 실제 엔진은 이렇게 한다.

1. **불투명한 것을 먼저 다 그린다.** 깊이 테스트도 깊이 쓰기도 켠다.
2. 반투명한 것을 **먼 것부터** 정렬한다.
3. 정렬한 순서대로 그린다. 깊이 테스트는 켜고 **깊이 쓰기는 끈다.**

깊이 테스트를 켜 두는 것은 벽 뒤의 유리가 벽 앞에 그려지지 않게 하려는 것이다. 깊이 쓰기를 끄는 것은 유리가 다른 유리를 막지 않게 하려는 것이다.

::::

:::: step additive 더하기

## 6. 순서가 상관없는 섞기: 더하기

섞는 법을 **더하기**로 바꿨다. 원래 색을 줄이지 않고 새 색을 그대로 더한다.

$$\text{결과} = \alpha \cdot \text{새 색} + \text{원래 색}$$

::: try
[[먼 것부터|order=0]] [[가까운 것부터|order=1]]
:::

순서를 바꿔도 그림이 같다. 덧셈은 순서를 바꿔도 답이 같기 때문이다. 겹친 곳은 점점 밝아져서 흰색이 된다.

물리로 보면 이것은 가리는 것이 아니라 **빛을 내는 것**이다. 불꽃, 불똥, 레이저, 빛줄기를 이렇게 그린다. 정렬할 필요가 없어서 입자 수천 개를 싸게 그릴 수 있다.

::::

:::: step fringe 알파를 미리 곱하기

## 7. 알파를 미리 곱해 둔다

마지막은 색을 저장하는 방식의 이야기다. 텍스처의 가장자리를 크게 확대했다. 맨 위 줄이 텍셀 둘이다. 왼쪽은 불투명한 빨강이고, 오른쪽은 **완전히 투명**하다. 투명한 텍셀에도 색은 적혀 있다. 여기서는 초록이다. 알파가 0이라 보일 일이 없는 색이다.

텍스처를 확대하면 GPU는 두 텍셀 사이를 섞어서 채운다. 가운데 줄이 그 결과다. 색과 알파를 따로 섞었더니 가운데가 **누르스름하다**. 보일 일이 없던 초록이 끼어들었다. 가운데의 색은 빨강과 초록을 반씩 섞은 색이고 알파는 0.5라서, 그 색이 절반만큼 보인다.

::: try
숨은 색: [[초록|hidden=0]] [[검정|hidden=1]] [[흰색|hidden=2]]
:::

숨은 색을 바꾸면 가운데 줄의 테두리가 따라서 바뀐다. 검정이면 어두운 테두리, 흰색이면 밝은 테두리다. 나무 잎이나 머리카락 텍스처의 가장자리에 엉뚱한 색의 띠가 생기는 것이 이 때문이다.

맨 아래 줄은 다르게 했다. 색에 알파를 **미리 곱해서** 저장했다. 투명한 텍셀은 무슨 색이었든 0이 된다. 그러고 나서 섞으면 숨은 색이 끼어들 틈이 없다. 숨은 색을 바꿔도 맨 아래 줄은 그대로다.

알파를 미리 곱한 색은 섞는 식도 조금 다르다. 새 색에는 이미 알파가 곱해져 있으므로 다시 곱하지 않는다.

$$\text{결과} = \text{새 색} + (1 - \alpha) \cdot \text{원래 색}$$

::::

:::: step free 직접 만져 보기

## 8. 직접 만져 보기

화면 왼쪽 위의 "파라미터"에서 값을 바꿔 보자.

::: try
[[판 하나|view=0]] [[판 셋|view=1,mode=0,order=0,write=0]] [[더하기|view=1,mode=1]] [[텍스처 가장자리|view=2]]
:::

- 판 셋에서 깊이 쓰기를 켜고 먼 것부터 그려 보자. 그림이 맞다. 정렬이 맞으면 깊이 쓰기는 해를 끼치지 않는다. 문제는 정렬이 틀렸을 때다.
- 더하기에서 깊이 쓰기를 켜고 가까운 것부터 그리면, 순서가 상관없다던 더하기도 깨진다.

::::

## 정리

- 블렌딩은 새 색과 버퍼의 원래 색을 섞어서 적는다. 위에 올리기는 알파만큼 새 색을, 나머지만큼 원래 색을 쓴다.
- 위에 올리기는 순서에 따라 결과가 다르다. 반투명한 것은 먼 것부터 그려야 한다.
- 깊이 버퍼는 픽셀마다 깊이 하나만 기억하므로 반투명을 풀지 못한다. 불투명한 것을 먼저 그리고, 반투명한 것은 정렬해서 깊이 쓰기를 끄고 그린다.
- 더하기는 순서와 상관없다. 빛을 내는 것에 쓴다.
- 알파를 미리 곱해 두면 텍스처를 섞을 때 숨은 색이 새어 나오지 않는다.

## 주의할 점과 한계

- **정렬로 풀리지 않는 경우가 있다.** 물체 단위로 정렬하므로, 반투명한 물체 둘이 서로 뚫고 지나가거나 물고 덮으면 어떤 순서로도 틀린다. 깊이 버퍼 장의 화가 알고리즘이 겪던 그 문제다. 한 물체 안에서 앞면과 뒷면이 겹치는 것도 마찬가지다.
- **정렬 없이 푸는 방법들이 있다.** 가까운 층부터 한 겹씩 벗겨 내며 여러 번 그리는 방법, 픽셀마다 조각의 목록을 저장하는 방법, 순서가 상관없는 식으로 어림하는 방법이 있다. 모두 비용이 들거나 근사다.
- **뚫린 무늬는 블렌딩 없이 그릴 수 있다.** 철망이나 나뭇잎처럼 보이거나 안 보이거나 둘 중 하나면, 알파가 기준보다 낮은 픽셀을 버리기만 하면 된다. 그러면 깊이 버퍼가 그대로 통한다.
- **섞는 계산은 선형 색 공간에서 해야 맞다.** 화면에 보내는 값은 밝기에 곡선을 먹인 값이다. 그 값을 그대로 섞으면 중간색이 어둡게 나온다. 이 예제는 화면의 숫자를 그대로 섞었다.
- **알파를 미리 곱한 색과 아닌 색을 섞어 쓰면 틀린다.** 식이 다르므로 텍스처, 셰이더, 블렌드 설정이 한 방식으로 맞아야 한다. WebGPU의 캔버스에는 불투명과 미리 곱한 알파, 두 방식만 있다.
- **이 예제의 판은 한 가지 색의 네모다.** 실제 유리는 보는 각도에 따라 비치는 정도가 다르고 빛을 꺾는다.

## 이 예제의 구현

```
{{code}}
```

## 더 나아가기

알파를 미리 곱하면 얻는 것이 하나 더 있다. 알파가 0인데 색이 0이 아닌 픽셀은, 같은 식에 넣으면 저절로 더하기가 된다. 위에 올리기와 더하기를 설정을 바꾸지 않고 한 번에 그릴 수 있다.

::: silent
- [Porter, Duff — Compositing Digital Images (1984)](https://keithp.com/~keithp/porterduff/p253-porter.pdf): 위에 올리기와 알파를 미리 곱하기의 출발점
- [Alvy Ray Smith — Alpha and the History of Digital Compositing (1995)](http://alvyray.com/Memos/CG/Microsoft/7_alpha.pdf): 알파를 만든 사람이 직접 쓴 역사
- [Tom Forsyth — Premultiplied alpha (2006)](https://tomforsyth1000.github.io/blog.wiki.html): 미리 곱하기가 왜 옳은지, 더하기와 하나로 합치는 법
- [Shawn Hargreaves — Premultiplied alpha (2009)](https://shawnhargreaves.com/blog/premultiplied-alpha.html), [Depth sorting alpha blended objects (2009)](https://shawnhargreaves.com/blog/depth-sorting-alpha-blended-objects.html): 가장자리 띠와 정렬의 실전 정리
- [McGuire, Bavoil — Weighted Blended Order-Independent Transparency (2013)](https://jcgt.org/published/0002/02/09/paper.pdf): 정렬 없는 투명도의 여러 방법을 훑고 하나를 제안
- [Cass Everitt — Interactive Order-Independent Transparency (2001)](https://pierremezieres.github.io/site-co-master/references/Interactive%20Order-Independent%20Transparency.pdf): 한 겹씩 벗겨 내는 방법
- [Gritz, d'Eon — The Importance of Being Linear (GPU Gems 3, 2007)](https://developer.nvidia.com/gpugems/gpugems3/part-iv-image-effects/chapter-24-importance-being-linear): 선형 공간에서 섞어야 하는 까닭
- [LearnOpenGL — Blending](https://learnopengl.com/Advanced-OpenGL/Blending): 직접 해 보기
:::

## 근거와 참고 자료

2026년 12월 28일에 본문의 서술을 아래 출처와 대조했다. 표의 "위에 올리기"와 "더하기" 설정은 명세에 나열된 것이 아니라 블렌드 식에서 직접 끌어낸 것이다. 픽셀마다 조각의 목록을 저장하는 방법(Carpenter 1984)은 Wikipedia의 서술로만 확인했다.

::: silent
- [Porter, Duff (1984)](https://keithp.com/~keithp/porterduff/p253-porter.pdf): 위에 올리기의 식, 알파를 미리 곱한 색, 더하기에는 앞뒤가 없다는 것
- [Alvy Ray Smith (1995)](http://alvyray.com/Memos/CG/Microsoft/7_alpha.pdf): 알파를 Catmull과 Smith가 1977년 말에 내놓았다는 것
- [WebGPU 명세](https://www.w3.org/TR/webgpu/): 블렌드 설정의 구조와 곱할 값의 목록, 기본값이 덮어쓰기라는 것, 캔버스의 두 방식
- [McGuire, Bavoil (2013)](https://jcgt.org/published/0002/02/09/paper.pdf): 위에 올리기는 순서를 바꿀 수 없다는 것
- [LearnOpenGL — Blending](https://learnopengl.com/Advanced-OpenGL/Blending): 불투명한 것을 먼저, 반투명한 것은 정렬해서 그린다는 것
- [Shawn Hargreaves — Depth sorting alpha blended objects](https://shawnhargreaves.com/blog/depth-sorting-alpha-blended-objects.html): 깊이 테스트는 켜고 깊이 쓰기는 끈다는 것, 서로 뚫고 지나가면 정렬이 틀린다는 것, 뚫린 무늬는 버리기로 그린다는 것
- [Tom Forsyth — Premultiplied alpha](https://tomforsyth1000.github.io/blog.wiki.html): 필터링에서 숨은 색이 새어 나오는 예, 미리 곱한 식, 알파가 0이면 더하기가 된다는 것
- [NVIDIA — Alpha Blending: To Pre or Not To Pre](https://developer.nvidia.com/content/alpha-blending-pre-or-not-pre): 미리 곱하는 까닭이 텍스처 필터링이라는 것
- [Gritz, d'Eon — The Importance of Being Linear](https://developer.nvidia.com/gpugems/gpugems3/part-iv-image-effects/chapter-24-importance-being-linear), [Alpha compositing — Wikipedia](https://en.wikipedia.org/wiki/Alpha_compositing): 선형 공간에서 섞어야 한다는 것
- [Order-independent transparency — Wikipedia](https://en.wikipedia.org/wiki/Order-independent_transparency), [A-buffer — Wikipedia](https://en.wikipedia.org/wiki/A-buffer): 정렬 없는 방법들의 이름과 연도
:::
