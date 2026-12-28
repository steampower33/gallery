// 컴퓨트 셰이더로 하는 컬링. 물체 하나에 스레드 하나가 붙어서, 그 물체를 그릴지 말지와 어느 LOD 로 그릴지를 정한다.
// 그리기로 한 물체는 번호를 "보이는 물체 목록" 에 적고, 간접 그리기 인자의 인스턴스 수를 하나 올린다.
// CPU 는 이 결과를 보지 않는다. 그리기 명령은 그 버퍼를 그대로 읽어서 실행된다.

struct Thing {
  place: vec4f,  // 자리 xyz, 크기 w
  paint: vec4f,  // 색 rgb
}
struct Params {
  planes: array<vec4f, 6>, // 시야를 둘러싼 평면 여섯 (법선은 안쪽, 정규화됨)
  eye: vec3f,
  count: f32,              // 물체의 수
  cull: f32,               // 1 이면 시야 밖을 버린다
  lod: f32,                // 1 이면 화면에서의 크기로 단계를 고른다
  bias: f32,
  pixels: f32,             // 거리 1 에서 크기 1 인 것이 화면에서 차지하는 픽셀 수의 절반
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> things: array<Thing>;
// 단계마다 칸 MAX 개씩: visible[단계 * MAX + n] 이 그 단계로 그릴 n 번째 물체의 번호다.
@group(0) @binding(2) var<storage, read_write> visible: array<u32>;
// 간접 그리기 인자. 그리기 하나에 숫자 다섯: 인덱스 수, 인스턴스 수, 첫 인덱스, 기준 정점, 첫 인스턴스.
@group(0) @binding(3) var<storage, read_write> draws: array<atomic<u32>, 20>;

const MAX = 100000u;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (f32(i) >= p.count) { return; }
  let thing = things[i];
  let radius = thing.place.w * 1.2;

  // 프러스텀 컬링: 감싸는 공이 어느 한 평면의 완전히 바깥이면 그리지 않는다.
  if (p.cull > 0.5) {
    for (var k = 0; k < 6; k++) {
      if (dot(p.planes[k].xyz, thing.place.xyz) + p.planes[k].w < -radius) { return; }
    }
  }

  // LOD: 화면에서의 지름 (픽셀) 으로 단계를 고른다.
  var level = 0u;
  if (p.lod > 0.5) {
    let size = 2.0 * radius / max(distance(thing.place.xyz, p.eye), 0.01) * p.pixels;
    level = select(select(select(3u, 2u, size > 18.0 * p.bias), 1u, size > 45.0 * p.bias), 0u, size > 110.0 * p.bias);
  }

  // 그 단계의 인스턴스 수를 하나 올리고, 올리기 전의 값을 내 자리로 삼는다.
  // 여러 스레드가 동시에 해도 자리가 겹치지 않는다. 순서는 프레임마다 다를 수 있다.
  let slot = atomicAdd(&draws[level * 5u + 1u], 1u);
  visible[level * MAX + slot] = i;
}
