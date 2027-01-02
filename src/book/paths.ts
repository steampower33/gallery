// 읽는 길: 한 주제를 따라 고른 장들의 순서. 목차와 따로, 목적이 있을 때 고른다.

export interface ReadingPath {
  /** 주소의 ?path= 값. 한번 정하면 바꾸지 않는다. */
  id: string
  title: string
  /** 다 읽으면 무엇을 알게 되나. */
  goal: string
  chapters: readonly string[]
}

export const paths: readonly ReadingPath[] = [
  {
    id: 'first',
    title: '처음이라면',
    goal: '꼭짓점 하나가 화면의 색이 되기까지. 나머지 모든 장의 바탕이다',
    chapters: ['vectors', 'transforms', 'coordinate-spaces', 'projection', 'rasterization', 'barycentric', 'depth-buffer', 'texture-filtering', 'mipmaps', 'blinn-phong'],
  },
  {
    id: 'game',
    title: '요즘 게임 화면 한 장',
    goal: '게임 한 프레임에 들어가는 것들을 그리는 순서대로',
    chapters: ['culling', 'instancing-lod', 'deferred', 'render-graph', 'normal-mapping', 'decals', 'texture-compression', 'pbr', 'ibl', 'cascaded-shadows', 'ambient-occlusion', 'clustered-lighting', 'color-hdr', 'bloom', 'motion-blur', 'antialiasing', 'upscaling'],
  },
  {
    id: 'shadow',
    title: '그림자만',
    goal: '빛이 가려지는 일을 그리는 여러 방법과 저마다의 약점',
    chapters: ['depth-buffer', 'stencil', 'shadow-mapping', 'cascaded-shadows', 'virtual-shadow-maps', 'ambient-occlusion', 'area-lights', 'ray-intersection', 'restir'],
  },
  {
    id: 'light',
    title: '빛을 제대로',
    goal: '빛의 식 하나를 세우고, 그것을 점점 정확하게 푼다',
    chapters: ['blinn-phong', 'rendering-equation', 'pbr', 'environment-mapping', 'ibl', 'light-probes', 'area-lights', 'subsurface', 'anisotropy'],
  },
  {
    id: 'ray',
    title: '레이 트레이싱',
    goal: '광선 하나에서 출발해 잡음 없는 그림까지',
    chapters: ['vectors', 'ray-intersection', 'bvh', 'rendering-equation', 'path-tracing', 'importance-sampling', 'low-discrepancy', 'denoising', 'restir'],
  },
  {
    id: 'gpu',
    title: 'GPU 에게 맡기기',
    goal: '계산 셰이더의 첫걸음에서 시작해 수백만 개를 다루기까지',
    chapters: ['compute-shaders', 'gpu-performance', 'spatial-hash', 'instancing-lod', 'culling', 'gpu-sort', 'gpu-driven', 'clustered-lighting', 'particles', 'gaussian-splatting', 'virtual-geometry'],
  },
  {
    id: 'nature',
    title: '자연을 만들기',
    goal: '사진 한 장 없이 산과 바다와 하늘을 셈으로 만든다',
    chapters: ['noise', 'sdf-raymarching', 'volume-rendering', 'atmosphere', 'tessellation', 'terrain', 'ocean', 'fluids'],
  },
  {
    id: 'motion',
    title: '움직이는 것들',
    goal: '뼈대, 걸음, 옷감, 물, 나무토막이 움직이는 방법',
    chapters: ['transforms', 'quaternions', 'curves', 'skinning', 'inverse-kinematics', 'motion-blending', 'particles', 'cloth', 'rigid-body', 'rigid-body-3d', 'fluids', 'particle-water', 'material-point'],
  },
  {
    id: 'sampling',
    title: '계단과 잡음 없애기',
    goal: '화면이 자글거리는 까닭은 하나다. 표본이 모자라서',
    chapters: ['sampling-theory', 'texture-filtering', 'mipmaps', 'blur', 'antialiasing', 'low-discrepancy', 'denoising', 'upscaling'],
  },
  {
    id: 'neural',
    title: '신경망과 그래픽',
    goal: '사진에서 공간을 배우고, 셰이더 안에서 신경망을 돌리기까지',
    chapters: ['rasterization', 'volume-rendering', 'nerf', 'gaussian-splatting', 'texture-compression', 'neural-shader', 'denoising', 'upscaling'],
  },
  {
    id: 'shape',
    title: '모양이 변하는 시뮬레이션',
    goal: '모양이 바뀌는 표면을 들고 있는 법부터 휘고 부서지는 물체를 푸는 법까지',
    chapters: ['floating-point', 'sdf-raymarching', 'level-set', 'fast-marching', 'csg', 'mesh-simplification', 'sparse-voxels', 'ode-integrators', 'finite-differences', 'linear-solvers', 'multigrid', 'finite-elements', 'fluids', 'material-point'],
  },
  {
    id: 'sciviz',
    title: '값을 그림으로: 과학 시각화',
    goal: '셈해서 나온 숫자 더미를 사람이 읽는 그림으로 바꾼다. 값에 색을 입히고, 흐름을 줄로 긋고, 눌러 고르고 돌려 본다.',
    chapters: ['color-hdr', 'colormaps', 'marching-cubes', 'volume-rendering', 'ode-integrators', 'vector-fields', 'ray-intersection', 'quaternions', 'picking-camera'],
  },
  {
    id: 'fast',
    title: '큰 셈을 빠르게',
    goal: '미지수가 백만 개여도 기다리지 않는다. 덜 셈하고, 한꺼번에 셈하고, 나눠서 셈한다.',
    chapters: ['floating-point', 'linear-solvers', 'multigrid', 'spatial-hash', 'cpu-parallel', 'compute-shaders', 'gpu-performance', 'gpu-sort', 'autodiff'],
  },
  {
    id: 'vision',
    title: '사진에서 공간으로',
    goal: '사진 몇 장에서 카메라의 자리와 물체의 모양을 되찾는다',
    chapters: ['edge-detection', 'camera-model', 'feature-matching', 'stereo-depth', 'least-squares', 'bundle-adjustment', 'nerf', 'gaussian-splatting'],
  },
  {
    id: 'ai',
    title: 'AI 가 배우고 쓰고 그리기까지',
    goal: '숫자를 조금씩 고치는 일 하나로 글을 쓰고 그림을 그린다',
    chapters: ['gradient-descent', 'autodiff', 'cnn', 'attention', 'next-token', 'fine-tuning', 'diffusion', 'neural-shader', 'denoising'],
  },
]
