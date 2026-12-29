// 조각 나무를 뒤에서 만든다. 화면이 멈추지 않게.
import { moai } from './moai'
import { buildLod } from './lod'

self.onmessage = () => {
  const { points, normals, clusters } = moai()
  const all = buildLod(points, clusters)
  const n = points.length / 3
  const vertices = new Float32Array(n * 4)
  const words = new Int16Array(vertices.buffer)
  for (let i = 0; i < n; i++) {
    vertices.set(points.subarray(i * 3, i * 3 + 3), i * 4)
    // 법선은 팔면체로 펴서 16비트 두 개로
    let [x, y, z] = [normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!]
    const l = Math.abs(x) + Math.abs(y) + Math.abs(z)
    x /= l; y /= l; z /= l
    const [u, v] = z >= 0 ? [x, y] : [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
    words[i * 8 + 6] = Math.round(u * 32767)
    words[i * 8 + 7] = Math.round(v * 32767)
  }
  const index = new Uint32Array(all.reduce((s, c) => s + c.index.length, 0))
  const table = new ArrayBuffer(all.length * 64)
  const f = new Float32Array(table)
  const u = new Uint32Array(table)
  let o = 0
  all.forEach((c, i) => {
    index.set(c.index, o)
    u.set([o, c.index.length / 3, c.level], i * 16)
    f.set([c.error, c.sphere.x, c.sphere.y, c.sphere.z, c.sphere.r, c.parentSphere.x, c.parentSphere.y, c.parentSphere.z, c.parentSphere.r, c.parentError], i * 16 + 3)
    o += c.index.length
  })
  self.postMessage({ vertices, index, table, clusters: all.length, triangles: clusters.reduce((s, c) => s + c.length / 3, 0) })
}
