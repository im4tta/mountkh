import * as THREE from 'three';

/**
 * World-space normal map from the DEM: one normal per elevation sample, so lighting follows the
 * real slopes smoothly even though the mesh is coarser. R,G,B = east, up, south (0..1 encoded).
 */
export function buildNormalCanvas(heights, size, metersPerPixel, exaggeration) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const out = img.data;
  const k = exaggeration / (2 * metersPerPixel);
  const at = (x, y) => heights[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3-tap smoothing across the gradient removes DEM stair-stepping
      const gx = ((at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1))) * 0.25 * k;
      const gz = ((at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1))) * 0.25 * k;
      const inv = 1 / Math.hypot(gx, 1, gz);
      const i = (y * size + x) * 4;
      out[i] = (-gx * inv * 0.5 + 0.5) * 255;
      out[i + 1] = (inv * 0.5 + 0.5) * 255;
      out[i + 2] = (-gz * inv * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const NOISE = /* glsl */`
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p){ return vnoise(p) * 0.6 + vnoise(p * 2.07 + 17.3) * 0.3 + vnoise(p * 4.3 + 5.1) * 0.1; }
`;

/**
 * Terrain material: satellite colour + per-pixel DEM normals, steep-slope rock tint,
 * and procedural detail that fades in close to the camera (satellite alone is soft up close).
 */
export function createTerrainMaterial({ map, normalCanvas }) {
  const normalTex = new THREE.CanvasTexture(normalCanvas);
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.generateMipmaps = true;
  normalTex.anisotropy = 4;

  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.96, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNormalMap = { value: normalTex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uNormalMap;\nvarying vec3 vWPos;\n${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */`
        #include <map_fragment>
        vec3 nW = normalize(texture2D(uNormalMap, vMapUv).xyz * 2.0 - 1.0);
        float camDist = length(vWPos - cameraPosition);
        float nearK = 1.0 - smoothstep(250.0, 4200.0, camDist);
        float dn = fbm2(vWPos.xz * 0.28) * 0.55 + fbm2(vWPos.xz * 1.6) * 0.45;
        diffuseColor.rgb *= mix(1.0, 0.72 + dn * 0.56, nearK);
        float rock = smoothstep(0.34, 0.66, 1.0 - nW.y);
        vec3 rockCol = vec3(0.19, 0.165, 0.145) * (0.75 + dn * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, rock * 0.6);
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(vec3(lum), diffuseColor.rgb, 1.2);
      `)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        #include <normal_fragment_maps>
        vec2 gp = vWPos.xz * 0.85;
        vec2 gr = vec2(fbm2(gp + vec2(9.1, 0.0)) - fbm2(gp - vec2(9.1, 0.0)), fbm2(gp + vec2(0.0, 9.1)) - fbm2(gp - vec2(0.0, 9.1)));
        vec3 nWd = normalize(nW + vec3(gr.x, 0.0, gr.y) * 1.6 * nearK);
        normal = normalize((viewMatrix * vec4(nWd, 0.0)).xyz);
      `);
  };
  material.customProgramCacheKey = () => 'mountkh-terrain-v1';
  return { material, dispose: () => { normalTex.dispose(); material.dispose(); } };
}
