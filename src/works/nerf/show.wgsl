// 배운 것을 보여 주는 셈. field.wgsl 뒤에 이어 붙인다.
@compute @workgroup_size(8, 8) fn snap(@builtin(global_invocation_id) id: vec3u) { // 사진을 찍는다. z 가 사진 번호
  let c = truth(shoot(station(id.z), (vec2f(id.xy) + 0.5) / f32(SIDE)));
  photos[(id.z * SIDE + id.y) * SIDE + id.x] = pack4x8unorm(vec4f(c.rgb, 1));
}
fn lens(uv: vec2f) -> Ray {
  return clip(ask.eye.xyz, normalize(ask.f.xyz + ((uv.x * 2 - 1) * ask.r.xyz + (1 - uv.y * 2) * ask.up.xyz) * ask.eye.w));
}
/// 배운 공간을 그린다. 네 프레임에 나누어 한 줄씩 건너 그린다
@compute @workgroup_size(8, 8) fn render(@builtin(global_invocation_id) id: vec3u) {
  let px = vec2u(id.x, id.y * 4 + ask.seed % 4);
  if (px.x >= VIEW || px.y >= VIEW) { return; }
  let uv = (vec2f(px) + 0.5) / f32(VIEW);
  let at = px.y * VIEW + px.x;
  if (ask.f.w == 1) { // 가로로 자른 단면
    let p = vec3f(uv.x * 2 - 1, ask.rate.w, uv.y * 2 - 1);
    let shut = 1 - exp(-FOG * softplus(thickness(p) - 3) * 0.06);
    image[at] = vec4f(mix(GROUND * 0.6, sigmoid(tint(vec3f(0, -1, 0))), shut), shut);
    return;
  }
  let ray = lens(uv);
  let n = 64u;
  let gap = (ray.far - ray.near) / f32(n);
  var left = 1.0;
  var color = vec3f(0);
  var deep = 0.0;
  if (gap > 0) {
    for (var s = 0u; s < n; s++) {
      let t = ray.near + (f32(s) + unit(at + 77)) * gap;
      let shut = 1 - exp(-FOG * softplus(thickness(ray.o + ray.d * t) - 3) * gap);
      if (shut < 0.004) { continue; }
      color += left * shut * sigmoid(tint(ray.d));
      deep += left * shut * t;
      left *= 1 - shut;
      if (left < 0.01) { break; }
    }
  }
  color += left * GROUND;
  image[at] = vec4f(color, deep + left * 6);
  let off = color - truth(ray).rgb;
  atomicAdd(&score[1], u32(dot(off, off) / 3 * 65536));
}
/// 광선 하나를 자세히
@compute @workgroup_size(1) fn probe() {
  let ray = lens(ask.mark.xy);
  let n = 128u;
  let gap = (ray.far - ray.near) / f32(n);
  var left = 1.0;
  for (var s = 0u; s < n; s++) {
    let sigma = FOG * softplus(thickness(ray.o + ray.d * (ray.near + (f32(s) + 0.5) * gap)) - 3);
    let shut = 1 - exp(-sigma * gap);
    image[VIEW * VIEW + s] = vec4f(sigma, left, left * shut, 0);
    image[VIEW * VIEW + n + s] = vec4f(sigmoid(tint(ray.d)), 0);
    left *= 1 - shut;
  }
}
