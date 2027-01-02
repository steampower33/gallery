// 책의 목차. 부(part) 아래에 장(chapter)이 있고, 장 하나가 예제 폴더 하나(src/works/<id>/)다.
// 여기에는 목차에 필요한 정보만 두고, 장의 코드와 글은 load() 로 열 때 불러온다 (장이 늘어도 첫 로딩이 그대로).
// load 가 없는 장은 아직 쓰지 않은 "예정" 장이다. 목차에 자리만 잡아 둔다.

import ambientOcclusionThumbnail from './ambient-occlusion/thumbnail.svg'
import blinnPhongThumbnail from './blinn-phong/thumbnail.svg'
import type { WorkModule } from './types'
import barycentricThumbnail from './barycentric/thumbnail.svg'
import blendingThumbnail from './blending/thumbnail.svg'
import bvhThumbnail from './bvh/thumbnail.svg'
import environmentMappingThumbnail from './environment-mapping/thumbnail.svg'
import gpuDrivenThumbnail from './gpu-driven/thumbnail.svg'
import samplingTheoryThumbnail from './sampling-theory/thumbnail.svg'
import antialiasingThumbnail from './antialiasing/thumbnail.svg'
import bloomThumbnail from './bloom/thumbnail.svg'
import depthOfFieldThumbnail from './depth-of-field/thumbnail.svg'
import blurThumbnail from './blur/thumbnail.svg'
import noiseThumbnail from './noise/thumbnail.svg'
import sdfRaymarchingThumbnail from './sdf-raymarching/thumbnail.svg'
import curvesThumbnail from './curves/thumbnail.svg'
import marchingCubesThumbnail from './marching-cubes/thumbnail.svg'
import tessellationThumbnail from './tessellation/thumbnail.svg'
import volumeRenderingThumbnail from './volume-rendering/thumbnail.svg'
import atmosphereThumbnail from './atmosphere/thumbnail.svg'
import particlesThumbnail from './particles/thumbnail.svg'
import fluidsThumbnail from './fluids/thumbnail.svg'
import clothThumbnail from './cloth/thumbnail.svg'
import skinningThumbnail from './skinning/thumbnail.svg'
import gpuSortThumbnail from './gpu-sort/thumbnail.svg'
import gaussianSplattingThumbnail from './gaussian-splatting/thumbnail.svg'
import virtualGeometryThumbnail from './virtual-geometry/thumbnail.svg'
import restirThumbnail from './restir/thumbnail.svg'
import upscalingThumbnail from './upscaling/thumbnail.svg'
import subsurfaceThumbnail from './subsurface/thumbnail.svg'
import anisotropyThumbnail from './anisotropy/thumbnail.svg'
import areaLightsThumbnail from './area-lights/thumbnail.svg'
import toonThumbnail from './toon/thumbnail.svg'
import oitThumbnail from './oit/thumbnail.svg'
import oceanThumbnail from './ocean/thumbnail.svg'
import terrainThumbnail from './terrain/thumbnail.svg'
import rigidBodyThumbnail from './rigid-body/thumbnail.svg'
import inverseKinematicsThumbnail from './inverse-kinematics/thumbnail.svg'
import motionBlendingThumbnail from './motion-blending/thumbnail.svg'
import textRenderingThumbnail from './text-rendering/thumbnail.svg'
import virtualShadowMapsThumbnail from './virtual-shadow-maps/thumbnail.svg'
import decalsThumbnail from './decals/thumbnail.svg'
import textureCompressionThumbnail from './texture-compression/thumbnail.svg'
import motionBlurThumbnail from './motion-blur/thumbnail.svg'
import renderGraphThumbnail from './render-graph/thumbnail.svg'
import rigidBody3dThumbnail from './rigid-body-3d/thumbnail.svg'
import particleWaterThumbnail from './particle-water/thumbnail.svg'
import nerfThumbnail from './nerf/thumbnail.svg'
import neuralShaderThumbnail from './neural-shader/thumbnail.svg'
import levelSetThumbnail from './level-set/thumbnail.svg'
import iblThumbnail from './ibl/thumbnail.svg'
import importanceSamplingThumbnail from './importance-sampling/thumbnail.svg'
import cascadedShadowsThumbnail from './cascaded-shadows/thumbnail.svg'
import clippingCullingThumbnail from './clipping-culling/thumbnail.svg'
import clusteredLightingThumbnail from './clustered-lighting/thumbnail.svg'
import colorHdrThumbnail from './color-hdr/thumbnail.svg'
import coordinateSpacesThumbnail from './coordinate-spaces/thumbnail.svg'
import cullingThumbnail from './culling/thumbnail.svg'
import deferredThumbnail from './deferred/thumbnail.svg'
import depthBufferThumbnail from './depth-buffer/thumbnail.svg'
import denoisingThumbnail from './denoising/thumbnail.svg'
import lowDiscrepancyThumbnail from './low-discrepancy/thumbnail.svg'
import mipmapsThumbnail from './mipmaps/thumbnail.svg'
import normalMappingThumbnail from './normal-mapping/thumbnail.svg'
import parallaxMappingThumbnail from './parallax-mapping/thumbnail.svg'
import pathTracingThumbnail from './path-tracing/thumbnail.svg'
import pbrThumbnail from './pbr/thumbnail.svg'
import perspectiveCorrectThumbnail from './perspective-correct/thumbnail.svg'
import projectionThumbnail from './projection/thumbnail.svg'
import quaternionsThumbnail from './quaternions/thumbnail.svg'
import rasterizationThumbnail from './rasterization/thumbnail.svg'
import rayIntersectionThumbnail from './ray-intersection/thumbnail.svg'
import renderingEquationThumbnail from './rendering-equation/thumbnail.svg'
import shadowMappingThumbnail from './shadow-mapping/thumbnail.svg'
import stencilThumbnail from './stencil/thumbnail.svg'
import instancingLodThumbnail from './instancing-lod/thumbnail.svg'
import lightProbesThumbnail from './light-probes/thumbnail.svg'
import ssrThumbnail from './ssr/thumbnail.svg'
import textureFilteringThumbnail from './texture-filtering/thumbnail.svg'
import transformsThumbnail from './transforms/thumbnail.svg'
import tvStaticThumbnail from './tv-static/thumbnail.svg'
import vectorsThumbnail from './vectors/thumbnail.svg'
import csgThumbnail from './csg/thumbnail.svg'
import meshSimplificationThumbnail from './mesh-simplification/thumbnail.svg'
import sparseVoxelsThumbnail from './sparse-voxels/thumbnail.svg'
import floatingPointThumbnail from './floating-point/thumbnail.svg'
import odeIntegratorsThumbnail from './ode-integrators/thumbnail.svg'
import finiteDifferencesThumbnail from './finite-differences/thumbnail.svg'
import linearSolversThumbnail from './linear-solvers/thumbnail.svg'
import leastSquaresThumbnail from './least-squares/thumbnail.svg'
import edgeDetectionThumbnail from './edge-detection/thumbnail.svg'
import cameraModelThumbnail from './camera-model/thumbnail.svg'
import featureMatchingThumbnail from './feature-matching/thumbnail.svg'
import stereoDepthThumbnail from './stereo-depth/thumbnail.svg'
import bundleAdjustmentThumbnail from './bundle-adjustment/thumbnail.svg'
import gradientDescentThumbnail from './gradient-descent/thumbnail.svg'
import cnnThumbnail from './cnn/thumbnail.svg'
import attentionThumbnail from './attention/thumbnail.svg'
import nextTokenThumbnail from './next-token/thumbnail.svg'
import fineTuningThumbnail from './fine-tuning/thumbnail.svg'
import diffusionThumbnail from './diffusion/thumbnail.svg'
import computeShadersThumbnail from './compute-shaders/thumbnail.svg'
import gpuPerformanceThumbnail from './gpu-performance/thumbnail.svg'
import spatialHashThumbnail from './spatial-hash/thumbnail.svg'
import cpuParallelThumbnail from './cpu-parallel/thumbnail.svg'
import fastMarchingThumbnail from './fast-marching/thumbnail.svg'
import finiteElementsThumbnail from './finite-elements/thumbnail.svg'
import autodiffThumbnail from './autodiff/thumbnail.svg'
import multigridThumbnail from './multigrid/thumbnail.svg'
import materialPointThumbnail from './material-point/thumbnail.svg'
import colormapsThumbnail from './colormaps/thumbnail.svg'
import vectorFieldsThumbnail from './vector-fields/thumbnail.svg'
import pickingCameraThumbnail from './picking-camera/thumbnail.svg'

export interface Chapter {
  /** URL(#/works/<id>)과 폴더 이름. 영문 소문자와 - 로 짓고, 한번 정하면 바꾸지 않는다 (링크가 깨진다). */
  id: string
  title: string
  /** 목차에서 제목 아래에 보이는 한 줄. */
  description?: string
  /** 목차에 올렸을 때 뜨는 미리보기 이미지. */
  thumbnail?: string
  /** 장을 불러온다. 없으면 예정 장. */
  load?: () => Promise<WorkModule>
  /** 쓰는 중인 장. 열 수는 있고 목차에 "작성 중"으로 표시된다. */
  draft?: boolean
}
export type WrittenChapter = Chapter & { load: () => Promise<WorkModule> }

export interface Part {
  title: string
  chapters: readonly Chapter[]
}

export const parts: readonly Part[] = [
  {
    title: '수학 기초',
    chapters: [
      {
        id: 'vectors',
        title: '벡터, 내적, 외적',
        description: '화살표 두 개로 길이, 각도, 넓이, 수직 방향을 구한다',
        thumbnail: vectorsThumbnail,
        load: () => import('./vectors'),
      },
      {
        id: 'transforms',
        title: '행렬 변환과 동차 좌표',
        description: '행렬의 열은 축이 가는 곳이다. 크기, 회전, 기울이기, 이동과 순서',
        thumbnail: transformsThumbnail,
        load: () => import('./transforms'),
      },
      {
        id: 'coordinate-spaces',
        title: '좌표계 변환: Model에서 Screen까지',
        description: '꼭짓점 하나가 모델, 세계, 뷰, 클립, NDC를 거쳐 픽셀이 되는 길',
        thumbnail: coordinateSpacesThumbnail,
        load: () => import('./coordinate-spaces'),
      },
      {
        id: 'projection',
        title: '원근 투영과 직교 투영, 깊이 정밀도',
        description: '멀수록 작아지는 것은 나눗셈 하나다. 깊이값이 가까운 쪽에 몰리는 이유',
        thumbnail: projectionThumbnail,
        load: () => import('./projection'),
      },
      {
        id: 'quaternions',
        title: '쿼터니언과 회전 보간',
        description: '축과 각, 짐벌 락, 그리고 두 회전 사이를 매끄럽게 잇는 법',
        thumbnail: quaternionsThumbnail,
        load: () => import('./quaternions'),
      },
      {
        id: 'barycentric',
        title: '무게중심 좌표',
        description: '삼각형 안의 점을 세 꼭짓점의 섞는 비율로 적는다',
        thumbnail: barycentricThumbnail,
        load: () => import('./barycentric'),
      },
    ],
  },
  {
    title: '래스터화 파이프라인',
    chapters: [
      {
        id: 'rasterization',
        title: '삼각형 래스터화',
        description: '삼각형이 어느 픽셀을 덮는지 가리는 법: 변 함수, 채우기 규칙, 계단과 MSAA',
        thumbnail: rasterizationThumbnail,
        load: () => import('./rasterization'),
      },
      {
        id: 'depth-buffer',
        title: '깊이 버퍼와 깊이 테스트',
        description: '겹친 삼각형 가운데 가까운 것을 픽셀마다 가린다: 깊이 테스트, 그리는 순서, Z-파이팅',
        thumbnail: depthBufferThumbnail,
        load: () => import('./depth-buffer'),
      },
      {
        id: 'perspective-correct',
        title: '원근 보정 보간',
        description: '화면에서 그대로 섞으면 무늬가 휘는 까닭과, 거리로 나눠서 바로잡는 법',
        thumbnail: perspectiveCorrectThumbnail,
        load: () => import('./perspective-correct'),
      },
      {
        id: 'clipping-culling',
        title: '클리핑과 백페이스 컬링',
        description: '보이는 영역 밖을 잘라 내는 법과, 등을 돌린 삼각형을 통째로 버리는 법',
        thumbnail: clippingCullingThumbnail,
        load: () => import('./clipping-culling'),
      },
      {
        id: 'blending',
        title: '블렌딩과 투명도 정렬',
        description: '반투명한 것을 섞는 식과, 그리는 순서가 다시 중요해지는 까닭',
        thumbnail: blendingThumbnail,
        load: () => import('./blending'),
      },
      {
        id: 'stencil',
        title: '스텐실 버퍼',
        description: '픽셀마다 적어 둔 정수로 그릴 곳을 가린다: 가리개, 테두리, 겹친 횟수 세기',
        thumbnail: stencilThumbnail,
        load: () => import('./stencil'),
      },
    ],
  },
  {
    title: '텍스처링',
    chapters: [
      {
        id: 'texture-filtering',
        title: 'UV 매핑과 텍스처 필터링',
        description: '텍스처 좌표가 텍셀로 바뀌는 과정, 가장 가까운 텍셀과 이중 선형 보간, 텍스처 밖의 좌표',
        thumbnail: textureFilteringThumbnail,
        load: () => import('./texture-filtering'),
      },
      {
        id: 'mipmaps',
        title: '밉맵과 비등방성 필터링',
        description: '멀리서 무늬가 깨지는 까닭, 미리 줄여 둔 텍스처, 단계 고르기와 비스듬한 면',
        thumbnail: mipmapsThumbnail,
        load: () => import('./mipmaps'),
      },
      {
        id: 'normal-mapping',
        title: '노멀 매핑과 탄젠트 공간',
        description: '법선만 바꿔서 평평한 면을 울퉁불퉁해 보이게 하는 법, 그리고 접선 공간이 필요한 까닭',
        thumbnail: normalMappingThumbnail,
        load: () => import('./normal-mapping'),
      },
      {
        id: 'parallax-mapping',
        title: '시차 매핑',
        description: '높이 맵을 따라 텍스처 좌표를 밀어서, 평평한 면에 깊이와 가림을 만든다',
        thumbnail: parallaxMappingThumbnail,
        load: () => import('./parallax-mapping'),
      },
      {
        id: 'environment-mapping',
        title: '큐브맵과 환경 매핑',
        description: '방향으로 읽는 여섯 장짜리 텍스처로 하늘, 반사, 굴절을 그린다',
        thumbnail: environmentMappingThumbnail,
        load: () => import('./environment-mapping'),
      },
      {
        id: 'text-rendering',
        title: '글자 그리기',
        description: '윤곽선에서 거리장까지. 작은 텍스처로 큰 글자를 또렷하게, 세 채널로 모서리를, 곡선을 바로 풀어 끝없이 확대',
        thumbnail: textRenderingThumbnail,
        load: () => import('./text-rendering'),
      },
      {
        id: 'decals',
        title: '데칼',
        description: '이미 그려 둔 면 위에 그림을 붙인다. 상자로 투영하기, 늘어짐, 울퉁불퉁함 얹기, 가장자리의 줄',
        thumbnail: decalsThumbnail,
        load: () => import('./decals'),
      },
      {
        id: 'texture-compression',
        title: '텍스처 압축',
        description: '네 텍셀씩 묶어 두 색과 그 사이로. BC1부터 BC7까지 직접 만들고, GPU가 푼 것과 견준다',
        thumbnail: textureCompressionThumbnail,
        load: () => import('./texture-compression'),
      },
    ],
  },
  {
    title: '셰이딩과 조명',
    chapters: [
      {
        id: 'blinn-phong',
        title: 'Lambert, Phong, Blinn-Phong',
        description: '주변광, 확산, 반사광 세 항으로 표면의 밝기를 계산하는 고전 조명 모델',
        thumbnail: blinnPhongThumbnail,
        load: () => import('./blinn-phong'),
      },
      {
        id: 'rendering-equation',
        title: '렌더링 방정식과 BRDF',
        description: '한 점에서 나가는 빛은 반구에서 들어온 빛을 모두 더한 것이다. 그 식과 BRDF, 표본으로 어림하는 법',
        thumbnail: renderingEquationThumbnail,
        load: () => import('./rendering-equation'),
      },
      {
        id: 'pbr',
        title: 'PBR: 미세면 모델',
        description: '표면을 작은 거울들의 모임으로 보고, 거칠기와 금속성 두 숫자로 재질을 정하는 물리 기반 조명',
        thumbnail: pbrThumbnail,
        load: () => import('./pbr'),
      },
      {
        id: 'ibl',
        title: '이미지 기반 조명과 구면 조화',
        description: '주변 풍경 전체를 광원으로 쓴다. 숫자 아홉 개로 줄인 확산, 미리 흐려 둔 풍경과 표로 구하는 반사광',
        thumbnail: iblThumbnail,
        load: () => import('./ibl'),
      },
      {
        id: 'color-hdr',
        title: '선형 색 공간, HDR, 톤 매핑',
        description: '계산은 빛의 양으로, 화면에는 sRGB로. 그 사이에서 1을 넘는 밝기를 눌러 담는 톤 매핑',
        thumbnail: colorHdrThumbnail,
        load: () => import('./color-hdr'),
      },
    ],
  },
  {
    title: '그림자와 전역 조명',
    chapters: [
      {
        id: 'shadow-mapping',
        title: '섀도 매핑과 PCF',
        description: '빛에서 본 깊이를 적어 두고 견줘서 그늘을 정한다. 얼룩, 편향, 계단, 그리고 부드럽게 거르는 법',
        thumbnail: shadowMappingThumbnail,
        load: () => import('./shadow-mapping'),
      },
      {
        id: 'cascaded-shadows',
        title: 'CSM과 VSM',
        description: '넓은 장면의 그림자를 거리마다 다른 섀도 맵으로 나누는 법, 섀도 맵을 흐리게 걸러 쓰는 법',
        thumbnail: cascadedShadowsThumbnail,
        load: () => import('./cascaded-shadows'),
      },
      {
        id: 'ambient-occlusion',
        title: '앰비언트 오클루전',
        description: '구석과 틈은 하늘이 가려져서 어둡다. 그것을 화면에 보이는 깊이만으로 어림하는 법',
        thumbnail: ambientOcclusionThumbnail,
        load: () => import('./ambient-occlusion'),
      },
      {
        id: 'ssr',
        title: '스크린 공간 반사',
        description: '화면에 이미 그려진 깊이와 색만으로 반사를 찾는 법, 그리고 화면에 없는 것은 비치지 않는다는 한계',
        thumbnail: ssrThumbnail,
        load: () => import('./ssr'),
      },
      {
        id: 'light-probes',
        title: '라이트 프로브와 라이트맵',
        description: '벽에 튕겨 온 빛을 미리 계산해서 표면에 담는 라이트맵, 공간에 담아 움직이는 물체에 쓰는 라이트 프로브',
        thumbnail: lightProbesThumbnail,
        load: () => import('./light-probes'),
      },
      {
        id: 'virtual-shadow-maps',
        title: '가상 그림자 맵',
        description: '화면에 필요한 조각만 그려 두고 다시 쓴다. 단계, 페이지 표, 저장소, 그리고 다시 그리기',
        thumbnail: virtualShadowMapsThumbnail,
        load: () => import('./virtual-shadow-maps'),
      },
    ],
  },
  {
    title: '레이 트레이싱',
    chapters: [
      {
        id: 'ray-intersection',
        title: '광선과 도형의 교차',
        description: '구, 평면, 삼각형, 상자에 광선이 맞는 자리 구하기',
        thumbnail: rayIntersectionThumbnail,
        load: () => import('./ray-intersection'),
      },
      {
        id: 'bvh',
        title: 'BVH',
        description: '경계 상자 트리로 광선-삼각형 교차를 빠르게 찾기',
        thumbnail: bvhThumbnail,
        load: () => import('./bvh'),
      },
      {
        id: 'path-tracing',
        title: '패스 트레이싱과 몬테카를로 적분',
        description: '무작위 경로를 평균 내어 튕겨 다니는 빛까지 계산하기',
        thumbnail: pathTracingThumbnail,
        load: () => import('./path-tracing'),
      },
      {
        id: 'importance-sampling',
        title: '중요도 샘플링과 MIS',
        description: '조명을 직접 겨냥하고, 두 가지 뽑는 방법을 섞어 노이즈 줄이기',
        thumbnail: importanceSamplingThumbnail,
        load: () => import('./importance-sampling'),
      },
      {
        id: 'low-discrepancy',
        title: '저불일치 수열과 블루 노이즈',
        description: '뭉치지 않게 뽑은 표본과, 눈에 덜 거슬리게 흩은 노이즈',
        thumbnail: lowDiscrepancyThumbnail,
        load: () => import('./low-discrepancy'),
      },
      {
        id: 'denoising',
        title: '디노이징과 시간적 누적',
        description: '픽셀당 경로 하나짜리 그림을 시간과 공간에서 평균 내기',
        thumbnail: denoisingThumbnail,
        load: () => import('./denoising'),
      },
    ],
  },
  {
    title: '렌더링 구조',
    chapters: [
      {
        id: 'deferred',
        title: '포워드와 디퍼드 렌더링',
        description: '표면의 정보를 먼저 G-버퍼에 적고 조명은 나중에 계산해서, 광원이 많아도 보이는 픽셀만 계산하는 법',
        thumbnail: deferredThumbnail,
        load: () => import('./deferred'),
      },
      {
        id: 'clustered-lighting',
        title: 'Forward+와 클러스터드 라이팅',
        description: '화면을 칸으로, 다시 깊이로 나눠 칸마다 닿는 광원의 목록을 만들어서 광원 수백 개를 다루는 법',
        thumbnail: clusteredLightingThumbnail,
        load: () => import('./clustered-lighting'),
      },
      {
        id: 'culling',
        title: '프러스텀 컬링과 오클루전 컬링',
        description: '시야 밖에 있거나 다른 것에 가려져서 그릴 필요가 없는 물체를, 그리기 전에 걸러 내는 법',
        thumbnail: cullingThumbnail,
        load: () => import('./culling'),
      },
      {
        id: 'instancing-lod',
        title: '인스턴싱과 LOD',
        description: '같은 메시 수천 개를 그리기 명령 하나로 그리는 법, 멀리 있는 것은 성긴 메시로 바꿔 그리는 법',
        thumbnail: instancingLodThumbnail,
        load: () => import('./instancing-lod'),
      },
      {
        id: 'gpu-driven',
        title: '컴퓨트 셰이더와 GPU 드리븐 렌더링',
        description: '무엇을 그릴지를 컴퓨트 셰이더가 정하고, 그 결과를 CPU를 거치지 않고 간접 그리기로 바로 그리는 법',
        thumbnail: gpuDrivenThumbnail,
        load: () => import('./gpu-driven'),
      },
      {
        id: 'render-graph',
        title: '렌더 그래프',
        description: '패스마다 읽고 쓰는 것만 적으면 나머지가 정해진다. 안 쓰는 패스 빼기, 메모리 겹쳐 쓰기, 장벽, 두 큐',
        thumbnail: renderGraphThumbnail,
        load: () => import('./render-graph'),
      },
    ],
  },
  {
    title: '안티에일리어싱과 후처리',
    chapters: [
      {
        id: 'sampling-theory',
        title: '샘플링 이론과 에일리어싱',
        description: '띄엄띄엄 재면 왜 없던 무늬와 계단이 생기는지, 샘플을 늘리고 흩뜨리고 걸러서 줄이는 법',
        thumbnail: samplingTheoryThumbnail,
        load: () => import('./sampling-theory'),
      },
      {
        id: 'antialiasing',
        title: 'MSAA, FXAA, TAA',
        description: '덮인 정도만 여러 번 재기, 다 그린 그림 다듬기, 지난 프레임과 섞기. 저마다 고치는 것과 못 고치는 것',
        thumbnail: antialiasingThumbnail,
        load: () => import('./antialiasing'),
      },
      {
        id: 'bloom',
        title: '블룸',
        description: '화면이 낼 수 없는 밝기를 번짐으로 느끼게 하는 법. 그림을 여러 크기로 줄였다 키우며 빛을 퍼뜨린다',
        thumbnail: bloomThumbnail,
        load: () => import('./bloom'),
      },
      {
        id: 'depth-of-field',
        title: '피사계 심도와 모션 블러',
        description: '렌즈에 크기가 있고 셔터가 잠깐 열려 있어서 생기는 흐림. 또렷한 그림 한 장으로 흉내 내는 법과 그 한계',
        thumbnail: depthOfFieldThumbnail,
        load: () => import('./depth-of-field'),
      },
      {
        id: 'blur',
        title: '가우시안 블러와 분리 가능한 필터',
        description: '이웃 수백 개를 읽어야 하는 흐림을 가로와 세로로 나누고, 덜 읽고, 작게 줄여서 싸게 만드는 법',
        thumbnail: blurThumbnail,
        load: () => import('./blur'),
      },
      {
        id: 'motion-blur',
        title: '모션 블러',
        description: '셔터가 열린 동안의 움직임을 한 장에. 움직임 적어 두기, 타일, 앞뒤 가려 모으기, 두 방향',
        thumbnail: motionBlurThumbnail,
        load: () => import('./motion-blur'),
      },
    ],
  },
  {
    title: '절차적 생성과 기하',
    chapters: [
      {
        id: 'tv-static',
        title: 'TV Static',
        description: '신호 없는 채널의 아날로그 TV 지지직 화면',
        thumbnail: tvStaticThumbnail,
        load: () => import('./tv-static'),
      },
      {
        id: 'noise',
        title: '노이즈: value, Perlin, simplex, Worley, fBm',
        description: '마구잡이이면서 매끄러운 무늬를 만드는 법. 겹치고 접고 비틀어 땅과 구름과 대리석을 만든다',
        thumbnail: noiseThumbnail,
        load: () => import('./noise'),
      },
      {
        id: 'sdf-raymarching',
        title: 'SDF와 레이 마칭',
        description: '도형을 가장 가까운 표면까지의 거리로 적고, 그 거리만큼 걸어서 그리는 법. 삼각형 없이 장면을 만든다',
        thumbnail: sdfRaymarchingThumbnail,
        load: () => import('./sdf-raymarching'),
      },
      {
        id: 'curves',
        title: '베지어, B-스플라인, 서브디비전',
        description: '점 몇 개로 매끄러운 곡선과 곡면을 만드는 법. 섞은 것을 또 섞고, 모서리를 거듭 깎는다',
        thumbnail: curvesThumbnail,
        load: () => import('./curves'),
      },
      {
        id: 'marching-cubes',
        title: '마칭 큐브',
        description: '공간에 퍼진 값에서 표면을 뽑아 삼각형으로 만드는 법. 칸마다 모서리 여덟만 보면 된다',
        thumbnail: marchingCubesThumbnail,
        load: () => import('./marching-cubes'),
      },
      {
        id: 'tessellation',
        title: '테셀레이션과 변위 매핑',
        description: '큰 조각을 필요한 만큼 잘게 나누고 진짜로 밀어 올리는 법. 가까운 곳만 잘게, 틈은 없이',
        thumbnail: tessellationThumbnail,
        load: () => import('./tessellation'),
      },
    ],
  },
  {
    title: '볼륨과 시뮬레이션',
    chapters: [
      {
        id: 'volume-rendering',
        title: '볼륨 렌더링과 참여 매질',
        description: '구름, 안개, 불꽃처럼 속까지 빛이 스미는 것을 그리는 법. 광선을 따라 걸으며 흐려지고 튀는 빛을 모은다',
        thumbnail: volumeRenderingThumbnail,
        load: () => import('./volume-rendering'),
      },
      {
        id: 'atmosphere',
        title: '대기 산란',
        description: '하늘은 왜 파랗고 노을은 왜 붉은가. 공기 알갱이가 튕긴 빛을 광선을 따라 더해 하늘을 만든다',
        thumbnail: atmosphereThumbnail,
        load: () => import('./atmosphere'),
      },
      {
        id: 'particles',
        title: '파티클 시스템',
        description: '불꽃, 연기, 불티를 작은 알갱이 수만 개로 그리는 법. 태어나고 움직이고 사라지는 것을 GPU가 한꺼번에 셈한다',
        thumbnail: particlesThumbnail,
        load: () => import('./particles'),
      },
      {
        id: 'fluids',
        title: '유체 시뮬레이션',
        description: '물과 연기가 흐르는 까닭을 칸마다 적은 속도로 셈하는 법. 거슬러 올라가 옮기고, 모인 곳을 압력으로 밀어낸다',
        thumbnail: fluidsThumbnail,
        load: () => import('./fluids'),
      },
      {
        id: 'cloth',
        title: '천 시뮬레이션',
        description: '점을 격자로 놓고 이웃과의 거리를 지키게 해서 천을 만드는 법. 용수철은 왜 터지고, 거리 맞추기는 왜 안 터지는가',
        thumbnail: clothThumbnail,
        load: () => import('./cloth'),
      },
      {
        id: 'skinning',
        title: '스키닝과 스켈레탈 애니메이션',
        description: '뼈를 움직이면 살이 따라오게 하는 법. 가중치로 섞을 때 팔꿈치가 꺼지는 까닭과 고치는 길, 동작을 섞고 손을 뻗는 법까지',
        thumbnail: skinningThumbnail,
        load: () => import('./skinning'),
      },
    ],
  },
  {
    title: '현대 렌더링',
    chapters: [
      {
        id: 'gpu-sort',
        title: 'GPU 병렬 알고리즘: 누적합과 정렬',
        description: '수천 명이 한꺼번에 일할 때 더하기와 줄 세우기를 어떻게 하는가. 누적합 하나로 골라내기도, 견주지 않는 정렬도 된다',
        thumbnail: gpuSortThumbnail,
        load: () => import('./gpu-sort'),
      },
      {
        id: 'gaussian-splatting',
        title: '가우시안 스플래팅',
        description: '삼각형 없이, 흐릿한 타원체 수만 개를 겹쳐 장면을 그린다. 사진에서 배우는 원리도 그림 한 장으로 돌려 본다',
        thumbnail: gaussianSplattingThumbnail,
        load: () => import('./gaussian-splatting'),
      },
      {
        id: 'virtual-geometry',
        title: '가시성 버퍼와 가상 지오메트리',
        description: '석상 400개, 삼각형 3천만 개를 매 프레임 필요한 만큼만 그린다. 픽셀에는 이름표만 적고, 모델은 조각마다 알맞은 정밀도를 고른다',
        thumbnail: virtualGeometryThumbnail,
        load: () => import('./virtual-geometry'),
      },
      {
        id: 'restir',
        title: 'ReSTIR: 표본을 물려받기',
        description: '등불이 수천 개여도 픽셀마다 그림자 광선 몇 개로 버틴다. 잘 고른 하나를 지난 프레임과 이웃에게서 물려받는 법',
        thumbnail: restirThumbnail,
        load: () => import('./restir'),
      },
      {
        id: 'upscaling',
        title: '업스케일링',
        description: '픽셀 넷 가운데 하나만 그리고 나머지는 되살린다. 표본을 흔들어 여러 프레임에 나눠 찍고 움직임을 따라 모으는 법',
        thumbnail: upscalingThumbnail,
        load: () => import('./upscaling'),
      },
    ],
  },
  {
    title: '병렬 계산',
    chapters: [
      {
        id: 'compute-shaders',
        title: '컴퓨트 셰이더의 기초',
        description: '수만 명이 한꺼번에 일하는 법. 조로 나누기, 정해지지 않은 차례, 잃어버린 더하기, 서로 기다리기, 세 군데의 메모리',
        thumbnail: computeShadersThumbnail,
        load: () => import('./compute-shaders'),
      },
      {
        id: 'gpu-performance',
        title: 'GPU가 느려지는 까닭',
        description: '같은 일인데 쉰 배가 느리다. 발맞춰 가는 줄, 메모리의 계단, 읽기와 셈의 균형, 시간을 제대로 재는 법을 지금 기기에서 직접 잰다',
        thumbnail: gpuPerformanceThumbnail,
        load: () => import('./gpu-performance'),
      },
      {
        id: 'spatial-hash',
        title: '공간 해시와 모턴 순서',
        description: '가까운 점만 골라 견준다. 칸에 담기, 세어서 줄 세우기, 끝없는 판을 위한 해시, 비트를 번갈아 끼우는 모턴 순서, 가까운 것을 메모리에서도 가깝게',
        thumbnail: spatialHashThumbnail,
        load: () => import('./spatial-hash'),
      },
      {
        id: 'cpu-parallel',
        title: 'CPU 병렬: SIMD와 스레드',
        description: '명령 한 번으로 네 값을 셈하는 SIMD, 자료를 갈래별로 놓기, 가지를 마스크로 바꾸기, 일꾼에게 일 나누기, 암달의 법칙, 경쟁과 거짓 공유',
        thumbnail: cpuParallelThumbnail,
        load: () => import('./cpu-parallel'),
      },
    ],
  },
  {
    title: '재질과 표현',
    chapters: [
      {
        id: 'subsurface',
        title: '표면 아래 산란',
        description: '젤리와 살갗은 빛이 안으로 들어가 헤매다 다른 자리로 나온다. 화면에서 번지게 하고 두께로 비추는 법',
        thumbnail: subsurfaceThumbnail,
        load: () => import('./subsurface'),
      },
      {
        id: 'anisotropy',
        title: '이방성 반사와 머리카락',
        description: '솔질한 냄비 뚜껑의 나비 무늬와 머리카락의 윤기. 결을 따라 길게 늘어난 반짝임을 셈하는 법',
        thumbnail: anisotropyThumbnail,
        load: () => import('./anisotropy'),
      },
      {
        id: 'area-lights',
        title: '면광원',
        description: '창문과 네온 간판처럼 넓이가 있는 빛. 다각형의 빛을 난수 없이 정확히 더하고, 반짝임까지 한 식으로 푸는 법',
        thumbnail: areaLightsThumbnail,
        load: () => import('./area-lights'),
      },
      {
        id: 'toon',
        title: '툰 렌더링과 외곽선',
        description: '빛을 두 단으로 끊고 가장자리에 먹선을 긋는다. 뒤집은 껍질과 그림에서 선을 찾는 법',
        thumbnail: toonThumbnail,
        load: () => import('./toon'),
      },
      {
        id: 'oit',
        title: '순서 무관 투명도',
        description: '겹친 유리는 그리는 순서에 따라 색이 달라진다. 껍질 벗기기, 픽셀마다 줄 세우기, 무게를 둔 평균으로 순서에서 벗어나는 법',
        thumbnail: oitThumbnail,
        load: () => import('./oit'),
      },
    ],
  },
  {
    title: '자연과 물리',
    chapters: [
      {
        id: 'ocean',
        title: '바다',
        description: '파도 하나에서 시작해 수십만 개를 푸리에 변환으로 더한다. 뾰족한 마루, 거품, 비스듬한 물의 거울',
        thumbnail: oceanThumbnail,
        load: () => import('./ocean'),
      },
      {
        id: 'terrain',
        title: '지형',
        description: '노이즈로 산을 세우고 물로 깎는다. 가까운 곳만 촘촘한 고리 모양 격자와 그 사이의 틈 메우기',
        thumbnail: terrainThumbnail,
        load: () => import('./terrain'),
      },
      {
        id: 'rigid-body',
        title: '강체 물리',
        description: '나무토막을 쌓고 무너뜨린다. 닿은 자리를 찾고, 밀기만 하는 충격량으로 여러 바퀴 고치는 법',
        thumbnail: rigidBodyThumbnail,
        load: () => import('./rigid-body'),
      },
      {
        id: 'rigid-body-3d',
        title: '3차원 강체',
        description: '상자가 돌고 부딪히고 쌓인다. 관성 텐서, 뒤집히는 판, 열다섯 축, 면 잘라내기, 마찰과 탑',
        thumbnail: rigidBody3dThumbnail,
        load: () => import('./rigid-body-3d'),
      },
      {
        id: 'particle-water',
        title: '입자로 만드는 물',
        description: '수만 개의 알갱이가 물처럼 흐른다. 밀도 재기, 이웃 찾기, 자리 고치기, 매끈한 표면 씌우기',
        thumbnail: particleWaterThumbnail,
        load: () => import('./particle-water'),
      },
      {
        id: 'material-point',
        title: '물질점법',
        description: '알갱이와 격자를 오가며 젤리와 눈과 물과 모래를 한 방법으로 움직인다. 한 걸음의 네 단계, 돌기를 지키는 나르기, 저절로 갈라지는 덩이',
        thumbnail: materialPointThumbnail,
        load: () => import('./material-point'),
      },
    ],
  },
  {
    title: '애니메이션',
    chapters: [
      {
        id: 'inverse-kinematics',
        title: '역운동학',
        description: '손이 갈 자리에서 관절의 각을 거꾸로 푼다. 두 뼈의 식, CCD, FABRIK, 야코비안과 땅을 딛는 발',
        thumbnail: inverseKinematicsThumbnail,
        load: () => import('./inverse-kinematics'),
      },
      {
        id: 'motion-blending',
        title: '동작 섞기',
        description: '걷기에서 뛰기로 끊김 없이. 겹쳐 넘기기, 발 맞추기, 관성으로 잇기, 가장 가까운 순간 찾기',
        thumbnail: motionBlendingThumbnail,
        load: () => import('./motion-blending'),
      },
    ],
  },
  {
    title: '신경망 렌더링',
    chapters: [
      {
        id: 'nerf',
        title: 'NeRF',
        description: '사진 몇 장만 보고 신경망이 공간을 통째로 배운다. 광선을 따라 쌓기, 틀린 만큼 고치기, 물결로 바꾸기, 격자',
        thumbnail: nerfThumbnail,
        load: () => import('./nerf'),
      },
      {
        id: 'neural-shader',
        title: '작은 신경망 셰이더',
        description: '재질 한 벌을 외운 신경망이 픽셀마다 그 자리에서 풀어낸다. 꺾은선 더하기, 표와 함께 배우기, 눈금 줄이기, 값과 거르기',
        thumbnail: neuralShaderThumbnail,
        load: () => import('./neural-shader'),
      },
    ],
  },
  {
    title: '형상 다루기',
    chapters: [
      {
        id: 'level-set',
        title: '레벨셋',
        description: '표면을 점이 아니라 높이로 적으면 구멍 둘이 저절로 하나가 된다. 덮개 밑으로 녹는 얼음, 소식이 오는 쪽, 거리로 되돌리기, 표면 근처만',
        thumbnail: levelSetThumbnail,
        load: () => import('./level-set'),
      },
      {
        id: 'csg',
        title: 'CSG와 메시 불리언',
        description: '도형을 더하고 빼고 겹친 곳만 남기기. 점에게 묻기, 변 자르기, 감은 수, 믿을 수 없는 부호, 변의 짝 맞추기',
        thumbnail: csgThumbnail,
        load: () => import('./csg'),
      },
      {
        id: 'mesh-simplification',
        title: '메시 자료구조와 단순화',
        description: '삼각형끼리 누가 이웃인지 적는 법과, 변을 접어 삼각형을 줄이는 법. 반쪽 변, 뒤집기, 접기, 거리 제곱의 합',
        thumbnail: meshSimplificationThumbnail,
        load: () => import('./mesh-simplification'),
      },
      {
        id: 'sparse-voxels',
        title: '복셀과 희소 격자',
        description: '3차원 격자에서 비어 있는 곳은 적지 않는 법. 벽돌로 묶기, 해시, 나무와 타일, 비트 가면, 빈 벽돌을 건너뛰는 광선',
        thumbnail: sparseVoxelsThumbnail,
        load: () => import('./sparse-voxels'),
      },
      {
        id: 'fast-marching',
        title: '빠른 행진법',
        description: '표면이 언제 닿는지를 칸마다 한 번씩만 셈한다. 번지는 불, 이른 것부터 굳히기, 휘는 물결, 가장 빠른 길, 모양까지의 거리',
        thumbnail: fastMarchingThumbnail,
        load: () => import('./fast-marching'),
      },
    ],
  },
  {
    title: '수치 계산',
    chapters: [
      {
        id: 'floating-point',
        title: '부동소수점 오차',
        description: '컴퓨터의 실수는 눈금이 있는 자다. 멀리 가면 떨리는 까닭, 0.1이 없는 까닭, 뺄셈이 위험한 까닭과 고치는 법',
        thumbnail: floatingPointThumbnail,
        load: () => import('./floating-point'),
      },
      {
        id: 'ode-integrators',
        title: '미분방정식 적분기',
        description: '시간을 뚝뚝 끊어 가는 여섯 가지 방법. 행성이 날아가 버리는 까닭, 에너지가 새지 않는 순서, 뻣뻣한 식과 걸음 조절',
        thumbnail: odeIntegratorsThumbnail,
        load: () => import('./ode-integrators'),
      },
      {
        id: 'finite-differences',
        title: '유한차분과 안정성',
        description: '칸마다 적은 값의 차이로 열과 물결을 푼다. 걸음이 조금만 커도 톱니가 자라 터지는 까닭과 피하는 법',
        thumbnail: finiteDifferencesThumbnail,
        load: () => import('./finite-differences'),
      },
      {
        id: 'linear-solvers',
        title: '연립방정식 반복 풀이',
        description: '방정식 수천 개를 조금씩 고쳐 가며 푼다. 야코비와 가우스-자이델이 느려지는 까닭, 켤레기울기와 다중격자가 빠른 까닭',
        thumbnail: linearSolversThumbnail,
        load: () => import('./linear-solvers'),
      },
      {
        id: 'least-squares',
        title: '최소제곱과 최적화',
        description: '어긋남의 제곱을 가장 작게 만드는 답 찾기. 직선 맞추기에서 가우스-뉴턴과 레벤버그-마쿼트, 두 조각 겹치기까지',
        thumbnail: leastSquaresThumbnail,
        load: () => import('./least-squares'),
      },
      {
        id: 'finite-elements',
        title: '유한요소법',
        description: '물체를 세모로 나누어 얼마나 휘고 어디가 당기는지를 푼다. 세모의 뻣뻣함, 큰 표 하나로 더하기, 잠기는 그물, 크게 도는 막대, 구멍 옆의 세 배',
        thumbnail: finiteElementsThumbnail,
        load: () => import('./finite-elements'),
      },
      {
        id: 'autodiff',
        title: '자동 미분',
        description: '셈을 따라가며 미분을 함께 나른다. 차분의 한계, 값과 미분을 짝지어 앞으로 나르기, 테이프에 적어 거꾸로 되짚기, 시뮬레이션을 통째로 미분해 과녁 맞히기, 튀는 곳과 긴 시뮬레이션의 함정',
        thumbnail: autodiffThumbnail,
        load: () => import('./autodiff'),
      },
      {
        id: 'multigrid',
        title: '다중격자',
        description: '훑기는 거친 오차만 빨리 지운다. 매끈한 오차를 성긴 격자로 내려보내 지우는 V 사이클, 성긴 데서 시작하는 완전 다중격자, 미지수에 비례하는 시간',
        thumbnail: multigridThumbnail,
        load: () => import('./multigrid'),
      },
    ],
  },
  {
    title: '과학 시각화',
    chapters: [
      {
        id: 'colormaps',
        title: '컬러맵과 스칼라장',
        description: '숫자판을 색으로 칠할 때 무엇이 보이고 무엇이 숨는가. 무지개의 가짜 고리, 밝기와 고른 걸음, 가른 표와 도는 표, 범위, 띠와 등고선, 숫자를 먼저 잇기',
        thumbnail: colormapsThumbnail,
        load: () => import('./colormaps'),
      },
      {
        id: 'vector-fields',
        title: '벡터장 보기',
        description: '자리마다 화살표가 있는 판을 읽는 법. 화살표의 한계, 유선과 걸음, 줄을 고르게 깔기, 잡음을 문지른 무늬, 멈춘 자리의 여섯 갈래, 연기와 바람이 다른 까닭',
        thumbnail: vectorFieldsThumbnail,
        load: () => import('./vector-fields'),
      },
      {
        id: 'picking-camera',
        title: '피킹과 카메라 조작',
        description: '눌러서 고르고 끌어서 본다. 눈길을 쏘아 고르기, 번호로 칠한 그림에서 읽어 오기, 턴테이블과 아크볼, 손가락에 붙는 옮기기, 짚은 곳으로 다가가기, 화면에 맞추기',
        thumbnail: pickingCameraThumbnail,
        load: () => import('./picking-camera'),
      },
    ],
  },
  {
    title: '컴퓨터 비전',
    chapters: [
      {
        id: 'edge-detection',
        title: '합성곱과 에지 검출',
        description: '이웃 픽셀을 섞는 셈 하나로 흐리게도 또렷하게도 만든다. 밝기의 비탈에서 한 줄짜리 에지를 찾는 캐니까지',
        thumbnail: edgeDetectionThumbnail,
        load: () => import('./edge-detection'),
      },
      {
        id: 'camera-model',
        title: '카메라 모델과 보정',
        description: '사진의 한 점은 세상의 반직선 하나다. 초점거리와 자리를 담은 식, 렌즈의 휨, 바둑판을 찍어 숫자를 알아내는 법',
        thumbnail: cameraModelThumbnail,
        load: () => import('./camera-model'),
      },
      {
        id: 'feature-matching',
        title: '특징점 매칭',
        description: '두 사진에서 같은 점을 찾아 잇는다. 모서리 고르기, 무늬를 비트로 적기, 틀린 짝을 투표로 걸러 내고 파노라마 붙이기',
        thumbnail: featureMatchingThumbnail,
        load: () => import('./feature-matching'),
      },
      {
        id: 'stereo-depth',
        title: '스테레오와 깊이',
        description: '나란히 찍은 두 사진에서 픽셀마다 거리를 잰다. 창 견주기, 이웃과 말을 맞추는 SGM, 한쪽 눈에만 보이는 곳',
        thumbnail: stereoDepthThumbnail,
        load: () => import('./stereo-depth'),
      },
      {
        id: 'bundle-adjustment',
        title: 'SfM과 번들 조정',
        description: '아무렇게나 찍은 사진들에서 카메라의 자리와 물체의 점을 함께 되찾는다. 네 가지 답, 한 장씩 보태기, 모두 함께 다듬기',
        thumbnail: bundleAdjustmentThumbnail,
        load: () => import('./bundle-adjustment'),
      },
    ],
  },
  {
    title: 'AI',
    chapters: [
      {
        id: 'gradient-descent',
        title: '경사하강과 역전파',
        description: '신경망이 배우는 방법. 손실의 비탈을 내려가고, 기울기는 뒤에서부터 곱해 온다. 작은 신경망이 눈앞에서 점을 가른다',
        thumbnail: gradientDescentThumbnail,
        load: () => import('./gradient-descent'),
      },
      {
        id: 'cnn',
        title: 'CNN',
        description: '작은 커널을 사진 어디서나 똑같이 쓰는 신경망. 숫자를 직접 써 보면 알아맞힌다. 배운 커널, 줄이기, 보이는 넓이',
        thumbnail: cnnThumbnail,
        load: () => import('./cnn'),
      },
      {
        id: 'attention',
        title: '어텐션과 트랜스포머',
        description: '낱말마다 어디를 볼지 스스로 정하는 신경망. 묻는 말과 이름표를 맞춰 보고 내용을 가져온다. 이야기를 읽고 답하는 작은 트랜스포머',
        thumbnail: attentionThumbnail,
        load: () => import('./attention'),
      },
      {
        id: 'next-token',
        title: 'LLM이 다음 단어를 고르는 법',
        description: '글을 토막 내고, 다음 토막의 확률을 내고, 하나를 뽑는다. 이 갤러리의 글을 읽힌 작은 모델이 눈앞에서 써 나간다',
        thumbnail: nextTokenThumbnail,
        load: () => import('./next-token'),
      },
      {
        id: 'fine-tuning',
        title: '학습과 미세조정',
        description: '이미 배운 모델을 조금만 고쳐 말투와 버릇을 바꾼다. 얇은 덧댐 LoRA, 잊어버리기, 사람이 고른 것에서 배우기',
        thumbnail: fineTuningThumbnail,
        load: () => import('./fine-tuning'),
      },
      {
        id: 'diffusion',
        title: '디퓨전',
        description: '온통 잡음인 그림을 조금씩 맑게 해서 없던 그림을 만든다. 맑은 모습 맞히기, 걸음 수, 베끼지 않는 까닭, 말 듣게 밀기',
        thumbnail: diffusionThumbnail,
        load: () => import('./diffusion'),
      },
    ],
  },
]

/** 미리 만든 읽어주기 오디오의 정보 (src/works/<id>/audio.json, tools/tts/build-audio.mjs 가 만든다). */
export interface AudioManifest {
  /** gallery-audio 저장소 안의 파일 이름. */
  file: string
  voice: string
  /** 전체 길이 (초). */
  duration: number
  /** 읽는 문단마다 [시작, 끝] 초. 순서는 reading.ts 의 readableBlocks 와 같다. */
  blocks: [number, number][]
}

// 오디오 파일은 별도 저장소(gallery-audio)의 GitHub Pages 에서 온다: https://steampower33.github.io/gallery-audio/
// 이 사이트와 같은 오리진이라 경로만 쓴다. 개발 서버에서는 vite.config.ts 가 옆 폴더(../gallery-audio)를 이 경로로 내준다.
export const audioUrl = (file: string) => `/gallery-audio/${file}`

// 오디오가 있는 장만 여기에 잡힌다. 있는지는 바로 알 수 있고, 내용은 들을 때 불러온다.
const audioManifests = import.meta.glob<AudioManifest>('./*/audio.json', { import: 'default' })

/** 그 장의 오디오 정보를 불러오는 함수. 오디오가 없으면 undefined. */
export function audioOf(id: string): (() => Promise<AudioManifest>) | undefined {
  return audioManifests[`./${id}/audio.json`]
}

export const isWritten = (c: Chapter): c is WrittenChapter => !!c.load

/** 쓴 장들, 목차 순서대로. 이전/다음 장과 첫 화면에 쓴다. */
export const written: readonly WrittenChapter[] = parts.flatMap((p) => p.chapters).filter(isWritten)

export function findChapter(id: string): WrittenChapter | undefined {
  return written.find((c) => c.id === id)
}
