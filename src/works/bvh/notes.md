<!-- BVH 설명 글. vite-plugin-notes.ts 가 빌드할 때 HTML 로 바꾼다 (문법은 그 파일 머리말과 README 참고).
     :::: step <id> <제목> 구역을 읽는 동안 scene 이 index.ts 의 steps[id] 상태가 된다.
     [[라벨|key=값]] 은 누르면 파라미터를 바꾸는 버튼이다.
     끝의 코드 자리표시자 두 곳에는 bvh.ts 와 trace.wgsl 전체가 들어간다 (index.ts 가 처음 나오는 것을 바꾸므로 여기에 그 이름을 적지 않는다). -->

::: lead
BVH(Bounding Volume Hierarchy, 경계 볼륨 계층)가 무엇이고 왜 쓰는지, 어떻게 만들고 어떻게 탐색하는지를 단계별로 따라간다. 글을 내리면 화면의 장면이 지금 읽는 단계에 맞춰 바뀐다. 장면을 끌면 카메라가 돌고 휠로 확대한다.
:::

:::: step scene 문제

## 1. 문제: 광선 하나에 삼각형 3만 개

지금 화면은 삼각형 29,954개짜리 장면을 픽셀마다 광선을 하나씩 쏴서 그린 것이다. 레이트레이싱의 핵심 질문은 **"이 광선이 가장 먼저 맞는 삼각형은 무엇인가"**다.

아무 구조 없이 풀면 광선마다 삼각형을 전부 검사해야 한다. 1920×1080 화면이면 픽셀당 광선 하나만 쏴도 약 620억 번의 삼각형 검사다. 매 프레임.

그런데 대부분의 검사는 헛일이다. 화면 왼쪽 위의 하늘을 향한 광선이 오른쪽 아래의 구에 든 삼각형을 검사할 이유가 없다. 필요한 것은 **"이 광선은 저쪽 삼각형들과는 상관없다"를 한 번에 알아내는 방법**이다.

::::

:::: step root 상자 하나로 감싸기

## 2. 상자 하나로 감싸기

장면 전체를 감싸는 상자가 하나 나타났다. 이 상자를 **경계 볼륨**(bounding volume)이라고 한다. 쓸모는 단순하다. **광선이 상자를 빗나가면 그 안의 삼각형은 하나도 볼 필요가 없다.** 삼각형 3만 번의 검사가 상자 검사 한 번으로 끝난다.

경계 볼륨은 물체를 완전히 감싸면서 광선과의 교차 검사가 싸야 한다. 거의 항상 **AABB**(축에 정렬된 직육면체)를 쓴다. 최소점과 최대점, 숫자 6개면 된다. 구, OBB(회전된 상자), k-DOP을 쓰는 경우도 있다.

### 광선-AABB 검사: slab 방법

AABB는 x, y, z 세 쌍의 평행한 평면(slab) 사이의 교집합이다. 축마다 광선이 두 평면을 지나는 t 구간을 구하고, 세 구간이 겹치면 맞은 것이다 (Kay & Kajiya 1986).

```
t1 = (최소점 - 원점) / 방향      // 축마다
t2 = (최대점 - 원점) / 방향
들어감 = max(min(t1, t2) 의 세 성분)
나감   = min(max(t1, t2) 의 세 성분)
맞음   = 나감 >= max(들어감, 0)  그리고  들어감 < 지금까지의 최단 거리
```

나눗셈은 광선마다 `1 / 방향`을 한 번만 구해 곱셈으로 바꾼다. 분기가 없어서 GPU와 SIMD에 잘 맞는다. 방향 성분이 0이고 원점이 정확히 그 평면 위에 있으면 0 × ∞ = NaN이 되므로, 이 예제는 0에 가까운 성분을 아주 작은 값으로 밀어 둔다.

하지만 상자 하나로는 부족하다. 이 장면에서는 거의 모든 광선이 루트 상자에 맞으므로 걸러지는 것이 없다.

::::

:::: step split 나누고 또 나누기

## 3. 둘로 나누고, 또 나누기

그래서 삼각형을 두 무리로 나누고 무리마다 상자를 다시 씌운다. 지금 화면이 그 상태다. 광선이 한쪽 상자를 빗나가면 삼각형 절반이 한 번에 사라진다. 이걸 각 무리 안에서 계속 반복하면 **상자의 트리**가 된다. 이것이 BVH다.

::: try
트리 깊이: [[1|boxDepth=1]] [[2|boxDepth=2]] [[3|boxDepth=3]] [[4|boxDepth=4]] [[6|boxDepth=6]] [[9|boxDepth=9]]
:::

깊이를 올릴수록 상자가 둘, 넷으로 갈라지며 물체에 달라붙는 것을 볼 수 있다. 정렬된 배열에서 이진 탐색을 하면 $N$번이 $\log N$번으로 줄어드는 것과 같은 원리를 3차원 공간에 적용한 것이다.

| 용어 | 뜻 |
| --- | --- |
| **루트** | 장면 전체를 감싸는 상자. 깊이 1이 루트다. |
| **내부 노드** | 자식 노드 둘(이진 BVH)과, 두 자식을 모두 감싸는 AABB를 가진다. |
| **리프 노드** | 실제 프리미티브(삼각형) 몇 개와 그것들을 감싸는 AABB를 가진다. |

꼭 기억할 성질 두 가지. 깊이 3~4에서 직접 확인할 수 있다.

- **부모 상자는 자식 상자를 완전히 포함한다.** 그래서 부모를 빗나가면 자손 전체를 건너뛸 수 있다.
- **형제 상자끼리는 겹칠 수 있다.** BVH는 *물체*를 나누지 *공간*을 나누지 않는다. 삼각형 하나는 정확히 리프 하나에만 들어가지만, 두 리프의 상자는 공간에서 겹쳐도 된다. 겹침이 많을수록 광선이 양쪽을 다 내려가야 해서 느려진다. 좋은 BVH란 결국 겹침과 빈 공간이 적은 BVH다.

나눌 때는 삼각형의 **중심점**이 분할 평면의 어느 쪽에 있는지로 정한다. 삼각형 자체는 쪼개지 않는다. 구간을 제자리에서 둘로 가르는 과정은 퀵소트의 partition과 똑같다.

::::

:::: step leaves 리프까지

## 4. 리프까지 내려가면

나누기를 끝까지 한 모습이다. 가장 작은 상자들이 **리프**이고, 리프 하나가 삼각형 몇 개를 감싼다. 삼각형이 충분히 적어지면 더 나누지 않고 멈춘다.

::: try
리프당 최대 삼각형: [[1|leaf=1]] [[4|leaf=4]] [[16|leaf=16]]
:::

크게 하면 노드 수와 깊이가 줄고(상자 테스트 감소) 리프에서 삼각형 테스트가 늘어난다. 화면 아래 통계의 노드 수와 최대 깊이가 같이 바뀐다. 구현마다 다르지만 보통 2~8개 정도로 둔다. 이 장면에서 SAH 비용은 리프 크기 1에서 13.7, 2에서 12.7, 4에서 13.0, 8에서 14.2, 16에서 16.6이었다.

### 빌드 순서 정리

1. 삼각형 전부를 담은 루트 노드를 만들고 AABB를 계산한다.
2. 삼각형들을 두 무리로 나눈다. (어디서 자를지가 품질을 결정한다. 6단계에서 다룬다.)
3. 각 무리로 자식 노드를 만들고 같은 일을 반복한다.
4. 삼각형이 충분히 적어지면 멈추고 리프로 둔다.

### 노드를 메모리에 놓는 법

포인터로 엮지 않고 배열 하나에 납작하게 넣는다. 이 예제의 노드는 32바이트다.

```
struct Node {
  mn: vec3f, leftFirst: u32,  // 내부: 왼쪽 자식 번호 (오른쪽은 +1) / 리프: 첫 삼각형 번호
  mx: vec3f, count: u32,      // 리프: 삼각형 수 / 내부: 0
}
```

- 자식 둘을 항상 나란히 할당하면 번호 하나로 둘 다 가리킬 수 있다.
- 삼각형 배열을 BVH 순서로 재배열해 두면 리프는 `(첫 번호, 개수)`만 있으면 된다.
- `count`가 0인지로 내부 노드와 리프를 구분하므로 필드 하나를 두 용도로 쓴다.
- 32바이트라 노드 두 개가 캐시 라인(64바이트) 하나에 들어간다. CPU 구현에서 흔히 쓰는 배치다.

::::

:::: step traverse 탐색 비용

## 5. 탐색: 광선 하나가 치르는 비용

화면이 히트맵으로 바뀌었다. **픽셀 색 = 그 광선이 한 상자 + 삼각형 테스트 횟수**다. 전수 검사였다면 모든 픽셀이 29,954였을 것이, 수십~백여 번으로 줄어 있다.

```
루트에서 시작
  광선이 이 노드의 상자를 빗나가면 → 끝 (자손 전체를 건너뜀)
  리프면 → 들어 있는 삼각형을 전부 검사, 가장 가까운 교차를 기억
  내부 노드면 → 두 자식에 대해 같은 일을 반복
```

히트맵에서 읽을 것.

- **하늘은 어둡다.** 루트만 보고 끝나기 때문이다.
- **물체의 윤곽선이 가장 뜨겁다.** 윤곽을 스치는 광선은 상자는 여러 겹 맞는데 삼각형은 계속 빗나가, 깊이 들어갔다 나오기를 반복한다.

::: try
같이 보기: [[히트맵만|heat=1, boxDepth=0]] [[히트맵 + 상자|heat=1, boxDepth=5]] [[원래 장면|heat=0, boxDepth=0]]
:::

실제 구현에서 중요한 세 가지.

- **재귀 대신 스택.** 셰이더(WGSL)는 재귀를 허용하지 않는다. CPU 구현도 보통 명시적인 스택을 쓴다. 나중에 볼 노드 번호를 작은 배열에 쌓아 둔다. 스택 깊이는 트리 깊이를 넘지 않는다.
- **가까운 자식부터.** 두 자식 상자를 모두 검사해 광선이 먼저 들어가는 쪽으로 내려간다. 거기서 교차를 찾으면 "지금까지 가장 가까운 거리"가 줄어들고, 그보다 멀리서 시작하는 상자는 열어 보지 않고 버릴 수 있다. BVH 탐색 성능의 큰 부분이 이 가지치기에서 나온다.
- **아무거나 하나(any-hit).** 그림자 광선은 "가려졌는가"만 알면 되므로 처음 맞는 순간 끝낸다. 가장 가까운 것을 찾을 때보다 훨씬 싸다.

::::

:::: step sah 어디서 자를 것인가

## 6. 어디서 자를 것인가

같은 장면이라도 **어디서 자르느냐**에 따라 트리의 품질이 달라진다. 지금 화면은 가장 단순한 중점 분할로 만든 트리의 히트맵이다. 두 방식을 번갈아 눌러 보면 SAH 쪽이 전체적으로 식는다. 화면 아래 통계의 SAH 비용도 같이 바뀐다.

::: try
분할 방식: [[중점 분할|split=0]] [[SAH|split=1]]
:::

::: try
상자로 비교: [[상자 보기|heat=0, boxDepth=5]] [[히트맵 보기|heat=1, boxDepth=0]]
:::

중점 분할은 큰 바닥 삼각형과 촘촘한 매듭이 한 상자에 섞이는 곳에서 특히 나쁘다.

| 방법 | 내용 | 특징 |
| --- | --- | --- |
| **중점 분할** | 가장 긴 축의 한가운데에서 자른다. | 가장 단순하고 빠르다. 삼각형이 고르게 퍼져 있으면 괜찮지만, 크기와 밀도가 제각각이면 품질이 떨어진다. |
| **개수 반반** (median) | 개수가 같아지게 자른다. | 트리는 균형이 잡히지만 균형이 곧 속도는 아니다. 빈 공간을 잘라내지 못한다. |
| **SAH** | 아래의 비용 추정식이 최소가 되는 곳에서 자른다. | 사실상 표준. 빌드는 느리지만 탐색이 빨라진다. |

### SAH (Surface Area Heuristic)

근거는 기하 확률의 한 사실이다. **볼록한 도형 A 안에 볼록한 도형 B가 들어 있을 때, A를 지나는 고르게 분포한 임의의 광선이 B도 지날 확률은 겉넓이의 비**다.

$$
P(B \mid A) = \frac{S(B)}{S(A)}
$$

그러면 노드 $P$를 왼쪽 $L$과 오른쪽 $R$로 나누는 분할의 기대 비용을 이렇게 추정할 수 있다. $S$는 상자의 겉넓이, $N$은 삼각형 수, $C_t$는 상자 하나를 탐색하는 비용, $C_i$는 삼각형 하나와 교차 검사하는 비용이다.

$$
C = C_t + \frac{S(L)}{S(P)}\,N_L\,C_i + \frac{S(R)}{S(P)}\,N_R\,C_i
$$

말로 풀면 "상자가 클수록 광선에 자주 맞고, 맞으면 안에 든 삼각형 수만큼 일을 한다"다. 그래서 SAH는 **넓이 × 개수**의 합이 작은 분할, 즉 큰 상자에는 삼각형이 적고 삼각형이 많은 쪽은 작은 상자에 꽉 들어차는 분할을 고른다. 빈 공간을 일찍 잘라내는 효과가 여기서 나온다.

후보 평면을 삼각형마다 전부 평가하면 느리므로, 축을 일정한 수의 칸(bin)으로 나누어 칸의 경계만 후보로 본다. 이것이 **binned SAH**다. BVH 빌드에는 Wald(2007)가 적용했고, 그 전에 kd-tree 빌더에서 먼저 쓰였다. 왼쪽에서 한 번, 오른쪽에서 한 번 훑으면 모든 후보의 비용이 나온다. Wald의 논문은 중심점이 가장 넓게 퍼진 축 하나만 나누고 16칸이면 최적에 아주 가깝다고 보고한다. 이 예제는 그와 달리 세 축을 모두 16칸으로 나눠 3축 × 15개 = 45개 후보 중 가장 싼 것을 고른다.

::: note
이 예제에서 잰 값. 화면 아래의 "SAH 비용"은 트리 전체에 대해 위 추정식을 합한 것으로, 광선 하나가 치를 것으로 기대되는 테스트 횟수에 해당한다. 삼각형 29,954개에서 중점 분할 18.4, SAH 13.0이었다.
:::

::::

:::: step scale 삼각형이 늘어나면

## 7. 삼각형이 늘어나면

BVH를 쓰는 진짜 이유는 여기에 있다. 장면 디테일을 올려 삼각형을 약 25배로 늘려도 히트맵 색은 조금만 변한다.

::: try
장면 디테일: [[1 (약 3천 개)|detail=1]] [[3 (약 3만 개)|detail=3]] [[5 (약 8만 개)|detail=5]]
:::

균형 잡힌 트리라면 삼각형 수가 2배가 되어도 깊이는 한 단계만 늘어난다. 그래서 광선 하나의 탐색 비용은 평균적으로 $O(\log N)$에 가깝게 늘어난다. 전수 검사는 삼각형 수에 정비례해서 느려진다.

| 장면 디테일 | 삼각형 | 트리 최대 깊이 | SAH 비용 |
| --- | --- | --- | --- |
| 1 | 3,330 | 14 | 10.6 |
| 3 | 29,954 | 19 | 13.0 |
| 5 | 83,202 | 21 | 13.8 |

이 예제에서 잰 값이다. 삼각형이 25배가 되는 동안 깊이는 7단계, SAH 비용은 3 남짓 늘었다.

::: warn
$O(\log N)$은 평균적인 경우의 이야기이고 보장이 아니다. SAH로 만든 트리는 일부러 균형을 맞추지 않으며, 상자가 많이 겹치면 광선이 양쪽 자식을 모두 내려가야 해서 더 느려진다.
:::

::::

:::: step free 직접 만져 보기

## 8. 직접 만져 보기

여기서부터는 기본 상태다. 화면의 파라미터 패널에서 값을 자유롭게 바꿔 볼 수 있다. 위쪽 단계로 스크롤하면 그 단계의 상태로 돌아간다.

| 조작 | 볼 것 |
| --- | --- |
| 박스 표시 깊이를 끝까지 올린 채 리프당 최대 삼각형을 바꾼다 | 리프 상자의 크기와 개수가 바뀐다. |
| 히트맵을 0.5쯤으로 섞는다 | 장면의 어느 부분이 비싼지 형태와 함께 보인다. |
| 히트맵 눈금을 낮춘다 | 작은 차이가 강조된다. 분할 방식을 바꿔 가며 비교하기 좋다. |

::::

## 더 읽기: 다른 빌드 방법들

- **LBVH** (Lauterbach 외 2009, Karras 2012): 중심점을 모턴 코드(공간 채움 곡선 위의 순서)로 바꿔 정렬한 뒤, 정렬된 순서의 연속 구간을 노드로 삼는다. Lauterbach의 방법은 트리를 한 단계씩 만들고, Karras가 트리 전체를 한 번에 병렬로 만드는 방법을 내놓았다. 매우 빠르지만 공간의 한가운데에서만 자르는 셈이라 트리 품질은 SAH보다 낮다. 매 프레임 다시 만들어야 하는 경우에 쓴다.
- **HLBVH** (Pantaleoni & Luebke 2010): 위쪽 몇 단계는 SAH, 아래쪽은 LBVH로 만들어 절충한다.
- **SBVH** (spatial splits): 긴 삼각형을 여러 리프에 걸치게 허용해 겹침을 줄인다. 길고 가느다란 삼각형이 비스듬히 놓인 장면에서 효과가 크고, 잘게 쪼개진 메시에서는 이득이 작다.
- **넓은 BVH** (BVH4, BVH8): 노드가 자식을 4개나 8개 가진다. SIMD로 자식 상자들을 한 번에 검사할 수 있어 Embree 같은 CPU 레이트레이서가 쓴다.
- **삽입식**: 물체를 하나씩 넣으면서 비용(겉넓이)이 가장 적게 늘어나는 자리를 찾는다. BVH를 자동으로 만드는 첫 알고리즘(Goldsmith & Salmon 1987)이 이 방식이었고, 물리 엔진의 동적 트리(Box2D 등)가 지금도 쓴다.

## 다른 가속 구조와 비교

| 구조 | 나누는 대상 | 장점 | 단점 |
| --- | --- | --- | --- |
| **BVH** | 물체 | 물체 하나가 리프 하나에만 들어가 메모리 상한이 명확하다(노드 최대 2N-1). 물체가 움직이면 상자만 고치면 된다(refit). kd-tree보다 빌드가 빠르다. | 형제가 겹칠 수 있어 앞에서 맞아도 뒤쪽을 확인해야 할 때가 있다. |
| **kd-tree** | 공간 (평면 하나로) | 자식이 겹치지 않아 앞에서 맞으면 바로 끝낼 수 있다. 한때 레이트레이싱에 가장 좋은 구조로 여겨졌다. | 삼각형이 여러 리프에 중복된다. 빌드가 느리고, refit이 불가능해 움직이는 장면에 약하다. |
| **균일 격자** | 공간 (같은 크기 칸) | 만들기 쉽고 빠르다. 고르게 퍼진 장면에 좋다. | "경기장 안의 찻주전자" 문제: 밀도가 고르지 않으면 한 칸에 전부 몰린다. |
| **옥트리** | 공간 (8등분) | 밀도에 적응한다. 복셀 데이터에 잘 맞는다. | 분할 위치가 고정이라 삼각형 메시에는 BVH보다 덜 맞는다. |

::: warn
균일 격자와 옥트리 줄의 장단점은 출처로 확인하지 못했다. 널리 알려진 설명을 옮긴 것이다.
:::

지금은 BVH가 레이트레이싱의 사실상 표준 가속 구조다. Embree와 OptiX는 BVH를 쓴다. 하드웨어 레이트레이싱 API(DXR, Vulkan RT, Metal)는 가속 구조의 내부 형식을 공개하지 않고 구현에 맡기지만, 실제 구현은 BVH를 쓰는 것이 보통이다.

## 움직이는 장면

- **Refit**: 트리 모양은 그대로 두고 리프에서 루트 방향으로 상자만 다시 계산한다. 매우 싸지만(노드를 한 번씩만 훑는다), 물체가 많이 움직이면 상자가 커지고 겹쳐서 품질이 나빠진다. 그래서 몇 프레임마다 새로 만든다.
- **2단계 구조 (TLAS / BLAS)**: 메시마다 BVH(BLAS)를 한 번 만들어 두고, 그 위에 "메시 인스턴스들의 BVH"(TLAS)를 보통 매 프레임 새로 만든다. 광선이 TLAS 리프에 닿으면 인스턴스의 역변환으로 광선을 메시 공간으로 옮겨 BLAS를 탐색한다. 단단한 물체가 움직이거나 같은 메시를 여러 번 놓을 때 BLAS를 건드릴 필요가 없다. DXR과 Vulkan RT의 API가 이 구조를 그대로 드러낸다.
- **빠른 재빌드**: 변형이 심한 메시(캐릭터, 천)는 LBVH류로 매 프레임 새로 만든다.

## 레이트레이싱 말고도

- **충돌 감지 broad phase**: 물체들의 AABB 트리로 "겹칠 가능성이 있는 쌍"만 빠르게 추린다. Box2D의 동적 트리, Bullet의 dbvt가 예다. 여기서는 움직임을 견디도록 상자를 조금 크게 잡아(fat AABB) 매번 고치지 않는다.
- **프러스텀 컬링**: 카메라 절두체 밖의 상자는 자손 전체를 그리지 않는다.
- **피킹, 최근접점 질의, 범위 질의**: 마우스로 물체 고르기, 가장 가까운 표면 찾기 등.
- **메시 처리**: 자기 교차 검사, 메시 간 불리언, 거리장(SDF) 굽기.

## 이 예제의 구현

1. `scene.ts`: 바닥(삼각형 2개), 토러스 매듭, 구 32개를 삼각형으로 만든다. 일부러 크기와 밀도를 고르지 않게 했다.
2. `bvh.ts`: CPU(자바스크립트)에서 BVH를 만든다. 결과는 32바이트 노드 배열과 삼각형 재배열 순서다.
3. `index.ts`: 노드 배열과 재배열한 삼각형을 스토리지 버퍼 두 개로 올린다. 분할 방식, 리프 크기, 디테일이 바뀌면 다시 만들어 올린다.
4. `trace.wgsl`: 전체 화면 삼각형 하나를 그리고, 프래그먼트 셰이더가 픽셀마다 광선을 만들어 BVH를 탐색한다. 맞은 점에서 해 방향으로 그림자 광선을 한 번 더 쏜다.

상자 선은 래스터화로 그린 것이 아니다. 같은 광선으로 트리를 정해진 깊이까지만 내려가, 그 깊이의 상자에 들어가는 점과 나가는 점이 상자 모서리 근처인지 계산해 색을 얹는다.

### 빌더 (bvh.ts)

```
{{builder}}
```

### 셰이더 (trace.wgsl)

```
{{shader}}
```

## 주의할 점과 한계

- **스택 넘침.** 셰이더의 스택은 48칸 고정이다. 빌더가 깊이 40에서 강제로 리프를 만들어 넘지 않게 한다. 퇴화한 입력(같은 위치에 겹친 삼각형 수만 개)에서는 그 리프가 커질 수 있다.
- **빌드는 메인 스레드에서 돈다.** 삼각형 8만 개에서 SAH 빌드가 약 0.2초 걸려 슬라이더를 움직일 때 잠깐 멈춘다. 실제로는 워커나 GPU 빌드로 옮긴다.
- **SAH의 종료 조건을 단순화했다.** 원래는 "더 나누는 비용이 리프로 두는 비용보다 크면 멈춘다"까지 SAH로 판단한다. 여기서는 슬라이더의 효과가 분명하도록 개수만으로 멈춘다.
- **SAH는 추정이다.** 광선이 고르게 분포하고 가려짐이 없다고 가정한다. 실제 광선은 카메라와 빛에서 나오므로 SAH 비용이 낮다고 항상 더 빠른 것은 아니다. 다만 대부분 잘 맞는다.
- **프래그먼트 셰이더 탐색은 학습용이다.** 실제 실시간 레이트레이싱은 하드웨어 가속 구조를 쓰거나 컴퓨트 셰이더에서 탐색한다. 컴퓨트 셰이더 쪽에는 넓은 BVH와 압축 노드를 쓰는 방법도 있지만, GPU에서는 이진 BVH로도 충분하다는 평가가 있다. WebGPU 표준에는 아직 하드웨어 레이트레이싱 API가 없다 (2026년 12월 기준). 2026년 10월에 가속 구조와 ray query 제안이 표준화 저장소에 올라와 논의 중이다.

## 더 나아가기

이 장의 BVH는 한 번 만들고 고정된 장면을 프래그먼트 셰이더로 탐색한다. 여기서 갈 수 있는 방향은 네 가지다. 첫째는 이 BVH 위에 **패스 트레이서**를 올리는 것이다. 둘째는 **움직이는 장면**으로, refit과 2단계 구조(TLAS, BLAS)를 직접 구현해 보는 것이다. 셋째는 **GPU에서 BVH 만들기**로, 모턴 코드로 정렬해 컴퓨트 셰이더에서 트리를 짓는다. 넷째는 **더 빠른 트리**로, 공간 분할(SBVH)과 넓은 BVH, 압축 노드가 있다.

::: silent
**전체 지도**

- [Meister 외 — A Survey on Bounding Volume Hierarchies for Ray Tracing (Eurographics STAR 2021)](https://meistdan.github.io/publications/bvh_star/paper.pdf): 분야 전체를 정리한 서베이. 아래 주제가 모두 한 절씩 들어 있고 끝에 실전 권고가 있다
- [Physically Based Rendering 4판, 7장](https://pbr-book.org/4ed/contents): SAH와 HLBVH 빌더를 전체 소스와 함께 설명한다

**패스 트레이서로**

- [Ray Tracing in One Weekend 시리즈](https://raytracing.github.io/): 패스 트레이서를 처음부터 만든다. 이 BVH 위에 올리기 가장 자연스러운 다음 단계
- [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh): 자바스크립트 BVH와 WebGPU 컴퓨트 셰이더 패스 트레이싱 예제. 이 프로젝트와 가장 가까운 기존 코드

**움직이는 장면**

- [Jacco Bikker — How to build a BVH, 4~9편](https://github.com/jbikker/bvh_article): refit, TLAS와 BLAS, GPU로 탐색 옮기기를 이 장과 같은 코드 스타일로 이어 간다
- [Wald, Boulos, Shirley — Ray Tracing Deformable Scenes using Dynamic Bounding Volume Hierarchies (2007)](https://www.sci.utah.edu/~wald/Publications/2007/DynBVH/togbvh.pdf): refit을 다룬 논문
- [Erin Catto — Dynamic Bounding Volume Hierarchies (GDC 2019)](https://box2d.org/files/ErinCatto_DynamicBVH_Full.pdf): 물리 엔진 쪽 이야기. 삽입, 회전, 부풀린 AABB
- [DirectX Raytracing 기능 명세](https://microsoft.github.io/DirectX-Specs/d3d/Raytracing.html): 실제 API가 TLAS, BLAS, 인스턴스, 갱신을 어떻게 드러내는지

**GPU에서 BVH 만들기**

- [Karras — Maximizing Parallelism in the Construction of BVHs, Octrees, and k-d Trees (2012)](https://research.nvidia.com/publication/2012-06_maximizing-parallelism-construction-bvhs-octrees-and-k-d-trees): 컴퓨트 셰이더로 LBVH를 지으려면 구현할 논문
- [Karras, Aila — Fast Parallel Construction of High-Quality Bounding Volume Hierarchies (2013)](https://research.nvidia.com/publication/2013-07_fast-parallel-construction-high-quality-bounding-volume-hierarchies): LBVH의 품질을 GPU에서 고치는 방법
- [Meister, Bittner — Parallel Locally-Ordered Clustering for Bounding Volume Hierarchy Construction (2017)](https://meistdan.github.io/publications/ploc/paper.pdf): LBVH보다 품질이 좋은 GPU 빌더
- [Aila, Laine — Understanding the Efficiency of Ray Traversal on GPUs (2009)](https://research.nvidia.com/publication/2009-08_understanding-efficiency-ray-traversal-gpus): GPU 스택 탐색의 기준이 되는 논문

**더 빠른 트리**

- [Stich, Friedrich, Dietrich — Spatial Splits in Bounding Volume Hierarchies (2009)](https://nvidia.com/docs/io/77714/sbvh.pdf): SBVH. 이 장에서 본 "큰 바닥 삼각형" 문제를 직접 겨냥한다
- [Ylitie, Karras, Laine — Efficient Incoherent Ray Traversal on GPUs Through Compressed Wide BVHs (2017)](https://research.nvidia.com/publication/2017-07_efficient-incoherent-ray-traversal-gpus-through-compressed-wide-bvhs): GPU 패스 트레이서가 쓰는 압축 8분기 BVH
- [Aila, Karras, Laine — On Quality Metrics of Bounding Volume Hierarchies (2013)](https://research.nvidia.com/publication/2013-09_quality-metrics-bounding-volume-hierarchies): SAH 비용이 실제 속도를 다 예측하지 못하는 이유
- [Ize — Robust BVH Ray Traversal (JCGT 2013)](https://jcgt.org/published/0002/02/02/): slab 검사가 부동소수점 오차로 교차를 놓치는 문제와 해결
- [tinybvh](https://github.com/jbikker/tinybvh), [madmann91/bvh](https://github.com/madmann91/bvh): 넓은 BVH, 공간 분할, TLAS와 BLAS까지 들어 있는 읽기 좋은 구현

**WebGPU의 레이 트레이싱**

- [gpuweb 가속 구조 제안 (2026년 10월)](https://github.com/gpuweb/gpuweb/pull/11054): WebGPU 레이 트레이싱이 설계되고 있는 곳
:::

## 근거와 참고 자료

2026년 12월 27일에 본문의 서술을 아래 출처와 대조했고, 이 예제에서 잰 숫자는 다시 쟀다. Jacco Bikker의 연재 글은 그날 사이트가 열리지 않아 글 대신 함께 공개된 코드와 대조했다. 근거를 찾지 못한 서술은 본문에 그렇게 적었다.

::: silent
- [Meister 외 — A Survey on Bounding Volume Hierarchies for Ray Tracing (2021)](https://meistdan.github.io/publications/bvh_star/paper.pdf): 평균적으로 로그 시간이라는 것, AABB를 거의 항상 쓴다는 것, 가까운 자식부터 탐색과 가지치기, 그림자 광선의 조기 종료, 노드 최대 2N-1, SAH의 가정과 한계, LBVH와 HLBVH와 SBVH, 넓은 BVH와 Embree, kd-tree와의 비교, refit, 2단계 구조, 하드웨어 API가 내부 형식을 정하지 않는다는 것
- [Physically Based Rendering 4판, 7.3 Bounding Volume Hierarchies](https://pbr-book.org/4ed/Primitives_and_Intersection_Acceleration/Bounding_Volume_Hierarchies): 겉넓이 비 확률과 SAH, HLBVH, 납작한 배열, 스택 깊이가 트리 깊이를 넘지 않는다는 것. [Further Reading](https://pbr-book.org/4ed/Primitives_and_Intersection_Acceleration/Further_Reading)에 논문 계보가 정리되어 있다
- [Wald — On fast Construction of SAH-based Bounding Volume Hierarchies (2007)](https://www.sci.utah.edu/~wald/Publications/2007/ParallelBVHBuild/fastbuild.pdf): binned SAH, 16칸, 퀵소트식 분할, SAH 비용 식
- [Jacco Bikker — How to build a BVH, part 1: basics](https://jacco.ompf2.com/2022/04/13/how-to-build-a-bvh-part-1-basics/), [part 2 (SAH)](https://jacco.ompf2.com/2022/04/18/how-to-build-a-bvh-part-2-faster-rays/), [part 3 (binned SAH)](https://jacco.ompf2.com/2022/04/21/how-to-build-a-bvh-part-3-quick-builds/), [코드](https://github.com/jbikker/bvh_article): 처음 읽기에 가장 좋은 연재. 이 예제의 32바이트 노드 배치와 빌드 순서가 여기서 왔다
- [Majercik 외 — A Ray-Box Intersection Algorithm and Efficient Dynamic Voxel Rendering (JCGT 2018)](https://jcgt.org/published/0007/03/04/): 새 광선-상자 교차 알고리즘 논문. 앞부분에 slab 방법과 변형들의 비교가 있고, Kay & Kajiya(1986)의 slab 방법이 주류였다고 정리한다
- [Tavian Barnes — Fast, Branchless Ray/Bounding Box Intersections, Part 2: NaNs](https://tavianator.com/2015/ray_box_nan.html): 분기 없는 slab 검사와 NaN이 생기는 조건
- [Arsène Pérard-Gayot — An introduction to BVHs (2021)](https://madmann91.github.io/2021/04/29/an-introduction-to-bvhs.html): binned SAH 빌더, 노드 배치, 견고한 slab 검사, 리프 크기 등 구현 세부
- [Karras (2012)](https://research.nvidia.com/publication/2012-06_maximizing-parallelism-construction-bvhs-octrees-and-k-d-trees), [Lauterbach 외 (2009)](https://research.nvidia.com/publication/2009-03_fast-bvh-construction-gpus): LBVH
- [Stich 외 — Spatial Splits in Bounding Volume Hierarchies (2009)](https://nvidia.com/docs/io/77714/sbvh.pdf): SBVH
- [Erin Catto — Dynamic Bounding Volume Hierarchies (GDC 2019)](https://box2d.org/files/ErinCatto_DynamicBVH_Full.pdf): Box2D의 동적 트리, 삽입, 부풀린 AABB
- [DirectX Raytracing 기능 명세](https://microsoft.github.io/DirectX-Specs/d3d/Raytracing.html), [Khronos — Ray Tracing in Vulkan](https://www.khronos.org/blog/ray-tracing-in-vulkan): 2단계 가속 구조, 내부 형식은 구현에 맡긴다는 것
- [WGSL 명세](https://www.w3.org/TR/WGSL/), [WebGPU 명세](https://www.w3.org/TR/webgpu/): 재귀 금지, 레이 트레이싱 기능이 아직 없다는 것
- 이름만: Kay & Kajiya (1986) slab 방법, Goldsmith & Salmon (1987) 및 MacDonald & Booth (1990) SAH, Möller & Trumbore (1997) 광선-삼각형 교차, Ericson *Real-Time Collision Detection* 6장
:::
