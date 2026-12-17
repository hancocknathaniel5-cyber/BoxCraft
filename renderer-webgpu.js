/*
 * UPDATE ID: 9.0.0-realms-and-horizons — keep aligned with index.html <title> and script cache keys.
 * BoxCraft WebGPU renderer
 * Three.js r187 native NodeMaterials. This renderer is intentionally WebGPU-only.
 * No WebGL fallback is permitted.
 */
import * as THREE from './three/three.webgpu.js';
import * as CORE from './three/three.core.js';

function makeGeometry(positions, colors, uvs, dynamic = false) {
  if (!positions || positions.length < 9) return null;
  const geometry = new CORE.BufferGeometry();
  const usage = dynamic ? THREE.DynamicDrawUsage : CORE.StaticDrawUsage;
  const positionAttribute = new CORE.Float32BufferAttribute(positions, 3);
  positionAttribute.setUsage(usage);
  geometry.setAttribute('position', positionAttribute);
  if (colors && colors.length === positions.length) {
    const colorAttribute = new CORE.Float32BufferAttribute(colors, 3);
    colorAttribute.setUsage(usage);
    geometry.setAttribute('color', colorAttribute);
  }
  if (uvs && uvs.length === positions.length / 3 * 2) {
    const uvAttribute = new CORE.Float32BufferAttribute(uvs, 2);
    uvAttribute.setUsage(usage);
    geometry.setAttribute('uv', uvAttribute);
  }
  // Face lighting and ambient-occlusion tint are baked into voxel vertex colours.
  geometry.computeBoundingSphere();
  return geometry;
}

function updateAttribute(geometry, name, values, itemSize) {
  if (!values || !values.length) {
    geometry.deleteAttribute(name);
    return;
  }
  const current = geometry.getAttribute(name);
  if (current && current.array.length === values.length) {
    current.array.set(values);
    current.needsUpdate = true;
  } else {
    const attribute = new CORE.Float32BufferAttribute(values, itemSize);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }
}

function updateDynamicGeometry(geometry, positions, colors, uvs) {
  updateAttribute(geometry, 'position', positions, 3);
  updateAttribute(geometry, 'color', colors, 3);
  updateAttribute(geometry, 'uv', uvs, 2);
  geometry.computeBoundingSphere();
}

function createFallbackAtlasCanvas(width, height, fillStyle) {
  const fallback = document.createElement('canvas');
  fallback.width = width;
  fallback.height = height;
  const fctx = fallback.getContext('2d');
  if (fctx) {
    fctx.fillStyle = fillStyle;
    fctx.fillRect(0, 0, width, height);
  }
  return fallback;
}

function createStudioEnvironmentTexture() {
  const width = 64;
  const height = 32;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = 1 - y / (height - 1);
    const elevation = (v - 0.5) * 2;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const sunDot = Math.max(0, Math.cos((u - 0.28) * Math.PI * 2) * Math.max(0, elevation + 0.3));
      const sunSpot = Math.pow(sunDot, 12) * 140;
      let r, g, b;
      if (elevation >= 0) {
        const zenith = Math.pow(elevation, 0.7);
        r = Math.min(255, Math.round(186 - zenith * 92 + sunSpot));
        g = Math.min(255, Math.round(218 - zenith * 56 + sunSpot * 0.92));
        b = Math.min(255, Math.round(248 - zenith * 10 + sunSpot * 0.75));
      } else {
        const ground = Math.min(1, -elevation);
        r = Math.round(92 - ground * 46);
        g = Math.round(84 - ground * 44);
        b = Math.round(68 - ground * 34);
      }
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  const envTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  envTex.colorSpace = THREE.SRGBColorSpace;
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  envTex.magFilter = THREE.LinearFilter;
  envTex.minFilter = THREE.LinearFilter;
  envTex.needsUpdate = true;
  return envTex;
}

export async function createPicoCraftWebGPURenderer(options = {}) {
  const { canvas, atlasCanvas, normalAtlasCanvas, pbrAtlasCanvas, animalAtlasCanvas } = options;
  if (!canvas) throw new Error('BoxCraft WebGPU renderer requires a canvas.');
  if (typeof globalThis.isSecureContext === 'boolean' && !globalThis.isSecureContext) {
    throw new Error('WebGPU requires a secure context. Open BoxCraft over trusted HTTPS on this device.');
  }
  if (!globalThis.navigator || !globalThis.navigator.gpu) {
    throw new Error('This browser does not expose WebGPU. Use a current browser/device with WebGPU support.');
  }
  if (!atlasCanvas || !animalAtlasCanvas) {
    throw new Error('BoxCraft texture atlases were not created.');
  }
  if (THREE.REVISION !== '187') {
    throw new Error('BoxCraft expects Three.js r187; found r' + THREE.REVISION + '.');
  }

  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    alpha: false,
    depth: true,
    powerPreference: 'high-performance'
  });

  // Three.js r187 can install an alternate compatibility backend. Disable
  // that internal fallback before initialization and verify WebGPU afterwards.
  renderer._getFallback = null;
  renderer.setPixelRatio(1);
  renderer.autoClear = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Match the stable WebGPU reference pipeline: filmic output keeps the sun
  // bright while retaining detail in textured blocks and cloud highlights.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.setClearColor(0x56aaf5, 1);
  // Real shadow maps are enabled on the WebGPU renderer. Keep the map modest
  // so the feature remains practical on integrated GPUs and low-power devices.
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  try {
    await renderer.init();
    if (!renderer.backend || renderer.backend.isWebGPUBackend !== true) {
      throw new Error('Three.js did not initialize its WebGPU backend. WebGL fallback is disabled.');
    }
  } catch (error) {
    try { renderer.dispose(); } catch (_) {}
    throw new Error('BoxCraft could not initialize WebGPU: ' + (error && error.message ? error.message : String(error)));
  }

  const device = renderer.backend.device;
  if (!device || !device.limits) {
    renderer.dispose();
    throw new Error('Three.js initialized without exposing its WebGPU device limits.');
  }
  const deviceInfo = {
    backend: 'WebGPU',
    maxTextureDimension2D: Number(device.limits.maxTextureDimension2D) || 0,
    maxBufferSize: Number(device.limits.maxBufferSize) || 0,
    maxStorageBufferBindingSize: Number(device.limits.maxStorageBufferBindingSize) || 0,
    features: device.features ? Array.from(device.features) : []
  };
  if (device && device.lost && typeof device.lost.then === 'function') {
    device.lost.then(info => {
      if (disposed) return;
      deviceLost = true;
      const message = info && info.message
        ? info.message
        : 'The WebGPU device was lost.';
      const error = new Error(message + ' Reload BoxCraft to create a new WebGPU device.');
      if (typeof options.onDeviceLost === 'function') options.onDeviceLost(error);
    }).catch(error => {
      if (disposed) return;
      deviceLost = true;
      if (typeof options.onDeviceLost === 'function') options.onDeviceLost(error);
    });
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x56aaf5);
  const studioEnvTexture = createStudioEnvironmentTexture();
  scene.environment = studioEnvTexture;
  scene.environmentIntensity = 0.44;
  const fog = new CORE.Fog(0x56aaf5, 8, 48);
  scene.fog = fog;

  const TSL = THREE.TSL;
  const hasTSL = !!(TSL && typeof TSL.texture === 'function' && typeof TSL.normalMap === 'function' && typeof TSL.uv === 'function');

  // Shared atmospheric & shader uniforms (zero-allocation per-frame updates).
  const uSunDir = hasTSL ? TSL.uniform(new THREE.Vector3(0.45, 0.80, 0.38).normalize()) : null;
  const uSkyZenith = hasTSL ? TSL.uniform(new THREE.Color(0x2867d0)) : null;
  const uSkyHorizon = hasTSL ? TSL.uniform(new THREE.Color(0x7ac1f8)) : null;
  const uSunGlowColor = hasTSL ? TSL.uniform(new THREE.Color(0xffe09c)) : null;
  const uDaylight = hasTSL ? TSL.uniform(1.0) : null;
  const uTwilight = hasTSL ? TSL.uniform(0.0) : null;
  const uSkySunVisibility = hasTSL ? TSL.uniform(1.0) : null;
  const uWetness = hasTSL ? TSL.uniform(0.0) : null;
  const uWindStrength = hasTSL ? TSL.uniform(1.0) : null;

  // Atmospheric gradient Sky Dome (1 draw call) with Rayleigh zenith-to-horizon
  // gradient and Mie forward-scattering solar glow.
  let skyDome = null;
  if (hasTSL) {
    const skyDomeGeom = new CORE.SphereGeometry(280, 24, 16);
    const skyDomeMat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    const skyDir = TSL.normalize(TSL.positionWorld.sub(TSL.cameraPosition));
    const upness = TSL.clamp(skyDir.y, 0.0, 1.0);
    const horizonMix = TSL.pow(TSL.float(1.0).sub(upness), 2.5);
    const skyGrad = TSL.mix(uSkyZenith, uSkyHorizon, horizonMix);
    const sunAlign = TSL.max(TSL.dot(skyDir, uSunDir), 0.0);
    const mieHalo = TSL.pow(sunAlign, 8.0).mul(0.36).add(TSL.pow(sunAlign, 52.0).mul(0.45));
    const twilightRim = TSL.pow(TSL.float(1.0).sub(TSL.abs(skyDir.y)), 5.0)
      .mul(TSL.pow(sunAlign, 1.4))
      .mul(uTwilight)
      .mul(0.55);
    skyDomeMat.colorNode = skyGrad
      .add(uSunGlowColor.mul(mieHalo).mul(uSkySunVisibility))
      .add(uSunGlowColor.mul(twilightRim));
    skyDome = new THREE.Mesh(skyDomeGeom, skyDomeMat);
    skyDome.frustumCulled = false;
    skyDome.renderOrder = -10;
    scene.add(skyDome);
  }

  // Instanced cumulus cloud layer: 2 draw calls total instead of 150 separate meshes.
  const cloudRoot = new THREE.Group();
  scene.add(cloudRoot);
  const cloudSphereGeometry = new CORE.SphereGeometry(1, 10, 8);
  const cloudTopMaterial = new THREE.MeshStandardNodeMaterial({
    color: 0xf8fbff, roughness: 1, metalness: 0, fog: true
  });
  const cloudUnderMaterial = new THREE.MeshStandardNodeMaterial({
    color: 0xb7cae0, roughness: 1, metalness: 0, fog: true
  });
  const MAX_CLOUD_TOP_INSTANCES = 125;
  const MAX_CLOUD_UNDER_INSTANCES = 25;
  const cloudTopInstanced = new THREE.InstancedMesh(cloudSphereGeometry, cloudTopMaterial, MAX_CLOUD_TOP_INSTANCES);
  const cloudUnderInstanced = new THREE.InstancedMesh(cloudSphereGeometry, cloudUnderMaterial, MAX_CLOUD_UNDER_INSTANCES);
  cloudTopInstanced.castShadow = false;
  cloudTopInstanced.receiveShadow = false;
  cloudTopInstanced.frustumCulled = false;
  cloudUnderInstanced.castShadow = false;
  cloudUnderInstanced.receiveShadow = false;
  cloudUnderInstanced.frustumCulled = false;
  cloudRoot.add(cloudTopInstanced);
  cloudRoot.add(cloudUnderInstanced);
  const _cloudDummy = new THREE.Object3D();

  let cloudRegionKey = '';
  function cloudNoise(x, z, salt = 0) {
    let n = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(salt | 0, 2246822519);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }
  function rebuildCloudField(playerPos) {
    const gx = Math.floor((Number(playerPos.x) || 0) / 112);
    const gz = Math.floor((Number(playerPos.z) || 0) / 112);
    const regionKey = gx + ',' + gz;
    if (regionKey === cloudRegionKey) return;
    cloudRegionKey = regionKey;
    const puffs = [
      [0,0,0,8.2,2.3,5.1], [-5.2,-0.25,0.1,5.4,2.0,4.1],
      [4.7,-0.18,0.2,5.9,2.4,4.6], [0.8,1.0,-0.8,4.9,2.6,4.0],
      [-1.4,-0.58,2.5,5.0,1.7,3.3], [7.0,-0.65,-1.7,3.6,1.6,2.9]
    ];
    let topCount = 0;
    let underCount = 0;
    for (let cz = gz - 2; cz <= gz + 2; cz++) {
      for (let cx = gx - 2; cx <= gx + 2; cx++) {
        const roll = cloudNoise(cx, cz, 0x6a11);
        if (roll < 0.24) continue;
        const baseX = (cx + 0.5) * 112 + (cloudNoise(cx, cz, 0x6a13) - 0.5) * 48;
        const baseY = 70 + cloudNoise(cx, cz, 0x6a14) * 8;
        const baseZ = (cz + 0.5) * 112 + (cloudNoise(cx, cz, 0x6a15) - 0.5) * 48;
        for (let p = 0; p < puffs.length; p++) {
          const spec = puffs[p];
          const scale = 0.78 + cloudNoise(cx + p, cz - p, 0x6a20) * 0.42;
          _cloudDummy.position.set(baseX + spec[0] * scale, baseY + spec[1] * scale, baseZ + spec[2] * scale);
          _cloudDummy.scale.set(spec[3] * scale, spec[4] * scale, spec[5] * scale);
          _cloudDummy.updateMatrix();
          if (p === 4) {
            if (underCount < MAX_CLOUD_UNDER_INSTANCES) cloudUnderInstanced.setMatrixAt(underCount++, _cloudDummy.matrix);
          } else {
            if (topCount < MAX_CLOUD_TOP_INSTANCES) cloudTopInstanced.setMatrixAt(topCount++, _cloudDummy.matrix);
          }
        }
      }
    }
    cloudTopInstanced.count = topCount;
    cloudUnderInstanced.count = underCount;
    cloudTopInstanced.instanceMatrix.needsUpdate = true;
    cloudUnderInstanced.instanceMatrix.needsUpdate = true;
  }
  const camera = new THREE.PerspectiveCamera(70, 1, 0.08, 420);
  scene.add(camera);

  // Cool sky-tinted Hemisphere fill + warm directional Sunlight produce
  // classic shader contrast between sunlit highlights and cool-blue shadows.
  const skyFill = new THREE.HemisphereLight(0x88bcff, 0x5c5b63, 1.05);
  scene.add(skyFill);
  const sunLight = new THREE.DirectionalLight(0xfff2d6, 2.55);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 0.5;
  sunLight.shadow.camera.far = 115;
  sunLight.shadow.camera.left = -28;
  sunLight.shadow.camera.right = 28;
  sunLight.shadow.camera.top = 28;
  sunLight.shadow.camera.bottom = -28;
  sunLight.shadow.bias = -0.00040;
  sunLight.shadow.normalBias = 0.025;
  sunLight.shadow.radius = 2.2;
  scene.add(sunLight);
  scene.add(sunLight.target);
  const moonLight = new THREE.DirectionalLight(0x8fb2f0, 0.22);
  moonLight.castShadow = false;
  scene.add(moonLight);
  scene.add(moonLight.target);

  // A fixed pool of nearby point lights gives torches, lanterns and bright
  // utility blocks real local illumination. The strict cap avoids unbounded
  // light/shader cost on phones and integrated GPUs; point lights cast no shadows.
  // A modestly larger nearest-light pool improves torch coverage without unbounded GPU cost.
  const MAX_LOCAL_LIGHTS = 10;
  const localLightPool = [];
  for (let i = 0; i < MAX_LOCAL_LIGHTS; i++) {
    const light = new THREE.PointLight(0xffb45c, 0, 12, 2);
    light.castShadow = false;
    light.visible = false;
    scene.add(light);
    localLightPool.push(light);
  }

  // Procedural celestial textures & multi-part Sun, Moon, and Starfield Sky Dome.
  function createCelestialCanvasTexture(kind) {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (g) {
      if (kind === 'sun') {
        const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
        grad.addColorStop(0.00, '#fffef2');
        grad.addColorStop(0.46, '#ffe57a');
        grad.addColorStop(0.80, '#ffb13b');
        grad.addColorStop(1.00, '#e8781a');
        g.fillStyle = grad;
        g.fillRect(0, 0, size, size);
        // Subtle solar granulation cells for crisp close inspection
        for (let y = 0; y < size; y += 8) {
          for (let x = 0; x < size; x += 8) {
            const d = Math.hypot(x + 4 - 64, y + 4 - 64) / 64;
            const n = Math.sin(x * 0.73 + y * 1.13) * Math.cos(x * 0.41 - y * 0.87);
            if (n > 0.15 && d < 0.88) {
              g.fillStyle = `rgba(255, 250, 210, ${(0.10 + (1 - d) * 0.14).toFixed(3)})`;
              g.fillRect(x, y, 6, 6);
            }
          }
        }
      } else if (kind === 'moon') {
        g.fillStyle = '#d7e2f4';
        g.fillRect(0, 0, size, size);
        const rimGrad = g.createRadialGradient(54, 52, 18, 64, 64, 66);
        rimGrad.addColorStop(0.0, 'rgba(248,252,255,0.45)');
        rimGrad.addColorStop(0.75, 'rgba(204,218,242,0.12)');
        rimGrad.addColorStop(1.0, 'rgba(130,150,185,0.45)');
        g.fillStyle = rimGrad;
        g.fillRect(0, 0, size, size);
        // Basaltic lunar maria + crisp crater rims
        const maria = [[40, 44, 22, 18], [74, 48, 18, 22], [58, 82, 24, 14], [36, 76, 12, 12]];
        g.fillStyle = 'rgba(132, 148, 176, 0.48)';
        for (const [mx, my, rx, ry] of maria) {
          g.beginPath();
          g.ellipse(mx, my, rx, ry, 0.3, 0, Math.PI * 2);
          g.fill();
        }
        const craters = [[34, 38, 10], [82, 42, 12], [54, 62, 14], [78, 84, 9], [42, 92, 8], [96, 64, 7]];
        for (const [cx, cy, cr] of craters) {
          g.fillStyle = 'rgba(105, 120, 148, 0.55)';
          g.fillRect(cx - cr, cy - cr, cr * 2, cr * 2);
          g.fillStyle = 'rgba(244, 249, 255, 0.55)';
          g.fillRect(cx - cr + 2, cy - cr + 2, Math.max(2, cr * 2 - 4), 2);
        }
      } else {
        const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
        if (kind === 'sunHalo') {
          grad.addColorStop(0.0, 'rgba(255, 244, 185, 0.92)');
          grad.addColorStop(0.32, 'rgba(255, 198, 92, 0.42)');
          grad.addColorStop(0.70, 'rgba(255, 140, 48, 0.12)');
          grad.addColorStop(1.0, 'rgba(255, 120, 30, 0.0)');
        } else {
          grad.addColorStop(0.0, 'rgba(225, 238, 255, 0.72)');
          grad.addColorStop(0.40, 'rgba(150, 185, 245, 0.26)');
          grad.addColorStop(1.0, 'rgba(105, 145, 225, 0.0)');
        }
        g.fillStyle = grad;
        g.fillRect(0, 0, size, size);
      }
    }
    const tex = new CORE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  const sunTex = createCelestialCanvasTexture('sun');
  const moonTex = createCelestialCanvasTexture('moon');
  const sunHaloTex = createCelestialCanvasTexture('sunHalo');
  const moonHaloTex = createCelestialCanvasTexture('moonHalo');

  // Composite Voxel Sun Model: photosphere core + angled golden corona frame + glow halo
  const sunModel = new THREE.Group();
  const sunCoreMat = new THREE.MeshBasicNodeMaterial({ map: sunTex, color: 0xffffff, toneMapped: false, fog: false });
  const sunCoreMesh = new THREE.Mesh(new CORE.BoxGeometry(11.5, 11.5, 2.2), sunCoreMat);
  sunCoreMesh.frustumCulled = false;
  sunModel.add(sunCoreMesh);

  const sunCoronaMat = new THREE.MeshBasicNodeMaterial({
    color: 0xffcf5a, transparent: true, opacity: 0.42,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false
  });
  const sunCoronaRing = new THREE.Mesh(new CORE.BoxGeometry(14.6, 14.6, 0.9), sunCoronaMat);
  sunCoronaRing.rotation.z = Math.PI / 4;
  sunCoronaRing.position.z = -0.6;
  sunCoronaRing.frustumCulled = false;
  sunModel.add(sunCoronaRing);

  const sunHaloMat = new THREE.MeshBasicNodeMaterial({
    map: sunHaloTex, color: 0xffe49c, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide
  });
  const sunHaloPlane = new THREE.Mesh(new CORE.PlaneGeometry(36, 36), sunHaloMat);
  sunHaloPlane.position.z = -0.9;
  sunHaloPlane.frustumCulled = false;
  sunModel.add(sunHaloPlane);
  sunModel.renderOrder = -2;
  scene.add(sunModel);

  // Composite Voxel Moon Model: cratered lunar face + cool silver-blue rim + moonlit halo
  const moonModel = new THREE.Group();
  const moonCoreMat = new THREE.MeshBasicNodeMaterial({ map: moonTex, color: 0xf4f8ff, toneMapped: false, fog: false });
  const moonCoreMesh = new THREE.Mesh(new CORE.BoxGeometry(8.8, 8.8, 2.0), moonCoreMat);
  moonCoreMesh.frustumCulled = false;
  moonModel.add(moonCoreMesh);

  const moonRimMat = new THREE.MeshBasicNodeMaterial({
    color: 0x99b8f5, transparent: true, opacity: 0.34,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false
  });
  const moonRimMesh = new THREE.Mesh(new CORE.BoxGeometry(10.6, 10.6, 0.8), moonRimMat);
  moonRimMesh.position.z = -0.5;
  moonRimMesh.frustumCulled = false;
  moonModel.add(moonRimMesh);

  const moonHaloMat = new THREE.MeshBasicNodeMaterial({
    map: moonHaloTex, color: 0xbcd4ff, transparent: true, opacity: 0.78,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide
  });
  const moonHaloPlane = new THREE.Mesh(new CORE.PlaneGeometry(25, 25), moonHaloMat);
  moonHaloPlane.position.z = -0.8;
  moonHaloPlane.frustumCulled = false;
  moonModel.add(moonHaloPlane);
  moonModel.renderOrder = -2;
  scene.add(moonModel);

  // Merged WebGPU-native twinkling Starfield Sky Dome (340 quad stars, single draw call)
  const starCount = 340;
  const starPositions = new Float32Array(starCount * 18);
  const starColors = new Float32Array(starCount * 18);
  const _starDir = new THREE.Vector3();
  const _starRight = new THREE.Vector3();
  const _starUp = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < starCount; i++) {
    const h1 = cloudNoise(i, 17, 0x9101);
    const h2 = cloudNoise(i, 53, 0x9102);
    const h3 = cloudNoise(i, 89, 0x9103);
    const theta = h1 * Math.PI * 2;
    const phi = Math.acos(0.06 + h2 * 0.94); // Upper hemisphere down near horizon
    const radius = 152 + h3 * 16;
    _starDir.set(
      Math.sin(phi) * Math.cos(theta),
      Math.cos(phi),
      Math.sin(phi) * Math.sin(theta)
    ).normalize();
    _starRight.crossVectors(_worldUp, _starDir);
    if (_starRight.lengthSq() < 1e-4) _starRight.set(1, 0, 0);
    _starRight.normalize();
    _starUp.crossVectors(_starDir, _starRight).normalize();

    const cx = _starDir.x * radius;
    const cy = _starDir.y * radius;
    const cz = _starDir.z * radius;
    const sz = 0.24 + (i % 5 === 0 ? 0.22 : h3 * 0.14);
    const tint = i % 7 === 0 ? [0.78, 0.88, 1.0] : i % 11 === 0 ? [1.0, 0.93, 0.78] : [0.95, 0.97, 1.0];
    const quadCorners = [
      [-sz, -sz], [sz, -sz], [sz, sz],
      [-sz, -sz], [sz, sz], [-sz, sz]
    ];
    for (let v = 0; v < 6; v++) {
      const q = quadCorners[v];
      const pi = (i * 6 + v) * 3;
      starPositions[pi] = cx + _starRight.x * q[0] + _starUp.x * q[1];
      starPositions[pi + 1] = cy + _starRight.y * q[0] + _starUp.y * q[1];
      starPositions[pi + 2] = cz + _starRight.z * q[0] + _starUp.z * q[1];
      starColors[pi] = tint[0];
      starColors[pi + 1] = tint[1];
      starColors[pi + 2] = tint[2];
    }
  }
  const starGeom = new CORE.BufferGeometry();
  starGeom.setAttribute('position', new CORE.Float32BufferAttribute(starPositions, 3));
  starGeom.setAttribute('color', new CORE.Float32BufferAttribute(starColors, 3));
  const starMat = new THREE.MeshBasicNodeMaterial({
    vertexColors: true, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide
  });
  const starDome = new THREE.Mesh(starGeom, starMat);
  starDome.frustumCulled = false;
  starDome.renderOrder = -4;
  scene.add(starDome);

  const atlas = new CORE.CanvasTexture(atlasCanvas);
  atlas.colorSpace = THREE.SRGBColorSpace;

  const effectiveNormalCanvas = normalAtlasCanvas || createFallbackAtlasCanvas(atlasCanvas.width, atlasCanvas.height, '#8080ff');
  const normalAtlas = new CORE.CanvasTexture(effectiveNormalCanvas);
  normalAtlas.colorSpace = THREE.NoColorSpace;
  normalAtlas.magFilter = THREE.NearestFilter;
  normalAtlas.minFilter = THREE.NearestFilter;
  normalAtlas.generateMipmaps = false;
  normalAtlas.anisotropy = 1;
  normalAtlas.needsUpdate = true;

  const effectivePbrCanvas = pbrAtlasCanvas || createFallbackAtlasCanvas(atlasCanvas.width, atlasCanvas.height, '#dc0000');
  const pbrAtlas = new CORE.CanvasTexture(effectivePbrCanvas);
  pbrAtlas.colorSpace = THREE.NoColorSpace;
  pbrAtlas.magFilter = THREE.NearestFilter;
  pbrAtlas.minFilter = THREE.NearestFilter;
  pbrAtlas.generateMipmaps = false;
  pbrAtlas.anisotropy = 1;
  pbrAtlas.needsUpdate = true;

  // Make a transparent glow-only atlas from the same 16x16 ore pixels. The
  // mineral palette test keeps the surrounding stone dark, so only ore seams
  // receive the additive emissive pass.
  const oreGlowAtlasCanvas = document.createElement('canvas');
  oreGlowAtlasCanvas.width = atlasCanvas.width;
  oreGlowAtlasCanvas.height = atlasCanvas.height;
  const oreGlowContext = oreGlowAtlasCanvas.getContext('2d', { willReadFrequently: true });
  const oreGlowPalettes = {
    13: { colors:['#a96543','#e4a77b','#75432f','#cfd6dc'], glow:[255,176,132] },
    14: { colors:['#d99b18','#ffe36b','#9e6810','#fff4a8'], glow:[255,220,108] },
    15: { colors:['#19aeb9','#b1fff6','#08717f','#ffffff'], glow:[115,255,248] },
    16: { colors:['#b65b32','#f5a36d','#73391f'], glow:[255,152,98] },
    80: { colors:['#945b43','#d99b79','#673c32','#c3ccd3'], glow:[255,176,136] },
    81: { colors:['#c28b20','#ffe16a','#805a12','#fff3a0'], glow:[255,220,108] },
    82: { colors:['#118eaa','#a6faff','#075c76','#ffffff'], glow:[115,250,255] },
    83: { colors:['#a94e2e','#e98e5d','#6e3327'], glow:[255,152,98] },
    84: { colors:['#4da9d8','#c1f1ff','#28658d','#ffffff'], glow:[145,228,255] },
    85: { colors:['#38b9e8','#c1f6ff','#236c9d','#e6fdff'], glow:[118,234,255] },
    86: { colors:['#8050b7','#d4aaff','#38235f','#f4dcff'], glow:[205,154,255] },
    151: { colors:['#9d5be6','#d9abff','#f6e2ff','#7339b8'], glow:[214,148,255] },
    159: { colors:['#c884ff','#f5d6ff','#ffb8e6'], glow:[228,162,255] },
    164: { colors:['#e65614','#ff9d28','#ffd452'], glow:[255,134,42] }
  };
  const oreHexToRgb = hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
  let oreGlowAtlas = null;
  function rebuildOreGlowAtlas() {
    if (!oreGlowContext) return;
    oreGlowContext.clearRect(0,0,oreGlowAtlasCanvas.width,oreGlowAtlasCanvas.height);
    const sourceContext = atlasCanvas.getContext('2d', { willReadFrequently: true });
    if (!sourceContext) return;
    for (const [rawId, info] of Object.entries(oreGlowPalettes)) {
      const id = Number(rawId), col = (id - 1) % 8, row = Math.floor((id - 1) / 8);
      const source = sourceContext.getImageData(col * 32 + 8, row * 32 + 8, 16, 16);
      const target = oreGlowContext.createImageData(32,32);
      const palette = info.colors.map(oreHexToRgb);
      for (let py = 0; py < 32; py++) {
        const sy = Math.max(0, Math.min(15, py - 8));
        for (let px = 0; px < 32; px++) {
          const sx = Math.max(0, Math.min(15, px - 8));
          const src = (sy * 16 + sx) * 4;
          const r=source.data[src],g=source.data[src+1],b=source.data[src+2];
          let nearest=Infinity;
          for (const c of palette) {
            const dr=r-c[0],dg=g-c[1],db=b-c[2];
            nearest=Math.min(nearest,dr*dr+dg*dg+db*db);
          }
          if (nearest > 38 * 38 || source.data[src+3] < 180) continue;
          const dst=(py*32+px)*4;
          target.data[dst]=info.glow[0];
          target.data[dst+1]=info.glow[1];
          target.data[dst+2]=info.glow[2];
          target.data[dst+3]=nearest < 17*17 ? 178 : 130;
        }
      }
      oreGlowContext.putImageData(target,col*32,row*32);
    }
    if (oreGlowAtlas) oreGlowAtlas.needsUpdate = true;
  }
  rebuildOreGlowAtlas();
  oreGlowAtlas = new CORE.CanvasTexture(oreGlowAtlasCanvas);
  oreGlowAtlas.colorSpace = THREE.SRGBColorSpace;
  oreGlowAtlas.magFilter = THREE.NearestFilter;
  oreGlowAtlas.minFilter = THREE.NearestFilter;
  oreGlowAtlas.generateMipmaps = false;
  // Block textures are pixel art: keep texels crisp at every distance.
  // Linear filtering and mipmapped anisotropy made the 16x16 atlas look soft.
  atlas.magFilter = THREE.NearestFilter;
  atlas.minFilter = THREE.NearestFilter;
  atlas.generateMipmaps = false;
  atlas.anisotropy = 1;
  atlas.needsUpdate = true;

  const animalAtlas = new CORE.CanvasTexture(animalAtlasCanvas);
  animalAtlas.colorSpace = THREE.SRGBColorSpace;
  animalAtlas.magFilter = THREE.NearestFilter;
  animalAtlas.minFilter = THREE.NearestFilter;
  animalAtlas.generateMipmaps = false;
  animalAtlas.needsUpdate = true;

  // Per-block WebGPU TSL NodeMaterial: drives albedo, tangent micro-normals,
  // roughness, metalness, emissive masks, waving foliage, subsurface scattering,
  // and rain wetness in a single optimized forward WebGPU pass.
  const uNormalStrength = hasTSL ? TSL.uniform(1.15) : null;
  const uMacroStrength = hasTSL ? TSL.uniform(0.055) : null;
  const uSolidTint = hasTSL ? TSL.uniform(new THREE.Color(0xffffff)) : null;
  const uWaterTint = hasTSL ? TSL.uniform(new THREE.Color(0x2d7eb8)) : null;
  const uWaterOpacity = hasTSL ? TSL.uniform(0.56) : null;
  const uWaterWaveAmp = hasTSL ? TSL.uniform(1.0) : null;
  const uWaterShimmerAmp = hasTSL ? TSL.uniform(1.0) : null;

  const solidMaterial = hasTSL
    ? new THREE.MeshStandardNodeMaterial({
        side: THREE.DoubleSide,
        alphaTest: 0.18
      })
    : new THREE.MeshStandardNodeMaterial({
        map: atlas,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.01,
        alphaTest: 0.18
      });

  if (hasTSL) {
    const baseUV = TSL.uv();
    const albedoSample = TSL.texture(atlas, baseUV);
    const normalSample = TSL.texture(normalAtlas, baseUV);
    const pbrSample = TSL.texture(pbrAtlas, baseUV);

    // Compute atlas tile ID directly from UV (zero extra texture reads in vertex stage)
    const tileCol = TSL.floor(baseUV.x.mul(8.0));
    const tileRow = TSL.floor(TSL.float(1.0).sub(baseUV.y).mul(36.0));
    const tileId = tileRow.mul(8.0).add(tileCol).add(1.0);
    const isExactTile = id => TSL.max(0.0, TSL.float(1.0).sub(TSL.abs(tileId.sub(id))));

    const isLeaf = TSL.clamp(
      isExactTile(5.0).add(isExactTile(33.0)).add(isExactTile(66.0))
        .add(isExactTile(128.0)).add(isExactTile(130.0)).add(isExactTile(150.0)),
      0.0,
      1.0
    );
    const isGroundPlant = TSL.step(TSL.float(135.5), tileId)
      .mul(TSL.step(tileId, TSL.float(143.5)))
      .mul(TSL.step(TSL.float(0.5), TSL.abs(tileId.sub(142.0))));
    const isCrop = TSL.step(TSL.float(172.5), tileId).mul(TSL.step(tileId, TSL.float(180.5)));
    const isAquatic = TSL.clamp(isExactTile(94.0).add(isExactTile(95.0)), 0.0, 1.0);
    const isPlant = TSL.clamp(isGroundPlant.add(isCrop).add(isAquatic), 0.0, 1.0);
    const isFoliage = TSL.clamp(isLeaf.add(isPlant), 0.0, 1.0);

    // Waving foliage & anchored grass/crops in vertex stage
    const wp0 = TSL.positionLocal;
    const plantAnchor = TSL.smoothstep(0.06, 0.72, TSL.fract(wp0.y.add(0.001)));
    const windPhase = wp0.x.mul(0.85).add(wp0.z.mul(0.65)).add(wp0.y.mul(0.35)).add(TSL.time.mul(2.15));
    const gust = TSL.sin(wp0.x.mul(0.18).add(wp0.z.mul(0.14)).add(TSL.time.mul(0.85))).mul(0.45).add(0.65);
    const windAmp = isPlant.mul(plantAnchor).mul(0.052).add(isLeaf.mul(0.022)).mul(gust).mul(uWindStrength);
    solidMaterial.positionNode = wp0.add(
      TSL.vec3(
        TSL.sin(windPhase).mul(windAmp),
        TSL.cos(windPhase.mul(1.3)).mul(windAmp.mul(0.30)),
        TSL.cos(windPhase.mul(0.9)).mul(windAmp)
      )
    );

    const wp = TSL.positionWorld;
    const blockCell = TSL.floor(wp.add(0.002));
    const cellHash = TSL.fract(
      TSL.sin(TSL.dot(blockCell, TSL.vec3(12.9898, 78.233, 37.719))).mul(43758.5453)
    ).sub(0.5).mul(TSL.float(1.0).sub(isFoliage));
    const macroWave = TSL.sin(wp.x.mul(0.29).add(wp.z.mul(0.24)))
      .mul(TSL.cos(wp.z.mul(0.21).sub(wp.y.mul(0.18))));
    const macroTint = TSL.float(1.0).add(macroWave.mul(uMacroStrength)).add(cellHash.mul(uMacroStrength));

    // Subsurface foliage scattering when backlit by the sun + rain-slicked surface puddles
    const viewDir = TSL.normalize(wp.sub(TSL.cameraPosition));
    const sunBackAlign = TSL.max(TSL.dot(viewDir, uSunDir), 0.0);
    const sssGlow = TSL.pow(sunBackAlign, 3.0).mul(isFoliage).mul(uDaylight).mul(0.42);
    const sssBoost = TSL.vec3(1.0, 1.0, 1.0).add(uSunGlowColor.mul(sssGlow));

    const upFacing = TSL.smoothstep(0.45, 0.85, TSL.normalWorld.y);
    const puddleNoise = TSL.sin(wp.x.mul(1.7).add(wp.z.mul(1.3)))
      .mul(TSL.cos(wp.z.mul(1.9).sub(wp.x.mul(1.1)))).mul(0.5).add(0.5);
    const wetMask = uWetness.mul(upFacing).mul(TSL.float(0.55).add(puddleNoise.mul(0.45)));
    const wetDarken = TSL.float(1.0).sub(wetMask.mul(0.14));

    solidMaterial.colorNode = albedoSample.rgb
      .mul(TSL.vertexColor().rgb)
      .mul(uSolidTint)
      .mul(macroTint)
      .mul(sssBoost)
      .mul(wetDarken);
    solidMaterial.opacityNode = albedoSample.a;
    solidMaterial.normalNode = TSL.normalMap(normalSample, uNormalStrength);
    const baseRoughness = TSL.clamp(pbrSample.r.add(cellHash.mul(0.05)), 0.06, 0.99);
    solidMaterial.roughnessNode = TSL.mix(baseRoughness, TSL.float(0.15), wetMask.mul(0.86));
    solidMaterial.metalnessNode = pbrSample.g;
    solidMaterial.emissiveNode = albedoSample.rgb
      .mul(pbrSample.b)
      .mul(TSL.float(1.65).mul(TSL.float(0.86).add(TSL.sin(TSL.time.mul(2.8).add(wp.x)).mul(0.18))));
  }

  // Shader-grade reflective & caustic-lit WebGPU physical water
  const waterMaterial = (hasTSL && typeof THREE.MeshPhysicalNodeMaterial === 'function')
    ? new THREE.MeshPhysicalNodeMaterial({
        color: 0x2d7eb8,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    : new THREE.MeshPhongNodeMaterial({
        color: 0x2d7eb8,
        specular: 0xbdeaff,
        shininess: 92,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexColors: true
      });

  const isPhysicalWater = !!(hasTSL && waterMaterial.isMeshPhysicalNodeMaterial);
  if (isPhysicalWater) {
    const wp = TSL.positionWorld;
    const waterData = TSL.attribute('aWaterData', 'vec4');
    const flowVec = waterData.xy;
    const shoreMask = waterData.z;
    const cascadeMask = waterData.w;
    const flowSpeed = TSL.length(flowVec);
    const flowPhase = wp.x.mul(flowVec.x).add(wp.z.mul(flowVec.y)).mul(4.2).sub(TSL.time.mul(5.2));
    const cascadePhase = wp.y.mul(5.4).add(TSL.time.mul(6.8));

    const w1 = TSL.sin(wp.x.mul(1.9).add(TSL.time.mul(1.8))).mul(TSL.cos(wp.z.mul(1.6).sub(TSL.time.mul(1.35))));
    const w2 = TSL.sin(wp.z.mul(3.2).add(wp.x.mul(2.0)).add(TSL.time.mul(2.5)));
    const flowRipple = TSL.sin(flowPhase).mul(TSL.clamp(flowSpeed, 0.0, 1.0)).mul(0.14);
    const waveNorm = TSL.normalize(
      TSL.normalWorld.add(
        TSL.vec3(
          w1.mul(0.11).add(flowRipple.mul(flowVec.x)).mul(uWaterWaveAmp),
          0.0,
          w2.mul(0.10).add(flowRipple.mul(flowVec.y)).mul(uWaterWaveAmp)
        )
      )
    );
    const viewDir = TSL.normalize(TSL.cameraPosition.sub(wp));
    const fresnel = TSL.pow(TSL.float(1.0).sub(TSL.max(TSL.dot(waveNorm, viewDir), 0.0)), 3.2);
    const skyReflectCol = TSL.mix(uSkyHorizon, uSkyZenith, 0.25);

    // Subtle underwater caustic shimmer near shores and rippling sunlight glitter path
    const causticA = TSL.sin(wp.x.mul(3.4).add(TSL.time.mul(1.8))).mul(TSL.sin(wp.z.mul(3.4).sub(TSL.time.mul(1.4))));
    const causticB = TSL.cos(wp.x.mul(2.3).sub(wp.z.mul(2.7)).add(TSL.time.mul(1.3)));
    const causticGlow = TSL.pow(TSL.clamp(causticA.add(causticB).mul(0.35).add(0.45), 0.0, 1.0), 3.0)
      .mul(uDaylight).mul(0.18).mul(uWaterShimmerAmp);

    const reflectDir = TSL.reflect(viewDir.negate(), waveNorm);
    const sunSpec = TSL.pow(TSL.max(TSL.dot(reflectDir, uSunDir), 0.0), 84.0)
      .mul(uSkySunVisibility).mul(1.35).mul(uWaterShimmerAmp);

    const shallowTint = uWaterTint.mul(TSL.vertexColor().rgb).add(TSL.vec3(0.08, 0.24, 0.28).mul(causticGlow));
    const baseWaterColor = TSL.mix(
      shallowTint,
      skyReflectCol,
      TSL.clamp(fresnel.mul(0.72), 0.0, 0.90)
    ).add(uSunGlowColor.mul(sunSpec));

    // Shoreline & flowing stream/waterfall whitecaps
    const foamCell = TSL.floor(wp.mul(5.0));
    const foamGrain = TSL.fract(
      TSL.sin(TSL.dot(foamCell, TSL.vec3(12.9898, 78.233, 45.164))).mul(43758.5453)
    );
    const shoreWobble = TSL.sin(wp.x.mul(4.0).add(TSL.time.mul(2.1)))
      .mul(TSL.cos(wp.z.mul(4.0).sub(TSL.time.mul(1.8)))).mul(0.065);
    const contactRim = TSL.smoothstep(0.70, 0.90, shoreMask.add(shoreWobble));
    const surfWave = TSL.sin(TSL.time.mul(2.4).sub(shoreMask.mul(6.2)).add(wp.x.mul(1.15)).add(wp.z.mul(0.95)));
    const surfBand = TSL.smoothstep(0.40, 0.76, shoreMask.add(surfWave.mul(0.15)).sub(foamGrain.mul(0.24)));
    const flowStreak = TSL.smoothstep(0.56, 0.92, TSL.sin(flowPhase.add(foamGrain.mul(2.4))).mul(0.5).add(0.5))
      .mul(TSL.clamp(flowSpeed, 0.0, 1.0)).mul(0.55);
    const cascadeFoam = TSL.smoothstep(0.32, 0.88, TSL.sin(cascadePhase.add(wp.x.mul(5.0)).add(wp.z.mul(5.0))).mul(0.35).add(0.55).sub(foamGrain.mul(0.25)))
      .mul(cascadeMask).mul(0.75);
    const foamAmount = TSL.clamp(
      TSL.max(TSL.max(contactRim, surfBand.mul(0.84)), TSL.max(flowStreak, cascadeFoam)),
      0.0,
      0.96
    );

    waterMaterial.colorNode = TSL.mix(baseWaterColor, TSL.color(0xf4fbff), foamAmount);
    waterMaterial.opacityNode = TSL.clamp(uWaterOpacity.add(fresnel.mul(0.30)).add(foamAmount.mul(0.38)), 0.40, 0.96);
    waterMaterial.normalNode = waveNorm;
    waterMaterial.roughnessNode = TSL.clamp(TSL.mix(TSL.float(0.05).add(fresnel.mul(0.05)), TSL.float(0.58), foamAmount), 0.03, 0.70);
    waterMaterial.metalnessNode = TSL.float(0.08);
  }

  const oreGlowMaterial = new THREE.MeshBasicNodeMaterial({
    map: oreGlowAtlas,
    transparent: true,
    opacity: hasTSL ? 0.36 : 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    alphaTest: 0.025,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });

  const glassMaterial = new THREE.MeshStandardNodeMaterial({
    map: atlas,
    color: 0xbcecf5,
    transparent: true,
    opacity: 0.20,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.06,
    metalness: 0.02
  });
  const actorMaterial = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  const itemDropMaterial = new THREE.MeshBasicNodeMaterial({
    map: atlas, vertexColors: true, side: THREE.DoubleSide,
    alphaTest: 0.18, toneMapped: false
  });

  // Camera-attached first-person view model: both arms and both held items are
  // crisp 3D pixel-extruded or articulated WebGPU meshes using the game atlas.
  const viewModelRoot = new THREE.Group();
  camera.add(viewModelRoot);
  const SKIN_THEMES = {
    classic:    { skin:0xd6a078, skinDark:0xb8815b, shirt:0x3479b7, shirtDark:0x25598a, pants:0x303d57, hair:0x3a281d, eyes:0x2e6ba8, boots:0x28211c },
    forest:     { skin:0xb6845e, skinDark:0x936443, shirt:0x3d7343, shirtDark:0x2b532f, pants:0x2e402f, hair:0x2c2017, eyes:0x3f7a44, boots:0x2b2118 },
    ember:      { skin:0xd9a27d, skinDark:0xb57c58, shirt:0xb03c31, shirtDark:0x7d261e, pants:0x4b2f29, hair:0x3b1f15, eyes:0xc45628, boots:0x261d19 },
    ocean:      { skin:0xc69e7e, skinDark:0xa27b5e, shirt:0x2e68a8, shirtDark:0x1f4978, pants:0x273c63, hair:0x1f2b42, eyes:0x3aa0c8, boots:0x202630 },
    violet:     { skin:0xc8aacb, skinDark:0xa485a8, shirt:0x6d479e, shirtDark:0x4e3075, pants:0x3d3157, hair:0x2e203b, eyes:0x935be0, boots:0x261f2b },
    monochrome: { skin:0xbcbcbc, skinDark:0x959595, shirt:0x575b60, shirtDark:0x3c4044, pants:0x323539, hair:0x1e2023, eyes:0x78828c, boots:0x1d1e20 }
  };
  const heldSkinMaterial = new THREE.MeshStandardNodeMaterial({ color:0xd6a078, roughness:0.90 });
  const heldSleeveMaterial = new THREE.MeshStandardNodeMaterial({ color:0x3479b7, roughness:0.94 });
  const heldCuffMaterial = new THREE.MeshStandardNodeMaterial({ color:0x25598a, roughness:0.94 });
  const heldDarkMaterial = new THREE.MeshStandardNodeMaterial({ color:0x493323, roughness:0.86 });
  const heldMaterials = new Map();
  const itemMeshGeoCache = new Map();
  let atlasPixelData = null;
  let pbrPixelData = null;
  function getAtlasPixelBuffers() {
    if (!atlasPixelData) {
      const aCtx = atlasCanvas.getContext('2d', { willReadFrequently: true });
      if (aCtx) atlasPixelData = aCtx.getImageData(0, 0, atlasCanvas.width, atlasCanvas.height);
    }
    if (!pbrPixelData && pbrAtlasCanvas) {
      const pCtx = pbrAtlasCanvas.getContext('2d', { willReadFrequently: true });
      if (pCtx) pbrPixelData = pCtx.getImageData(0, 0, pbrAtlasCanvas.width, pbrAtlasCanvas.height);
    }
    return { atlasData: atlasPixelData, pbrData: pbrPixelData };
  }
  function heldTileUV(id) {
    const tile = Math.max(0, Math.min(286, Number(id) - 1));
    const col = tile % 8, row = Math.floor(tile / 8);
    const u0 = (col * 32 + 8.5) / 256, u1 = (col * 32 + 23.5) / 256;
    const v0 = 1 - (row * 32 + 23.5) / 1152, v1 = 1 - (row * 32 + 8.5) / 1152;
    return { u0, u1, v0, v1 };
  }
  const HELD_BLOCK_TILES = {
    1:   { top: 1,   side: 256, bottom: 2 },
    10:  { top: 257, side: 10,  bottom: 257 },
    17:  { top: 260, side: 17,  bottom: 9 },
    28:  { top: 28,  side: 268, bottom: 2 },
    31:  { top: 263, side: 31,  bottom: 263 },
    32:  { top: 258, side: 32,  bottom: 258 },
    34:  { top: 261, side: 34,  bottom: 261 },
    46:  { top: 264, side: 46,  bottom: 265 },
    65:  { top: 259, side: 65,  bottom: 259 },
    155: { top: 276, side: 155, bottom: 277 },
    171: { top: 171, side: 2,   bottom: 2 },
    172: { top: 172, side: 2,   bottom: 2 }
  };
  function heldMaterialFor(id, opts = {}) {
    const key = Math.max(1, Math.min(287, Number(id) || 1)) + (opts.emissive ? '|e' : '');
    if (heldMaterials.has(key)) return heldMaterials.get(key);
    const material = new THREE.MeshStandardNodeMaterial({
      map: atlas,
      roughness: opts.roughness !== undefined ? opts.roughness : 0.78,
      metalness: opts.metalness !== undefined ? opts.metalness : 0.04,
      emissive: opts.emissive || 0x000000,
      emissiveIntensity: opts.emissiveIntensity || 0
    });
    heldMaterials.set(key, material);
    return material;
  }
  function makeHeldCubeBlock(id, size, parent) {
    const geometry = new THREE.BoxGeometry(size, size, size);
    const faceSet = HELD_BLOCK_TILES[id];
    const uv = geometry.getAttribute('uv');
    const faceOrder = ['east', 'west', 'up', 'down', 'south', 'north'];
    for (let f = 0; f < 6; f++) {
      const fName = faceOrder[f];
      const tid = faceSet ? (fName === 'up' ? faceSet.top : fName === 'down' ? faceSet.bottom : faceSet.side) : id;
      const tile = heldTileUV(tid);
      for (let v = 0; v < 4; v++) {
        const idx = f * 4 + v;
        if (idx >= uv.count) break;
        const u = uv.getX(idx), w = uv.getY(idx);
        uv.setXY(idx, tile.u0 + (tile.u1 - tile.u0) * u, tile.v0 + (tile.v1 - tile.v0) * w);
      }
    }
    uv.needsUpdate = true;
    const mat = heldMaterialFor(id);
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  }
  function makeHeldBox(id, size, position, parent, rotation = [0, 0, 0], material = null) {
    const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
    if (id > 0) {
      const uv = geometry.getAttribute('uv'), tile = heldTileUV(id);
      for (let n = 0; n < uv.count; n++) {
        const u = uv.getX(n), v = uv.getY(n);
        uv.setXY(n, tile.u0 + (tile.u1 - tile.u0) * u, tile.v0 + (tile.v1 - tile.v0) * v);
      }
      uv.needsUpdate = true;
    }
    const mesh = new THREE.Mesh(geometry, material || (id > 0 ? heldMaterialFor(id) : heldDarkMaterial));
    mesh.position.set(position[0], position[1], position[2]);
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  }
  // Build crisp 3D pixel-extruded voxel geometry directly from a 16x16 atlas tile.
  function getPixelExtrudedGeometry(id) {
    const tileId = Math.max(1, Math.min(287, Number(id) || 1));
    if (itemMeshGeoCache.has(tileId)) return itemMeshGeoCache.get(tileId);
    const { atlasData, pbrData } = getAtlasPixelBuffers();
    if (!atlasData) return null;
    const col = (tileId - 1) % 8, row = Math.floor((tileId - 1) / 8);
    const ox = col * 32 + 8, oy = row * 32 + 8;
    const width = atlasData.width, data = atlasData.data;
    const pData = pbrData ? pbrData.data : null;
    const opaque = new Uint8Array(256);
    const rArr = new Float32Array(256), gArr = new Float32Array(256), bArr = new Float32Array(256);
    let hasPixels = false, rSum = 0, mSum = 0, eSum = 0, count = 0;
    for (let py = 0; py < 16; py++) {
      for (let px = 0; px < 16; px++) {
        const idx = ((oy + py) * width + (ox + px)) * 4;
        const a = data[idx + 3];
        if (a >= 90) {
          const i = py * 16 + px;
          opaque[i] = 1;
          rArr[i] = Math.pow(data[idx] / 255, 2.0);
          gArr[i] = Math.pow(data[idx + 1] / 255, 2.0);
          bArr[i] = Math.pow(data[idx + 2] / 255, 2.0);
          hasPixels = true;
          if (pData) {
            rSum += pData[idx] / 255;
            mSum += pData[idx + 1] / 255;
            eSum += pData[idx + 2] / 255;
            count++;
          }
        }
      }
    }
    if (!hasPixels) return null;
    const positions = [], normals = [], colors = [];
    const pxSize = 1 / 16;
    const halfD = pxSize * 0.55;
    const pushQuad = (v0, v1, v2, v3, n, cr, cg, cb) => {
      const verts = [v0, v1, v2, v0, v2, v3];
      for (const v of verts) {
        positions.push(v[0], v[1], v[2]);
        normals.push(n[0], n[1], n[2]);
        colors.push(cr, cg, cb);
      }
    };
    const isSolid = (x, y) => x >= 0 && x < 16 && y >= 0 && y < 16 && opaque[y * 16 + x] === 1;
    for (let py = 0; py < 16; py++) {
      for (let px = 0; px < 16; px++) {
        const i = py * 16 + px;
        if (!opaque[i]) continue;
        const x0 = (px - 8) * pxSize, x1 = x0 + pxSize;
        const y1 = (8 - py) * pxSize, y0 = y1 - pxSize;
        const cr = rArr[i], cg = gArr[i], cb = bArr[i];
        // Front (+Z) & Back (-Z)
        pushQuad([x0, y0, halfD], [x1, y0, halfD], [x1, y1, halfD], [x0, y1, halfD], [0, 0, 1], cr, cg, cb);
        pushQuad([x1, y0, -halfD], [x0, y0, -halfD], [x0, y1, -halfD], [x1, y1, -halfD], [0, 0, -1], cr * 0.88, cg * 0.88, cb * 0.88);
        // Perimeter extruded edges where neighbor pixel is transparent
        if (!isSolid(px + 1, py)) {
          pushQuad([x1, y0, halfD], [x1, y0, -halfD], [x1, y1, -halfD], [x1, y1, halfD], [1, 0, 0], cr * 0.78, cg * 0.78, cb * 0.78);
        }
        if (!isSolid(px - 1, py)) {
          pushQuad([x0, y0, -halfD], [x0, y0, halfD], [x0, y1, halfD], [x0, y1, -halfD], [-1, 0, 0], cr * 0.74, cg * 0.74, cb * 0.74);
        }
        if (!isSolid(px, py - 1)) {
          pushQuad([x0, y1, halfD], [x1, y1, halfD], [x1, y1, -halfD], [x0, y1, -halfD], [0, 1, 0], Math.min(1, cr * 1.05), Math.min(1, cg * 1.05), Math.min(1, cb * 1.05));
        }
        if (!isSolid(px, py + 1)) {
          pushQuad([x0, y0, -halfD], [x1, y0, -halfD], [x1, y0, halfD], [x0, y0, halfD], [0, -1, 0], cr * 0.65, cg * 0.65, cb * 0.65);
        }
      }
    }
    const geo = new CORE.BufferGeometry();
    geo.setAttribute('position', new CORE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new CORE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new CORE.Float32BufferAttribute(colors, 3));
    const entry = {
      geo,
      roughness: count ? Math.max(0.14, Math.min(0.95, rSum / count)) : 0.68,
      metalness: count ? Math.max(0.0, Math.min(0.92, mSum / count)) : 0.08,
      emissive: count ? Math.max(0.0, Math.min(0.8, eSum / count)) : 0.0
    };
    itemMeshGeoCache.set(tileId, entry);
    return entry;
  }
  const extrudedItemMaterials = new Map();
  function buildPixelExtrudedMesh(id, scale = 0.42, rot = [0, 0, 0], pos = [0, 0, 0]) {
    const entry = getPixelExtrudedGeometry(id);
    if (!entry) return null;
    const key = Math.round(entry.roughness * 10) + '|' + Math.round(entry.metalness * 10);
    if (!extrudedItemMaterials.has(key)) {
      extrudedItemMaterials.set(key, new THREE.MeshStandardNodeMaterial({
        vertexColors: true,
        roughness: entry.roughness,
        metalness: entry.metalness
      }));
    }
    const mesh = new THREE.Mesh(entry.geo, extrudedItemMaterials.get(key));
    mesh.scale.setScalar(scale);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }
  function makeHeldHand(side) {
    const arm = new THREE.Group(), sign = side === 'left' ? -1 : 1;
    viewModelRoot.add(arm);
    makeHeldBox(0, [.17, .34, .18], [sign * .39, -.46, -.30], arm, [0, 0, sign * -.09], heldSleeveMaterial);
    makeHeldBox(0, [.175, .06, .185], [sign * .39, -.28, -.35], arm, [0, 0, sign * -.04], heldCuffMaterial);
    makeHeldBox(0, [.16, .18, .17], [sign * .39, -.21, -.43], arm, [0, 0, 0], heldSkinMaterial);
    return arm;
  }

  // Procedural crisp 64x64 pixel-art skins per theme (zero external SVG/JSON 404s).
  const playerSkinTextures = new Map();
  function getProceduralPlayerSkinTexture(skinName = 'classic') {
    const key = SKIN_THEMES[skinName] ? skinName : 'classic';
    if (playerSkinTextures.has(key)) return playerSkinTextures.get(key);
    const pal = SKIN_THEMES[key];
    const hexStr = n => '#' + n.toString(16).padStart(6, '0');
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };
    // Head skin base (x:0..31, y:0..15)
    fill(0, 0, 32, 16, hexStr(pal.skin));
    // Subtle cheek/ear depth & hair top/back
    fill(8, 0, 8, 8, hexStr(pal.hair));
    fill(0, 8, 8, 3, hexStr(pal.hair));
    fill(16, 8, 16, 4, hexStr(pal.hair));
    fill(8, 8, 8, 2, hexStr(pal.hair));
    fill(9, 10, 1, 1, hexStr(pal.hair));
    fill(14, 10, 1, 1, hexStr(pal.hair));
    // Eyes & sclera & brow
    fill(9, 11, 2, 1, '#ffffff'); fill(10, 11, 1, 1, hexStr(pal.eyes));
    fill(13, 11, 2, 1, '#ffffff'); fill(13, 11, 1, 1, hexStr(pal.eyes));
    fill(11, 12, 2, 1, hexStr(pal.skinDark));
    fill(10, 14, 4, 1, hexStr(pal.skinDark));
    // Shirt / Torso (x:0..31, y:16..31)
    fill(0, 16, 32, 16, hexStr(pal.shirt));
    fill(10, 16, 4, 2, hexStr(pal.skin));
    fill(8, 20, 8, 1, hexStr(pal.shirtDark));
    fill(9, 22, 6, 6, hexStr(pal.shirtDark));
    // Belt & gold buckle
    fill(0, 29, 32, 2, '#2b2019');
    fill(11, 29, 2, 2, '#e3ba44');
    // Sleeves + Hands (x:32..47, y:16..31)
    fill(32, 16, 16, 11, hexStr(pal.shirt));
    fill(32, 25, 16, 2, hexStr(pal.shirtDark));
    fill(32, 27, 16, 5, hexStr(pal.skin));
    // Pants + Boots (x:0..31, y:32..47)
    fill(0, 32, 32, 12, hexStr(pal.pants));
    fill(4, 34, 4, 2, '#222836');
    fill(0, 44, 32, 4, hexStr(pal.boots));
    fill(0, 47, 32, 1, '#151210');

    const tex = new CORE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    playerSkinTextures.set(key, tex);
    return tex;
  }

  const playerActorLayers = new Map();
  // Create a box part inside a pivot aligned in Minecraft-style player units (1 unit = 1/16 block) facing -Z.
  function makeRigPart(parent, pivotPos, size, offset, material, uvRect = null) {
    const pivot = new THREE.Group();
    pivot.position.set(pivotPos[0], pivotPos[1], pivotPos[2]);
    const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
    if (uvRect) {
      const uv = geometry.getAttribute('uv');
      const [u0, v0, u1, v1] = uvRect;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        uv.setXY(i, (u0 + u * (u1 - u0)) / 64, 1 - (v0 + (1 - v) * (v1 - v0)) / 64);
      }
      uv.needsUpdate = true;
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(offset[0], offset[1], offset[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pivot.add(mesh);
    parent.add(pivot);
    return { pivot, mesh };
  }
  function createBlockbenchPlayerActor(actor) {
    const group = new THREE.Group();
    const skinKey = String(actor.skin || 'classic');
    const pal = SKIN_THEMES[skinKey] || SKIN_THEMES.classic;
    const skinTex = getProceduralPlayerSkinTexture(skinKey);
    const hasCustomColors = Array.isArray(actor.skinColor) || Array.isArray(actor.shirtColor);
    const matColor = (value, fallback) => Array.isArray(value)
      ? new THREE.Color(Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0)
      : fallback;

    const skinMat = new THREE.MeshStandardNodeMaterial({
      map: skinTex,
      color: hasCustomColors ? matColor(actor.skinColor, 0xffffff) : 0xffffff,
      roughness: 0.92, metalness: 0
    });
    const faceMat = new THREE.MeshStandardNodeMaterial({
      map: skinTex,
      color: 0xffffff,
      roughness: 0.92, metalness: 0
    });
    const shirtMat = new THREE.MeshStandardNodeMaterial({
      map: skinTex,
      color: hasCustomColors ? matColor(actor.shirtColor, 0xffffff) : 0xffffff,
      roughness: 0.94, metalness: 0
    });
    const pantsMat = new THREE.MeshStandardNodeMaterial({
      map: skinTex,
      color: hasCustomColors ? matColor(actor.pantsColor, 0xffffff) : 0xffffff,
      roughness: 0.96, metalness: 0
    });
    const hairMat = new THREE.MeshStandardNodeMaterial({ color: pal.hair, roughness: 0.95 });
    const eyeWhiteMat = new THREE.MeshStandardNodeMaterial({ color: 0xf6f8fa, roughness: 0.65 });
    const irisMat = new THREE.MeshStandardNodeMaterial({ color: pal.eyes, roughness: 0.55 });
    const bootMat = new THREE.MeshStandardNodeMaterial({ color: pal.boots, roughness: 0.92 });
    const beltMat = new THREE.MeshStandardNodeMaterial({ color: 0x2d2119, roughness: 0.85 });
    const buckleMat = new THREE.MeshStandardNodeMaterial({ color: 0xe6bf46, roughness: 0.28, metalness: 0.86 });
    const wingMat = new THREE.MeshStandardNodeMaterial({ color: 0xdfd8c8, roughness: 0.72, metalness: 0.08 });
    const wingTrimMat = new THREE.MeshStandardNodeMaterial({ color: 0x6f4d30, roughness: 0.85 });

    // Local -Z is forward! Body parts in proportional 1.8m humanoid scale:
    const bodyPivot = new THREE.Group();
    group.add(bodyPivot);

    const torsoP = makeRigPart(bodyPivot, [0, 0.72, 0], [0.48, 0.70, 0.25], [0, 0.35, 0], shirtMat, [8, 20, 16, 29]);
    const torso = torsoP.pivot;
    // Collar + belt + gold buckle on front (-Z)
    const collarP = makeRigPart(torso, [0, 0.675, 0], [0.24, 0.07, 0.265], [0, 0, 0], skinMat, [0, 0, 32, 16]);
    const collar = collarP.pivot;
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.09, 0.27), beltMat);
    belt.position.set(0, 0.06, 0); torso.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.095, 0.04), buckleMat);
    buckle.position.set(0, 0.06, -0.13); torso.add(buckle);

    // Head anchored at top of torso (neck y=1.42 in local rig -> y=0.70 above torso pivot)
    const headP = makeRigPart(torso, [0, 0.70, 0], [0.46, 0.46, 0.46], [0, 0.23, 0], faceMat, [8, 8, 16, 16]);
    const head = headP.pivot;
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.14, 0.49), hairMat);
    hairTop.position.set(0, 0.41, 0.01); head.add(hairTop);
    const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.34, 0.14), hairMat);
    hairBack.position.set(0, 0.25, 0.185); head.add(hairBack);
    // Expressive eyes on -Z face
    for (const side of [-1, 1]) {
      const ew = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.055, 0.025), eyeWhiteMat);
      ew.position.set(side * 0.105, 0.20, -0.225); head.add(ew);
      const ir = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.055, 0.03), irisMat);
      ir.position.set(side * 0.09, 0.20, -0.228); head.add(ir);
      const br = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.03, 0.025), hairMat);
      br.position.set(side * 0.105, 0.26, -0.226); head.add(br);
    }

    // Left Arm (-X) & Right Arm (+X) attached to torso shoulders
    const leftArmP = makeRigPart(torso, [-0.34, 0.65, 0], [0.19, 0.42, 0.20], [0, -0.21, 0], shirtMat, [34, 18, 40, 26]);
    const rightArmP = makeRigPart(torso, [0.34, 0.65, 0], [0.19, 0.42, 0.20], [0, -0.21, 0], shirtMat, [34, 18, 40, 26]);
    const leftArm = leftArmP.pivot, rightArm = rightArmP.pivot;
    for (const arm of [leftArm, rightArm]) {
      const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.25, 0.19), skinMat);
      // Remap UVs into the hands skin region (x:32..47, y:27..31) of the 64x64 texture
      {
        const uv = forearm.geometry.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) {
          const u = uv.getX(i), v = uv.getY(i);
          uv.setXY(i, (32 + u * 16) / 64, 1 - (27 + (1 - v) * 4) / 64);
        }
        uv.needsUpdate = true;
      }
      forearm.position.set(0, -0.53, 0); forearm.castShadow = true; arm.add(forearm);
    }

    // Left Leg (-X) & Right Leg (+X) anchored at hips
    const leftLegP = makeRigPart(bodyPivot, [-0.125, 0.72, 0], [0.22, 0.56, 0.23], [0, -0.28, 0], pantsMat, [4, 34, 10, 44]);
    const rightLegP = makeRigPart(bodyPivot, [0.125, 0.72, 0], [0.22, 0.56, 0.23], [0, -0.28, 0], pantsMat, [4, 34, 10, 44]);
    const leftLeg = leftLegP.pivot, rightLeg = rightLegP.pivot;
    for (const leg of [leftLeg, rightLeg]) {
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.235, 0.17, 0.25), bootMat);
      boot.position.set(0, -0.635, -0.008); boot.castShadow = true; leg.add(boot);
    }

    // Optional back Glider Wings attached to torso (+Z back)
    let wingLeft = null, wingRight = null;
    if (actor.hasGlider) {
      wingLeft = new THREE.Group(); wingLeft.position.set(-0.08, 0.60, 0.14);
      wingRight = new THREE.Group(); wingRight.position.set(0.08, 0.60, 0.14);
      for (const [sign, wp] of [[-1, wingLeft], [1, wingRight]]) {
        const sail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.74, 0.03), wingMat);
        sail.position.set(sign * 0.14, -0.34, 0.03);
        const spar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.76, 0.045), wingTrimMat);
        spar.position.set(sign * 0.02, -0.34, 0.03);
        wp.add(sail, spar);
        torso.add(wp);
      }
    }

    const attachHeldItem = (arm, itemId, materialName, isBlock, sideSign) => {
      const id = Number(itemId) || 0;
      if (!id) return null;
      const heldRoot = new THREE.Group();
      const itemModel = buildHeldItem(id, heldRoot, materialName, !!isBlock, { thirdPerson: true });
      if (itemModel) {
        heldRoot.position.set(sideSign * 0.02, -0.62, -0.14);
        heldRoot.scale.setScalar(0.92);
        heldRoot.rotation.set(-0.32, 0, 0);
        arm.add(heldRoot);
      }
      return heldRoot;
    };
    const rightHeld = attachHeldItem(rightArm, actor.held, actor.mainMaterial, actor.mainIsBlock, 1);
    const leftHeld = attachHeldItem(leftArm, actor.offhand, actor.offhandMaterial, actor.offhandIsBlock, -1);

    group.userData.rig = { bodyPivot, torso, head, leftArm, rightArm, leftLeg, rightLeg, wingLeft, wingRight, rightHeld, leftHeld };
    group.userData.materials = [skinMat, faceMat, shirtMat, pantsMat, hairMat, eyeWhiteMat, irisMat, bootMat, beltMat, buckleMat, wingMat, wingTrimMat];
    group.userData.skinKey = skinKey;
    return group;
  }
  function setPlayerActorLayer(layerName, actors = []) {
    const current = playerActorLayers.get(layerName) || new Map();
    const active = new Set();
    for (const actor of actors) {
      const key = String(actor.id);
      active.add(key);
      let group = current.get(key);
      const skinKey = String(actor.skin || 'classic');
      const modelKey = [
        skinKey, JSON.stringify(actor.skinColor || null), JSON.stringify(actor.shirtColor || null),
        actor.held || 0, actor.offhand || 0, actor.mainMaterial || '', actor.offhandMaterial || '',
        actor.hasGlider ? 1 : 0
      ].join('|');
      if (!group || group.userData.modelKey !== modelKey) {
        if (group) {
          scene.remove(group);
          group.traverse(object => { if (object.geometry) object.geometry.dispose(); });
          for (const material of group.userData.materials || []) material.dispose();
        }
        group = createBlockbenchPlayerActor(actor);
        group.userData.modelKey = modelKey;
        current.set(key, group);
        scene.add(group);
      }
      const crouch = Math.max(0, Math.min(1, Number(actor.crouch) || 0));
      const jump = Math.max(-1, Math.min(1, Number(actor.jump) || 0));
      const gliding = !!actor.gliding;
      const swimming = !!actor.swimming;
      const shielding = !!actor.shielding;
      const bowCharge = Math.max(0, Math.min(1, Number(actor.bowCharge) || 0));
      const pitch = Math.max(-1.45, Math.min(1.45, Number(actor.pitch) || 0));

      group.position.set(Number(actor.x) || 0, (Number(actor.y) || 0) + (Number(actor.bob) || 0), Number(actor.z) || 0);
      // Rig faces local -Z; Three.js rotation.y = -yaw aligns -Z with [sin(yaw), 0, -cos(yaw)].
      group.rotation.y = -(Number(actor.yaw) || 0);

      const rig = group.userData.rig;
      const stride = Number(actor.stride) || 0;
      const armSwing = Number(actor.armSwing) || 0;
      const bodyLean = Number(actor.bodyLean) || 0;
      const actionSwing = Number(actor.actionSwing) || 0;
      const animNow = performance.now();
      const lastAnim = Number(group.userData.lastAnimUpdate) || 0;
      const animDt = lastAnim ? Math.max(0, Math.min(0.05, (animNow - lastAnim) * 0.001)) : 1;
      const animBlend = lastAnim ? 1 - Math.exp(-animDt * 18) : 1;
      const lerpAngle = (cur, target) => cur + (target - cur) * animBlend;

      let bodyY = -crouch * 0.14;
      let bodyRotX = 0;
      let torsoRotX = -bodyLean - crouch * 0.34 - Math.max(0, jump) * 0.05;
      let headPitch = pitch * 0.85 - torsoRotX * 0.7;
      let lLegX = stride * 1.65 - crouch * 0.25 + (jump > 0.15 ? 0.32 : jump < -0.2 ? -0.25 : 0);
      let rLegX = -stride * 1.65 - crouch * 0.25 + (jump > 0.15 ? -0.25 : jump < -0.2 ? 0.32 : 0);
      let lArmX = armSwing * 1.65 + (jump > 0.2 ? 0.42 : 0) + Math.sin(animNow * 0.0024) * 0.04;
      let rArmX = -armSwing * 1.65 + actionSwing * 1.25 + (jump > 0.2 ? 0.42 : 0) - Math.sin(animNow * 0.0024) * 0.04;
      let lArmZ = -0.06 - crouch * 0.06;
      let rArmZ = 0.06 + crouch * 0.06;
      let rArmY = 0;
      let lArmY = 0;

      if (gliding) {
        bodyY = 0.38;
        bodyRotX = -1.12 + pitch * 0.25;
        torsoRotX = 0;
        headPitch = 0.65;
        lLegX = -0.18 + Math.sin(animNow * 0.008) * 0.05;
        rLegX = -0.22 - Math.sin(animNow * 0.008) * 0.05;
        lArmX = -0.55; rArmX = -0.55;
        lArmZ = -0.35; rArmZ = 0.35;
      } else if (swimming) {
        const stroke = animNow * 0.009;
        bodyY = 0.42;
        bodyRotX = -0.95;
        torsoRotX = 0;
        headPitch = 0.68;
        lLegX = Math.sin(stroke * 1.8) * 0.55;
        rLegX = -Math.sin(stroke * 1.8) * 0.55;
        lArmX = 0.9 + Math.sin(stroke) * 0.95;
        rArmX = 0.9 + Math.cos(stroke) * 0.95;
        lArmZ = -0.35; rArmZ = 0.35;
      }
      if (bowCharge > 0) {
        rArmX = 1.48 + pitch * 0.85;
        rArmY = -0.15;
        lArmX = 1.45 + pitch * 0.85;
        lArmY = 0.48 + bowCharge * 0.14;
      } else if (shielding) {
        if (Number(actor.offhand) === 192) {
          lArmX = 0.95; lArmY = -0.45; lArmZ = 0.18;
        } else {
          rArmX = 0.95; rArmY = 0.45; rArmZ = -0.18;
        }
      }

      rig.bodyPivot.position.y = lerpAngle(rig.bodyPivot.position.y, bodyY);
      rig.bodyPivot.rotation.x = lerpAngle(rig.bodyPivot.rotation.x, bodyRotX);
      rig.torso.rotation.x = lerpAngle(rig.torso.rotation.x, torsoRotX);
      rig.head.rotation.x = lerpAngle(rig.head.rotation.x, headPitch);
      rig.leftLeg.rotation.x = lerpAngle(rig.leftLeg.rotation.x, lLegX);
      rig.rightLeg.rotation.x = lerpAngle(rig.rightLeg.rotation.x, rLegX);
      rig.leftArm.rotation.x = lerpAngle(rig.leftArm.rotation.x, lArmX);
      rig.rightArm.rotation.x = lerpAngle(rig.rightArm.rotation.x, rArmX);
      rig.leftArm.rotation.z = lerpAngle(rig.leftArm.rotation.z, lArmZ);
      rig.rightArm.rotation.z = lerpAngle(rig.rightArm.rotation.z, rArmZ);
      rig.leftArm.rotation.y = lerpAngle(rig.leftArm.rotation.y, lArmY);
      rig.rightArm.rotation.y = lerpAngle(rig.rightArm.rotation.y, rArmY);
      if (rig.wingLeft && rig.wingRight) {
        const wSpread = gliding ? 0.98 + Math.sin(animNow * 0.008) * 0.06 : 0.12 + Math.abs(stride) * 0.08;
        const wTilt = gliding ? 0.32 : 0.08;
        rig.wingLeft.rotation.z = lerpAngle(rig.wingLeft.rotation.z, -wSpread);
        rig.wingRight.rotation.z = lerpAngle(rig.wingRight.rotation.z, wSpread);
        rig.wingLeft.rotation.x = lerpAngle(rig.wingLeft.rotation.x, wTilt);
        rig.wingRight.rotation.x = lerpAngle(rig.wingRight.rotation.x, wTilt);
      }
      rig.torso.scale.y = 1 + Math.sin(animNow * 0.0022) * 0.006;
      group.userData.lastAnimUpdate = animNow;
    }
    for (const [key, group] of current) if (!active.has(key)) {
      scene.remove(group);
      group.traverse(object => { if (object.geometry) object.geometry.dispose(); });
      for (const material of group.userData.materials || []) material.dispose();
      current.delete(key);
    }
    playerActorLayers.set(layerName, current);
  }
  const mainHand = makeHeldHand('right');
  const offHand = makeHeldHand('left');
  let mainHeldGroup = null, offHeldGroup = null;
  function clearHeldGroup(group) {
    if (!group) return;
    group.traverse(object => {
      if (object.geometry && !object.userData.sharedGeo) object.geometry.dispose();
    });
    for (const mat of group.userData.disposableMaterials || []) mat.dispose();
    if (group.parent) group.parent.remove(group);
  }
  function buildHeldItem(id, parent, materialOverride = '', isBlock = false, opts = {}) {
    if (!id) return null;
    const group = new THREE.Group();
    parent.add(group);
    const tool = (id >= 19 && id <= 21) || (id >= 25 && id <= 27) || (id >= 58 && id <= 63) || (id >= 146 && id <= 149) || (id >= 183 && id <= 185);

    // 1. Custom 3D Torch with multi-layer flickering flames
    if (id === 12) {
      const shaftMat = new THREE.MeshStandardNodeMaterial({ map: atlas, roughness: 0.86, metalness: 0.04 });
      const ironMat = new THREE.MeshStandardNodeMaterial({ map: atlas, roughness: 0.32, metalness: 0.88 });
      const emberMat = new THREE.MeshStandardNodeMaterial({ map: atlas, roughness: 0.55, metalness: 0.05, emissive: 0xff5a12, emissiveIntensity: 1.15 });
      const outerFlameMat = new THREE.MeshBasicNodeMaterial({ color: 0xff7b1c, transparent: true, opacity: 0.74, toneMapped: false });
      const midFlameMat = new THREE.MeshBasicNodeMaterial({ color: 0xffc23b, transparent: true, opacity: 0.92, toneMapped: false });
      const coreFlameMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff6b8, toneMapped: false });
      group.userData.disposableMaterials = [shaftMat, ironMat, emberMat, outerFlameMat, midFlameMat, coreFlameMat];
      makeHeldBox(103, [.046, .030, .046], [0, -.224, 0], group, [0, 0, 0], ironMat);
      makeHeldBox(168, [.036, .270, .036], [0, -.075, 0], group, [0, 0, 0], shaftMat);
      makeHeldBox(103, [.058, .030, .058], [0, .066, 0], group, [0, 0, 0], ironMat);
      makeHeldBox(169, [.046, .042, .046], [0, .096, 0], group, [0, 0, 0], emberMat);
      const outerFlame = makeHeldBox(0, [.058, .082, .058], [0, .145, 0], group, [0, .38, 0], outerFlameMat);
      const midFlame = makeHeldBox(0, [.040, .066, .040], [0, .142, 0], group, [0, -.32, 0], midFlameMat);
      const coreFlame = makeHeldBox(0, [.024, .044, .024], [0, .135, 0], group, [0, 0, 0], coreFlameMat);
      group.userData.torchFlames = { outerFlame, midFlame, coreFlame };
      group.scale.setScalar(0.86);
      return group;
    }

    // 2. Articulated 3D Bow with animated bowstring and drawn arrow
    if (id === 190) {
      const woodMat = new THREE.MeshStandardNodeMaterial({ color: 0x7c4e26, roughness: 0.78 });
      const darkWoodMat = new THREE.MeshStandardNodeMaterial({ color: 0x4b2e16, roughness: 0.84 });
      const strMat = new THREE.MeshBasicNodeMaterial({ color: 0xebe8dc });
      const shaftMat = new THREE.MeshStandardNodeMaterial({ color: 0x9e7b4f, roughness: 0.82 });
      const tipMat = new THREE.MeshStandardNodeMaterial({ color: 0x7b8692, roughness: 0.35, metalness: 0.85 });
      const fletchMat = new THREE.MeshStandardNodeMaterial({ color: 0xf0eff5, roughness: 0.9 });
      group.userData.disposableMaterials = [woodMat, darkWoodMat, strMat, shaftMat, tipMat, fletchMat];

      makeHeldBox(0, [.036, .13, .042], [0, 0, 0], group, [0, 0, 0], darkWoodMat);
      makeHeldBox(0, [.030, .14, .036], [0, .12, .025], group, [-.32, 0, 0], woodMat);
      makeHeldBox(0, [.024, .12, .030], [0, .23, .072], group, [-.68, 0, 0], woodMat);
      makeHeldBox(0, [.030, .14, .036], [0, -.12, .025], group, [.32, 0, 0], woodMat);
      makeHeldBox(0, [.024, .12, .030], [0, -.23, .072], group, [.68, 0, 0], woodMat);

      const topStrPivot = new THREE.Group(); topStrPivot.position.set(0, .275, .105);
      const botStrPivot = new THREE.Group(); botStrPivot.position.set(0, -.275, .105);
      const topStr = new THREE.Mesh(new THREE.BoxGeometry(.009, .28, .009), strMat);
      topStr.position.set(0, -.14, 0); topStrPivot.add(topStr);
      const botStr = new THREE.Mesh(new THREE.BoxGeometry(.009, .28, .009), strMat);
      botStr.position.set(0, .14, 0); botStrPivot.add(botStr);
      group.add(topStrPivot, botStrPivot);

      const arrowGroup = new THREE.Group();
      const arrowShaft = new THREE.Mesh(new THREE.BoxGeometry(.016, .016, .42), shaftMat);
      arrowShaft.position.set(0, 0, -.06);
      const arrowHead = new THREE.Mesh(new THREE.BoxGeometry(.032, .032, .06), tipMat);
      arrowHead.position.set(0, 0, -.28); arrowHead.rotation.z = Math.PI / 4;
      const arrowFletch = new THREE.Mesh(new THREE.BoxGeometry(.045, .045, .06), fletchMat);
      arrowFletch.position.set(0, 0, .13);
      arrowGroup.add(arrowShaft, arrowHead, arrowFletch);
      arrowGroup.visible = false;
      group.add(arrowGroup);

      group.userData.bowParts = { topStrPivot, botStrPivot, arrowGroup };
      return group;
    }

    // 3. Detailed 3D Heater Shield with plank grain, iron rim, central boss & strap
    if (id === 192) {
      const oakMat = new THREE.MeshStandardNodeMaterial({ color: 0x9b6838, roughness: 0.80 });
      const oakDarkMat = new THREE.MeshStandardNodeMaterial({ color: 0x7a4e26, roughness: 0.84 });
      const rimMat = new THREE.MeshStandardNodeMaterial({ color: 0x9aa6b2, roughness: 0.28, metalness: 0.88 });
      const bossMat = new THREE.MeshStandardNodeMaterial({ color: 0xc8d2dc, roughness: 0.22, metalness: 0.92 });
      group.userData.disposableMaterials = [oakMat, oakDarkMat, rimMat, bossMat];
      makeHeldBox(0, [.30, .44, .032], [0, 0, 0], group, [0, 0, 0], oakMat);
      makeHeldBox(0, [.26, .025, .036], [0, .10, 0], group, [0, 0, 0], oakDarkMat);
      makeHeldBox(0, [.26, .025, .036], [0, -.10, 0], group, [0, 0, 0], oakDarkMat);
      makeHeldBox(0, [.32, .038, .042], [0, .225, 0], group, [0, 0, 0], rimMat);
      makeHeldBox(0, [.32, .038, .042], [0, -.225, 0], group, [0, 0, 0], rimMat);
      makeHeldBox(0, [.038, .44, .042], [-.15, 0, 0], group, [0, 0, 0], rimMat);
      makeHeldBox(0, [.038, .44, .042], [.15, 0, 0], group, [0, 0, 0], rimMat);
      makeHeldBox(0, [.085, .11, .048], [0, .02, -.016], group, [0, 0, 0], bossMat);
      makeHeldBox(0, [.055, .14, .05], [0, 0, .042], group, [0, 0, 0], heldDarkMaterial);
      return group;
    }

    // 4. 3D Copper & Amethyst Spyglass
    if (id === 153) {
      const copperMat = new THREE.MeshStandardNodeMaterial({ color: 0xc26e37, roughness: 0.24, metalness: 0.90 });
      const brassMat = new THREE.MeshStandardNodeMaterial({ color: 0xe3b154, roughness: 0.22, metalness: 0.92 });
      const lensMat = new THREE.MeshStandardNodeMaterial({ color: 0xb788ff, roughness: 0.08, metalness: 0.25, emissive: 0x622bc9, emissiveIntensity: 0.45 });
      group.userData.disposableMaterials = [copperMat, brassMat, lensMat];
      makeHeldBox(0, [.055, .16, .055], [0, -.08, 0], group, [0, 0, 0], copperMat);
      makeHeldBox(0, [.068, .12, .068], [0, .05, 0], group, [0, 0, 0], copperMat);
      makeHeldBox(0, [.080, .045, .080], [0, .13, 0], group, [0, 0, 0], brassMat);
      makeHeldBox(0, [.062, .016, .062], [0, .155, 0], group, [0, 0, 0], lensMat);
      return group;
    }

    // 5. 3D Lantern / Soul Lantern
    if (id === 102 || id === 124) {
      const ironMat = new THREE.MeshStandardNodeMaterial({ color: 0x454c54, roughness: 0.36, metalness: 0.85 });
      const glowMat = new THREE.MeshStandardNodeMaterial({
        color: id === 102 ? 0x9ef0dd : 0xffcf5e,
        emissive: id === 102 ? 0x52d6bd : 0xff9a24,
        emissiveIntensity: 1.0,
        roughness: 0.22
      });
      group.userData.disposableMaterials = [ironMat, glowMat];
      makeHeldBox(0, [.12, .025, .12], [0, -.09, 0], group, [0, 0, 0], ironMat);
      makeHeldBox(0, [.10, .14, .10], [0, -.01, 0], group, [0, 0, 0], glowMat);
      makeHeldBox(0, [.13, .03, .13], [0, .075, 0], group, [0, 0, 0], ironMat);
      makeHeldBox(0, [.09, .035, .09], [0, .105, 0], group, [0, 0, 0], ironMat);
      makeHeldBox(0, [.02, .06, .09], [0, .14, 0], group, [0, 0, 0], ironMat);
      return group;
    }

    // 6. Solid placeable cubes use multi-face block UVs
    if (isBlock && id !== 154) {
      makeHeldCubeBlock(id, .24, group);
      group.rotation.set(.26, .58, 0);
      return group;
    }

    // 7. Crisp 3D pixel-extruded voxel mesh generated from the 16x16 item pixel art!
    const isDiagonalHeld = tool || id === 18 || id === 191 || id === 152 || id === 187 || id === 193;
    const scale = tool ? 0.52 : id === 160 ? 0.44 : 0.40;
    const rot = isDiagonalHeld ? [0, Math.PI * 0.46, 0.22] : [0.12, 0.42, 0];
    const voxelMesh = buildPixelExtrudedMesh(id, scale, rot, [0, tool ? 0.06 : 0.01, 0]);
    if (voxelMesh) {
      voxelMesh.userData.sharedGeo = true;
      group.add(voxelMesh);
      return group;
    }

    // Fallback (only if tile was completely blank)
    makeHeldBox(id, [.20, .20, .04], [0, 0, 0], group, [.22, .48, 0]);
    return group;
  }
  function updateViewModel(frame) {
    const held = frame.heldItems || {};
    viewModelRoot.visible = held.firstPerson !== false;
    if (!viewModelRoot.visible) return;
    const skinTheme = SKIN_THEMES[String(held.skin || 'classic')] || SKIN_THEMES.classic;
    heldSkinMaterial.color.setHex(skinTheme.skin);
    heldSleeveMaterial.color.setHex(skinTheme.shirt);
    heldCuffMaterial.color.setHex(skinTheme.shirtDark);

    const mainId = Number(held.mainId) || 0, offId = Number(held.offhandId) || 0;
    const mainMaterial = String(held.mainMaterial || '').toLowerCase();
    const offMaterial = String(held.offhandMaterial || '').toLowerCase();
    const shielding = !!held.shielding;
    const bowCharge = Math.max(0, Math.min(1, Number(held.bowCharge) || 0));
    const spyglass = !!held.spyglass;

    // Show left arm when offhand has an item, or when drawing a bow / raising mainhand shield
    offHand.visible = offId > 0 || (mainId === 190 && bowCharge > 0) || (mainId === 192 && shielding);

    if (mainHeldGroup && (mainHeldGroup.userData.itemId !== mainId || mainHeldGroup.userData.materialKey !== mainMaterial)) {
      clearHeldGroup(mainHeldGroup); mainHeldGroup = null;
    }
    if (offHeldGroup && (offHeldGroup.userData.itemId !== offId || offHeldGroup.userData.materialKey !== offMaterial)) {
      clearHeldGroup(offHeldGroup); offHeldGroup = null;
    }
    if (mainId && !mainHeldGroup) {
      mainHeldGroup = buildHeldItem(mainId, mainHand, mainMaterial, !!held.mainIsBlock);
      mainHeldGroup.userData.itemId = mainId;
      mainHeldGroup.userData.materialKey = mainMaterial;
    }
    if (offId && !offHeldGroup) {
      offHeldGroup = buildHeldItem(offId, offHand, offMaterial, !!held.offhandIsBlock);
      offHeldGroup.userData.itemId = offId;
      offHeldGroup.userData.materialKey = offMaterial;
    }
    if (!mainId && mainHeldGroup) { clearHeldGroup(mainHeldGroup); mainHeldGroup = null; }
    if (!offId && offHeldGroup) { clearHeldGroup(offHeldGroup); offHeldGroup = null; }

    const action = String(held.action || 'idle'), progress = Math.max(0, Math.min(1, Number(held.actionProgress) || 0));
    const t = Number(frame.shaderTime) || 0, idle = Math.sin(t * 2.4) * .010;
    const walkBlend = Math.max(0, Math.min(1, Number(held.walkBlend) || 0));
    const walkPhase = Number(held.walkPhase) || 0;
    const sprint = Math.max(0, Math.min(1, Number(held.sprint) || 0));
    const jump = Math.max(-1, Math.min(1, Number(held.jump) || 0));
    const crouch = Math.max(0, Math.min(1, Number(held.crouch) || 0));
    const gaitSide = Math.sin(walkPhase) * walkBlend;
    const gaitBounce = Math.abs(Math.sin(walkPhase * 2)) * walkBlend;

    viewModelRoot.position.set(
      gaitSide * .014,
      idle + gaitBounce * (.013 + sprint * .009) + Math.max(0, jump) * .012 - crouch * .014,
      -sprint * .016
    );
    viewModelRoot.rotation.set(-jump * .018 - sprint * .02, 0, -gaitSide * .018);

    const eat = action === 'eat' ? progress : 0;
    const swing = action === 'mine'
      ? Math.sin(t * 18) * .38
      : action === 'place'
        ? Math.sin(t * 15) * .28
        : action === 'attack'
          ? Math.sin(progress * Math.PI) * .78
          : 0;

    mainHand.position.set(0, 0, 0);
    mainHand.rotation.set(-eat * .45 - swing - jump * .025, 0, -eat * .25 + swing * .55 + gaitSide * .025);
    offHand.position.set(0, 0, 0);
    offHand.rotation.set(-eat * .08 - jump * .018, 0, -gaitSide * .018);

    const animateHeldSpecials = (heldGroup, phaseOffset, isMain) => {
      if (!heldGroup) return;
      const flames = heldGroup.userData.torchFlames;
      if (flames) {
        const swayX = Math.sin(t * 7.8 + phaseOffset) * .004;
        const swayZ = Math.cos(t * 6.5 + phaseOffset) * .004;
        const flicker = 0.92 + Math.sin(t * 13.2 + phaseOffset) * .10 + Math.sin(t * 21.0 + phaseOffset) * .05;
        flames.outerFlame.position.set(swayX, .145, swayZ);
        flames.outerFlame.scale.set(0.95 + flicker * 0.08, flicker, 0.95 + flicker * 0.08);
        flames.outerFlame.rotation.y = t * 0.9 + phaseOffset;
        flames.midFlame.position.set(swayX * 1.15, .142, swayZ * 1.15);
        flames.midFlame.scale.set(1, 0.92 + flicker * 0.12, 1);
        flames.coreFlame.position.set(swayX * 0.7, .135, swayZ * 0.7);
        flames.coreFlame.scale.setScalar(0.94 + Math.sin(t * 16 + phaseOffset) * 0.08);
      }
      const bowParts = heldGroup.userData.bowParts;
      if (bowParts && isMain) {
        const pull = bowCharge;
        const pullAngle = pull * 0.56;
        bowParts.topStrPivot.rotation.x = -pullAngle;
        bowParts.botStrPivot.rotation.x = pullAngle;
        bowParts.arrowGroup.visible = pull > 0.04;
        bowParts.arrowGroup.position.set(0, 0, 0.08 + pull * 0.14);
      }
    };

    if (mainHeldGroup) {
      if (mainId === 190 && bowCharge > 0) {
        mainHeldGroup.position.set(.26 - bowCharge * .06, -.10 + idle, -.48);
        mainHeldGroup.rotation.set(.05, -.14, .18);
        offHand.position.set(.18, .08, -.16 + bowCharge * .12);
        offHand.rotation.set(.35, .45, 0);
      } else if (mainId === 192 && shielding) {
        mainHeldGroup.position.set(.14, -.12, -.42);
        mainHeldGroup.rotation.set(.08, .38, -.08);
      } else if (mainId === 153 && spyglass) {
        mainHeldGroup.position.set(.02, -.02, -.28);
        mainHeldGroup.rotation.set(-1.42, 0, 0);
      } else {
        mainHeldGroup.position.set(.43, -.22 + idle - eat * .13 - swing * .13, -.48 + eat * .18);
        mainHeldGroup.rotation.set(.14 + eat * .55, 0, -.32 + eat * .65 + swing);
      }
      animateHeldSpecials(mainHeldGroup, 0.3, true);
    }
    if (offHeldGroup) {
      if (offId === 192 && shielding) {
        offHeldGroup.position.set(-.15, -.12, -.42);
        offHeldGroup.rotation.set(.08, -.38, .08);
      } else {
        offHeldGroup.position.set(-.39, -.18 + idle, -.52);
        offHeldGroup.rotation.set(.12, 0, .28);
      }
      animateHeldSpecials(offHeldGroup, 2.1, false);
    }
  }

  const animalMaterial = new THREE.MeshBasicNodeMaterial({
    map: animalAtlas,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    alphaTest: 0.02
  });

  const crackMaterial = new THREE.LineBasicNodeMaterial({ color: 0x171717 });
  const bridgeMaterial = new THREE.LineBasicNodeMaterial({ color: 0x8fe357, transparent: true, opacity: 0.85 });
  const chunkGroup = new THREE.Group();
  scene.add(chunkGroup);
  const chunks = new Map();
  const dynamicLayers = new Map();
  let disposed = false;
  let deviceLost = false;
  let lastWidth = 0;
  let lastHeight = 0;
  const effects = {
    waterWaves: options.waterWaves !== false,
    waterShimmer: options.waterShimmer !== false,
    // Native materials are the baseline. Optional stylising starts disabled.
    colorGrading: options.colorGrading === true,
    warmLighting: options.warmLighting === true,
    terrainDither: options.terrainDither === true,
    waterTint: options.waterTint !== false
  };
  const baseShaderEffects = { ...effects };

  function removeChunk(cx, cz) {
    const key = cx + ',' + cz;
    const entry = chunks.get(key);
    if (!entry) return;
    if (entry.solid) {
      chunkGroup.remove(entry.solid);
      entry.solid.geometry.dispose();
    }
    if (entry.oreGlow) {
      chunkGroup.remove(entry.oreGlow);
      entry.oreGlow.geometry.dispose();
    }
    if (entry.water) {
      chunkGroup.remove(entry.water);
      entry.water.geometry.dispose();
    }
    if (entry.glass) {
      chunkGroup.remove(entry.glass);
      entry.glass.geometry.dispose();
    }
    chunks.delete(key);
  }

  function syncChunkMesh(chunk, positions, colors, uvs, waterPositions, waterColors, waterUVs,
    glassPositions = [], glassColors = [], glassUVs = [], oreGlowPositions = [], oreGlowUVs = [], waterFlowData = []) {
    if (disposed || deviceLost) return;
    removeChunk(chunk.cx, chunk.cz);
    const solidGeometry = makeGeometry(positions, colors, uvs);
    // Each voxel face has independent vertices, so computed normals stay flat.
    if (solidGeometry) solidGeometry.computeVertexNormals();
    const oreGlowGeometry = makeGeometry(oreGlowPositions, [], oreGlowUVs);
    if (oreGlowGeometry) oreGlowGeometry.computeVertexNormals();
    const waterGeometry = makeGeometry(waterPositions, waterColors, waterUVs);
    if (waterGeometry) {
      const vertCount = waterPositions.length / 3;
      const flowArray = (waterFlowData && waterFlowData.length === vertCount * 4)
        ? waterFlowData
        : new Float32Array(vertCount * 4);
      const flowAttr = new CORE.Float32BufferAttribute(flowArray, 4);
      flowAttr.setUsage(CORE.StaticDrawUsage);
      waterGeometry.setAttribute('aWaterData', flowAttr);
      // Phong water needs valid face normals for specular sunlight reflections.
      waterGeometry.computeVertexNormals();
    }
    const glassGeometry = makeGeometry(glassPositions, glassColors, glassUVs);
    if (glassGeometry) glassGeometry.computeVertexNormals();
    if (!solidGeometry && !waterGeometry && !glassGeometry && !oreGlowGeometry) return;
    const entry = { cx: chunk.cx, cz: chunk.cz, solid: null, oreGlow: null, water: null, glass: null };
    if (solidGeometry) {
      entry.solid = new THREE.Mesh(solidGeometry, solidMaterial);
      entry.solid.castShadow = true;
      entry.solid.receiveShadow = true;
      chunkGroup.add(entry.solid);
    }
    if (oreGlowGeometry) {
      entry.oreGlow = new THREE.Mesh(oreGlowGeometry, oreGlowMaterial);
      entry.oreGlow.castShadow = false;
      entry.oreGlow.receiveShadow = false;
      entry.oreGlow.renderOrder = 4;
      chunkGroup.add(entry.oreGlow);
    }
    if (glassGeometry) {
      entry.glass = new THREE.Mesh(glassGeometry, glassMaterial);
      entry.glass.castShadow = false;
      entry.glass.receiveShadow = false;
      entry.glass.renderOrder = 8;
      chunkGroup.add(entry.glass);
    }
    if (waterGeometry) {
      entry.water = new THREE.Mesh(waterGeometry, waterMaterial);
      entry.water.castShadow = false;
      entry.water.receiveShadow = false;
      entry.water.renderOrder = 10;
      chunkGroup.add(entry.water);
    }
    chunks.set(chunk.cx + ',' + chunk.cz, entry);
  }

  function setDynamicLayer(name, positions, colors = [], uvs = [], material = actorMaterial, renderOrder = 20) {
    if (disposed || deviceLost) return;
    let entry = dynamicLayers.get(name);
    if (!positions || positions.length < 9) {
      if (entry) {
        scene.remove(entry.object);
        entry.object.geometry.dispose();
        dynamicLayers.delete(name);
      }
      return;
    }
    if (!entry) {
      const geometry = makeGeometry(positions, colors, uvs, true);
      const object = new THREE.Mesh(geometry, material);
      object.renderOrder = renderOrder;
      scene.add(object);
      dynamicLayers.set(name, { object, material });
      return;
    }
    if (entry.material !== material) {
      scene.remove(entry.object);
      entry.object.geometry.dispose();
      const geometry = makeGeometry(positions, colors, uvs, true);
      const object = new THREE.Mesh(geometry, material);
      object.renderOrder = renderOrder;
      scene.add(object);
      dynamicLayers.set(name, { object, material });
      return;
    }
    updateDynamicGeometry(entry.object.geometry, positions, colors, uvs);
  }

  function setLineLayer(name, positions) {
    if (disposed || deviceLost) return;
    let entry = dynamicLayers.get(name);
    if (!positions || positions.length < 6) {
      if (entry) {
        scene.remove(entry.object);
        entry.object.geometry.dispose();
        dynamicLayers.delete(name);
      }
      return;
    }
    const mat = name === 'bridgePreview' ? bridgeMaterial : crackMaterial;
    if (!entry) {
      const geometry = new CORE.BufferGeometry();
      geometry.setAttribute('position', new CORE.Float32BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
      const object = new CORE.LineSegments(geometry, mat);
      object.renderOrder = 30;
      scene.add(object);
      dynamicLayers.set(name, { object, material: mat });
      return;
    }
    updateAttribute(entry.object.geometry, 'position', positions, 3);
    entry.object.geometry.computeBoundingSphere();
  }

  function setAnimalLayer(positions, uvs) {
    setDynamicLayer('animals', positions, [], uvs, animalMaterial, 15);
  }

  const animalActors = new Map(), animalMaterials = new Map(), villagerMaterials = new Map();
  function villagerMaterial(hex) {
    const key = Number(hex).toString(16);
    if (!villagerMaterials.has(key)) villagerMaterials.set(key, new THREE.MeshStandardNodeMaterial({ color:Number(hex), roughness:.96, metalness:0 }));
    return villagerMaterials.get(key);
  }
  function animalMaterialFor(type, color = null) {
    let customColor = null;
    if(Array.isArray(color)&&color.length>=3) {
      customColor = new THREE.Color(
        Math.max(0,Math.min(1,Number(color[0])||0)),
        Math.max(0,Math.min(1,Number(color[1])||0)),
        Math.max(0,Math.min(1,Number(color[2])||0))
      );
    }
    const key=String(type)+'|'+(customColor?customColor.getHexString():'default');
    if(animalMaterials.has(key))return animalMaterials.get(key);
    const palette={pig:[0xd98591,0xf0a5ad],cow:[0xe8e3d8,0x59483f],sheep:[0xe8e3d4,0xb9a99b],dog:[0xb98a5b,0x49352a],cat:[0xb9a18b,0x51483e],villager:[0xb88a63,0x493b32]};
    const base=customColor||new THREE.Color((palette[type]||palette.pig)[0]);
    const accent=customColor?base.clone().multiplyScalar(0.52):new THREE.Color((palette[type]||palette.pig)[1]);
    const mats=[base,accent].map(value=>new THREE.MeshStandardNodeMaterial({color:value,roughness:.96,metalness:0}));
    animalMaterials.set(key,mats);return mats;
  }
  function enableAnimalActorShadows(group) {
    group.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    return group;
  }
  function makeAnimalActor(type, appearance = {}) {
    const group=new THREE.Group();
    if(type==='mod_entity') {
      const [coat,detail]=animalMaterialFor(type,appearance.color);
      const model=['orb','quadruped','humanoid'].includes(appearance.model)?appearance.model:'quadruped';
      const addBox=(size,position,material=coat)=>{
        const mesh=new THREE.Mesh(new THREE.BoxGeometry(size[0],size[1],size[2]),material);
        mesh.position.set(position[0],position[1],position[2]);group.add(mesh);return mesh;
      };
      if(model==='orb') {
        const orb=new THREE.Mesh(new CORE.SphereGeometry(0.34,12,10),coat);
        orb.position.y=0.38;group.add(orb);
        const glow=new THREE.Mesh(new CORE.SphereGeometry(0.39,12,10),detail);
        glow.scale.set(1.02,1.02,1.02);glow.position.y=0.38;glow.material.transparent=true;glow.material.opacity=0.20;group.add(glow);
      } else {
        const humanoid=model==='humanoid';
        addBox(humanoid?[0.42,0.72,0.30]:[0.66,0.48,0.42],humanoid?[0,0.78,0]:[0,0.48,0]);
        addBox(humanoid?[0.32,0.32,0.32]:[0.34,0.34,0.34],humanoid?[0,1.34,0.08]:[0,0.78,0.27]);
        const legs=[];
        const legHeight=humanoid?0.42:0.34;
        for(const x of [-0.20,0.20]) for(const z of [-0.13,0.16]) {
          const leg=addBox([0.15,legHeight,0.15],[x,legHeight*0.5,z],detail);legs.push(leg);
        }
        group.userData.legs=legs;
        if(humanoid) {
          addBox([0.14,0.48,0.14],[-0.29,0.80,0],detail);
          addBox([0.14,0.48,0.14],[0.29,0.80,0],detail);
        }
      }
      return enableAnimalActorShadows(group);
    }
    const addMat=(hex,opts={})=>{
      const mat=new THREE.MeshStandardNodeMaterial({
        color:Number(hex),
        roughness:opts.roughness!==undefined?opts.roughness:0.92,
        metalness:opts.metalness!==undefined?opts.metalness:0,
        transparent:!!opts.transparent,
        opacity:opts.opacity!==undefined?opts.opacity:1,
        emissive:opts.emissive!==undefined?opts.emissive:0x000000,
        emissiveIntensity:opts.emissiveIntensity!==undefined?opts.emissiveIntensity:0
      });
      actorMats.push(mat);
      return mat;
    };
    const actorMats=[];
    const box=(size,pos,mat,parent=group,rot=null)=>{
      if(Array.isArray(parent)){rot=parent;parent=group;}
      const m=new THREE.Mesh(new THREE.BoxGeometry(size[0],size[1],size[2]),mat);
      m.position.set(pos[0],pos[1],pos[2]);
      if(rot)m.rotation.set(rot[0],rot[1],rot[2]);
      parent.add(m);return m;
    };
    const limbPivot=(pos,size,offset,mat,rot=null,parent=group)=>{
      if(rot&&typeof rot.add==='function'){parent=rot;rot=null;}
      const p=new THREE.Group();p.position.set(pos[0],pos[1],pos[2]);
      if(Array.isArray(rot))p.rotation.set(rot[0],rot[1],rot[2]);parent.add(p);
      box(size,offset,mat,p);return p;
    };

    if(type==='villager') {
      const job=String(appearance.profession||'farmer');
      const jobs={
        farmer:{coat:0x68884a,trim:0x405c35,apron:0x8a6742,hat:0xc9a34d,accent:0xe6c66d},
        librarian:{coat:0x85546a,trim:0x553749,apron:0x5c3c4b,hat:0x68465f,accent:0xd9c8a4},
        toolsmith:{coat:0x667783,trim:0x3e4d59,apron:0x4a4540,hat:0x343b42,accent:0xb8c3c9},
        builder:{coat:0xb47c3d,trim:0x754c2b,apron:0x566879,hat:0xe0b83e,accent:0xffe08a}
      };
      const palette=jobs[job]||jobs.farmer;
      const coat=addMat(palette.coat),trim=addMat(palette.trim);
      const skin=addMat(0xc58c68),skinShade=addMat(0x986346);
      const apron=addMat(palette.apron),hat=addMat(palette.hat);
      const accent=addMat(palette.accent),eye=addMat(0x30251e);
      box([.50,.70,.38],[0,.94,0],coat);
      box([.53,.25,.40],[0,.52,0],trim);
      box([.24,.08,.025],[0,.88,.205],accent);
      box([.035,.035,.025],[0,.72,.216],accent);
      box([.31,.43,.035],[0,.82,.215],apron);
      box([.17,.045,.02],[0,.62,.24],accent);
      const headPivot=new THREE.Group();headPivot.position.set(0,1.28,.02);group.add(headPivot);
      box([.39,.42,.38],[0,.20,.005],skin,headPivot);
      box([.065,.11,.08],[0,.13,.23],skinShade,headPivot);
      box([.055,.10,.045],[-.215,.20,.005],skin,headPivot);
      box([.055,.10,.045],[.215,.20,.005],skin,headPivot);
      box([.047,.055,.025],[-.095,.27,.202],eye,headPivot);
      box([.047,.055,.025],[.095,.27,.202],eye,headPivot);
      box([.075,.025,.025],[-.095,.34,.204],skinShade,headPivot);
      box([.075,.025,.025],[.095,.34,.204],skinShade,headPivot);
      if(job==='farmer'){
        box([.62,.075,.52],[0,.44,0],hat,headPivot);
        box([.39,.15,.38],[0,.53,0],accent,headPivot);
      } else if(job==='librarian'){
        box([.43,.10,.42],[0,.45,0],hat,headPivot);
        box([.34,.09,.34],[0,.53,0],accent,headPivot);
        const glass=addMat(0x3a3330);
        box([.12,.025,.025],[-.095,.27,.225],glass,headPivot);
        box([.12,.025,.025],[.095,.27,.225],glass,headPivot);
      } else if(job==='toolsmith'){
        box([.43,.12,.43],[0,.47,0],hat,headPivot);
        box([.34,.07,.35],[0,.55,0],trim,headPivot);
      } else {
        box([.58,.075,.48],[0,.44,0],hat,headPivot);
        box([.39,.16,.38],[0,.53,0],accent,headPivot);
      }
      const arms=[];
      for(const side of [-1,1]) {
        const pivot=new THREE.Group();pivot.position.set(side*.31,1.20,.005);group.add(pivot);
        box([.16,.47,.17],[0,-.23,0],coat,pivot);
        box([.16,.13,.17],[0,-.47,.015],skin,pivot);
        arms.push(pivot);
      }
      const legs=[];
      for(const side of [-1,1]) {
        const pivot=limbPivot([side*.14,.39,0],[.19,.39,.20],[0,-.195,0],trim);
        box([.20,.09,.26],[0,-.345,.035],skinShade,pivot);
        legs.push(pivot);
      }
      group.userData={legs,arms,headPivot,actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='pig'){
      const coat=addMat(0xdf8895),snout=addMat(0xf4aeb8),hoof=addMat(0x6e4a4e),eye=addMat(0x21191a);
      box([.54,.44,.76],[0,.48,0],coat);
      const headPivot=new THREE.Group();headPivot.position.set(0,.62,.34);group.add(headPivot);
      box([.38,.36,.36],[0,.02,.15],coat,headPivot);
      box([.22,.14,.09],[0,-.04,.35],snout,headPivot);
      box([.04,.045,.02],[-.05,-.03,.40],hoof,headPivot);
      box([.04,.045,.02],[.05,-.03,.40],hoof,headPivot);
      box([.05,.055,.02],[-.11,.07,.335],eye,headPivot);
      box([.05,.055,.02],[.11,.07,.335],eye,headPivot);
      box([.08,.12,.06],[-.20,.10,.14],coat,headPivot,[0,0,.28]);
      box([.08,.12,.06],[.20,.10,.14],coat,headPivot,[0,0,-.28]);
      const tailPivot=limbPivot([0,.56,-.38],[.06,.06,.10],[0,.02,-.05],snout);
      const legs=[];
      for(const x of [-.18,.18])for(const z of [.24,-.24]){
        const l=limbPivot([x,.28,z],[.15,.28,.15],[0,-.14,0],coat);
        box([.16,.06,.16],[0,-.25,0],hoof,l);
        legs.push(l);
      }
      group.userData={legs,headPivot,tailPivot,actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='cow'){
      const coat=addMat(0xece6db),patch=addMat(0x4c3a30),muzzle=addMat(0xd5b3a6),horn=addMat(0xcbbca4),eye=addMat(0x1f1916);
      box([.60,.58,.88],[0,.62,0],coat);
      box([.26,.34,.32],[-.19,.66,.12],patch);
      box([.24,.28,.28],[.20,.58,-.18],patch);
      box([.22,.12,.22],[0,.31,-.18],muzzle);
      const headPivot=new THREE.Group();headPivot.position.set(0,.78,.42);group.add(headPivot);
      box([.42,.40,.38],[0,.04,.16],coat,headPivot);
      box([.30,.18,.10],[0,-.06,.37],muzzle,headPivot);
      box([.05,.05,.02],[-.07,-.04,.425],patch,headPivot);
      box([.05,.05,.02],[.07,-.04,.425],patch,headPivot);
      box([.06,.06,.02],[-.14,.10,.355],eye,headPivot);
      box([.06,.06,.02],[.14,.10,.355],eye,headPivot);
      box([.07,.16,.07],[-.22,.22,.14],horn,headPivot,[.18,0,.22]);
      box([.07,.16,.07],[.22,.22,.14],horn,headPivot,[.18,0,-.22]);
      const tailPivot=limbPivot([0,.78,-.44],[.06,.36,.06],[0,-.16,-.02],patch);
      const legs=[];
      for(const x of [-.20,.20])for(const z of [.28,-.28]){
        const l=limbPivot([x,.36,z],[.17,.36,.17],[0,-.18,0],coat);
        box([.18,.07,.18],[0,-.33,0],patch,l);
        legs.push(l);
      }
      group.userData={legs,headPivot,tailPivot,actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='sheep'){
      const wool=addMat(0xf0ece2),skin=addMat(0xd6bca5),hoof=addMat(0x52463f),eye=addMat(0x221d1a);
      box([.46,.42,.74],[0,.54,0],skin);
      const woolBody=box([.58,.52,.82],[0,.56,0],wool);
      const woolFluff=box([.62,.44,.68],[0,.56,-.02],wool);
      const headPivot=new THREE.Group();headPivot.position.set(0,.68,.38);group.add(headPivot);
      box([.34,.34,.36],[0,.03,.14],skin,headPivot);
      const woolHead=box([.36,.13,.30],[0,.16,.10],wool,headPivot);
      box([.05,.055,.02],[-.10,.06,.325],eye,headPivot);
      box([.05,.055,.02],[.10,.06,.325],eye,headPivot);
      box([.08,.09,.06],[-.20,.05,.10],skin,headPivot);
      box([.08,.09,.06],[.20,.05,.10],skin,headPivot);
      const tailPivot=limbPivot([0,.60,-.42],[.14,.14,.12],[0,0,-.04],wool);
      const legs=[];
      for(const x of [-.18,.18])for(const z of [.24,-.24]){
        const l=limbPivot([x,.32,z],[.15,.32,.15],[0,-.16,0],skin);
        box([.16,.07,.16],[0,-.29,0],hoof,l);
        legs.push(l);
      }
      group.userData={legs,headPivot,tailPivot,woolMeshes:[woolBody,woolFluff,woolHead],actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='dog'){
      const coat=addMat(0xc49566),saddle=addMat(0x6e4f37),collarMat=addMat(0xd63636),tagMat=addMat(0xf2c949,{metalness:0.65,roughness:0.28}),nose=addMat(0x1f1916);
      const angryMat=addMat(0xe82525,{emissive:0xa81212,emissiveIntensity:0.9});
      const bodyPivot=new THREE.Group();group.add(bodyPivot);
      box([.40,.38,.70],[0,.46,0],coat,bodyPivot);
      box([.42,.18,.38],[0,.57,-.05],saddle,bodyPivot);
      const collarGroup=new THREE.Group();
      box([.43,.11,.14],[0,.52,.28],collarMat,collarGroup);
      box([.07,.08,.04],[0,.44,.35],tagMat,collarGroup);
      collarGroup.visible=false;
      bodyPivot.add(collarGroup);
      const headPivot=new THREE.Group();headPivot.position.set(0,.58,.32);group.add(headPivot);
      box([.33,.31,.32],[0,.05,.14],coat,headPivot);
      box([.17,.14,.16],[0,-.02,.32],coat,headPivot);
      box([.07,.055,.04],[0,.02,.41],nose,headPivot);
      box([.05,.055,.02],[-.09,.08,.305],nose,headPivot);
      box([.05,.055,.02],[.09,.08,.305],nose,headPivot);
      const angryEyeL=box([.052,.056,.024],[-.09,.08,.308],angryMat,headPivot);
      const angryEyeR=box([.052,.056,.024],[.09,.08,.308],angryMat,headPivot);
      angryEyeL.visible=false;angryEyeR.visible=false;
      box([.08,.12,.06],[-.11,.23,.11],saddle,headPivot);
      box([.08,.12,.06],[.11,.23,.11],saddle,headPivot);
      const tailPivot=limbPivot([0,.56,-.34],[.09,.09,.30],[0,.07,-.14],coat,[.45,0,0],bodyPivot);
      const legs=[];
      for(const x of [-.13,.13])for(const z of [.22,-.22]){
        legs.push(limbPivot([x,.29,z],[.11,.29,.11],[0,-.145,0],coat));
      }
      group.userData={legs,headPivot,tailPivot,bodyPivot,collarGroup,angryEyes:[angryEyeL,angryEyeR],actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='cat'){
      const coat=addMat(0xd19f6a),stripe=addMat(0x69462c),belly=addMat(0xf2ebe0),nose=addMat(0xe58a99),eye=addMat(0x43b558),collarMat=addMat(0x3ba8e6);
      const bodyPivot=new THREE.Group();group.add(bodyPivot);
      box([.28,.26,.58],[0,.36,0],coat,bodyPivot);
      box([.20,.08,.44],[0,.46,-.02],stripe,bodyPivot);
      box([.22,.10,.42],[0,.26,0],belly,bodyPivot);
      const collarGroup=new THREE.Group();
      box([.30,.08,.10],[0,.40,.22],collarMat,collarGroup);
      collarGroup.visible=false;
      bodyPivot.add(collarGroup);
      const headPivot=new THREE.Group();headPivot.position.set(0,.44,.27);group.add(headPivot);
      box([.26,.24,.24],[0,.04,.12],coat,headPivot);
      box([.12,.09,.09],[0,-.02,.25],belly,headPivot);
      box([.05,.04,.02],[0,0,.295],nose,headPivot);
      box([.045,.05,.02],[-.07,.07,.245],eye,headPivot);
      box([.045,.05,.02],[.07,.07,.245],eye,headPivot);
      box([.07,.10,.05],[-.09,.19,.10],stripe,headPivot);
      box([.07,.10,.05],[.09,.19,.10],stripe,headPivot);
      const tailPivot=limbPivot([0,.42,-.28],[.06,.34,.06],[0,.15,-.06],stripe,[-.55,0,0],bodyPivot);
      const legs=[];
      for(const x of [-.09,.09])for(const z of [.18,-.18]){
        legs.push(limbPivot([x,.23,z],[.085,.23,.085],[0,-.115,0],coat));
      }
      group.userData={legs,headPivot,tailPivot,bodyPivot,collarGroup,actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='chicken'){
      const feather=addMat(0xf4f2eb),wingCol=addMat(0xe3dfd3),beak=addMat(0xe89c2a),comb=addMat(0xd6332c),eye=addMat(0x1b1918);
      box([.32,.30,.40],[0,.34,0],feather);
      box([.24,.10,.12],[0,.42,-.20],wingCol,[.35,0,0]);
      const headPivot=new THREE.Group();headPivot.position.set(0,.48,.16);group.add(headPivot);
      box([.20,.22,.20],[0,.08,.06],feather,headPivot);
      box([.12,.06,.11],[0,.05,.20],beak,headPivot);
      box([.08,.07,.07],[0,-.01,.18],comb,headPivot);
      box([.05,.08,.12],[0,.21,.06],comb,headPivot);
      box([.035,.04,.02],[-.07,.11,.165],eye,headPivot);
      box([.035,.04,.02],[.07,.11,.165],eye,headPivot);
      const wings=[];
      for(const side of [-1,1]){
        const w=limbPivot([side*.18,.40,0],[.05,.18,.28],[0,-.08,0],wingCol);
        wings.push(w);
      }
      const legs=[];
      for(const x of [-.09,.09]){
        const l=limbPivot([x,.20,.02],[.05,.20,.05],[0,-.10,0],beak);
        box([.10,.025,.12],[0,-.19,.03],beak,l);
        legs.push(l);
      }
      group.userData={legs,headPivot,wings,actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='fox'){
      const arctic=appearance.variant==='snow';
      const fur=addMat(arctic?0xf0f4f8:0xd96624),cream=addMat(0xf4efe6),dark=addMat(arctic?0x6c7988:0x2b211c),eye=addMat(0x1f1916);
      box([.34,.32,.62],[0,.38,0],fur);
      box([.24,.10,.46],[0,.24,0],cream);
      const headPivot=new THREE.Group();headPivot.position.set(0,.46,.28);group.add(headPivot);
      box([.30,.24,.28],[0,.04,.14],fur,headPivot);
      box([.28,.08,.14],[0,-.03,.19],cream,headPivot);
      box([.14,.10,.16],[0,-.02,.32],fur,headPivot);
      box([.06,.045,.04],[0,0,.405],dark,headPivot);
      box([.045,.045,.02],[-.08,.07,.285],eye,headPivot);
      box([.045,.045,.02],[.08,.07,.285],eye,headPivot);
      box([.08,.11,.05],[-.10,.20,.10],dark,headPivot);
      box([.08,.11,.05],[.10,.20,.10],dark,headPivot);
      const tailPivot=new THREE.Group();tailPivot.position.set(0,.40,-.30);group.add(tailPivot);
      box([.16,.16,.38],[0,-.02,-.18],fur,tailPivot);
      box([.15,.15,.14],[0,-.02,-.38],cream,tailPivot);
      const legs=[];
      for(const x of [-.11,.11])for(const z of [.20,-.20]){
        const l=limbPivot([x,.24,z],[.09,.24,.09],[0,-.12,0],dark);
        legs.push(l);
      }
      group.userData={legs,headPivot,tailPivot,actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='zombie'){
      const skin=addMat(0x4f7f48),skinDark=addMat(0x365931),shirt=addMat(0x2e6472),pants=addMat(0x363b66),eye=addMat(0x181c18);
      box([.46,.68,.26],[0,1.02,0],shirt);
      box([.42,.12,.27],[0,.70,0],skinDark);
      const headPivot=new THREE.Group();headPivot.position.set(0,1.36,0);group.add(headPivot);
      box([.42,.42,.42],[0,.21,0],skin,headPivot);
      box([.44,.08,.44],[0,.39,0],skinDark,headPivot);
      box([.07,.055,.025],[-.10,.22,.215],eye,headPivot);
      box([.07,.055,.025],[.10,.22,.215],eye,headPivot);
      box([.14,.04,.025],[0,.11,.215],skinDark,headPivot);
      const arms=[];
      for(const side of [-1,1]){
        const p=new THREE.Group();p.position.set(side*.32,1.28,0);p.rotation.x=-1.42;group.add(p);
        box([.16,.58,.16],[0,-.26,0],shirt,p);
        box([.16,.16,.16],[0,-.56,0],skin,p);
        arms.push(p);
      }
      const legs=[];
      for(const side of [-1,1]){
        const l=limbPivot([side*.12,.68,0],[.19,.68,.20],[0,-.34,0],pants);
        legs.push(l);
      }
      group.userData={legs,arms,headPivot,baseArmPose:-1.42,actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='skeleton'){
      const bone=addMat(0xdcd8cc),boneShade=addMat(0xa5a094),eye=addMat(0x1a1a1c),bowWood=addMat(0x6e4726),bowString=addMat(0xe8e4d8);
      box([.14,.62,.14],[0,1.02,-.04],boneShade); // spine
      for(const ry of [.88,1.04,1.20])box([.40,.07,.24],[0,ry,0],bone); // ribs
      box([.38,.12,.22],[0,.72,0],boneShade); // pelvis
      const headPivot=new THREE.Group();headPivot.position.set(0,1.36,0);group.add(headPivot);
      box([.40,.40,.40],[0,.20,0],bone,headPivot);
      box([.085,.075,.03],[-.10,.22,.202],eye,headPivot);
      box([.085,.075,.03],[.10,.22,.202],eye,headPivot);
      box([.05,.04,.03],[0,.14,.202],boneShade,headPivot);
      box([.16,.04,.03],[0,.07,.202],boneShade,headPivot);
      const arms=[];
      for(const side of [-1,1]){
        const p=new THREE.Group();p.position.set(side*.28,1.26,0);p.rotation.x=side===1?-1.25:-0.45;group.add(p);
        box([.10,.60,.10],[0,-.28,0],bone,p);
        if(side===1){
          box([.045,.46,.055],[0,-.58,.14],bowWood,p,[.22,0,0]);
          box([.02,.44,.02],[0,-.58,.04],bowString,p);
        }
        arms.push(p);
      }
      const legs=[];
      for(const side of [-1,1]){
        legs.push(limbPivot([side*.11,.68,0],[.11,.68,.11],[0,-.34,0],bone));
      }
      group.userData={legs,arms,headPivot,baseArmPose:-1.25,actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='spider'){
      const shell=addMat(0x272329,{roughness:0.65}),abdomen=addMat(0x1b181d),mark=addMat(0xc42828,{emissive:0x600e0e,emissiveIntensity:0.45}),eyeGlow=addMat(0xff2a2a,{emissive:0xff2020,emissiveIntensity:0.95});
      box([.48,.32,.46],[0,.38,.12],shell); // thorax
      box([.66,.46,.68],[0,.46,-.44],abdomen); // abdomen
      box([.14,.04,.18],[0,.70,-.44],mark);
      const headPivot=new THREE.Group();headPivot.position.set(0,.40,.35);group.add(headPivot);
      box([.38,.30,.32],[0,0,.14],shell,headPivot);
      box([.06,.06,.03],[-.11,.05,.30],eyeGlow,headPivot);
      box([.06,.06,.03],[.11,.05,.30],eyeGlow,headPivot);
      box([.04,.04,.03],[-.04,.08,.30],eyeGlow,headPivot);
      box([.04,.04,.03],[.04,.08,.30],eyeGlow,headPivot);
      box([.06,.09,.08],[-.09,-.11,.29],mark,headPivot);
      box([.06,.09,.08],[.09,-.11,.29],mark,headPivot);
      const legs=[];
      const zOffsets=[.22,.08,-.06,-.20];
      for(const side of [-1,1]){
        for(let i=0;i<4;i++){
          const p=new THREE.Group();p.position.set(side*.24,.36,zOffsets[i]);
          p.rotation.y=side*(0.35-i*0.24);
          group.add(p);
          box([.42,.08,.08],[side*.20,.08,0],shell,p,[0,0,side*.32]);
          box([.08,.38,.08],[side*.44,-.12,0],abdomen,p,[0,0,side*-.18]);
          legs.push(p);
        }
      }
      group.userData={legs,headPivot,spiderBaseYaws:legs.map(l=>l.rotation.y),actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='slime'){
      const outerMat=addMat(0x63c948,{transparent:true,opacity:0.74,roughness:0.15});
      const coreMat=addMat(0x3a8c28,{roughness:0.55});
      const darkMat=addMat(0x192916);
      const bodyPivot=new THREE.Group();bodyPivot.position.set(0,0,0);group.add(bodyPivot);
      box([.74,.70,.74],[0,.35,0],outerMat,bodyPivot);
      box([.46,.44,.46],[0,.35,0],coreMat,bodyPivot);
      box([.10,.10,.05],[-.14,.42,.25],darkMat,bodyPivot);
      box([.10,.10,.05],[.14,.42,.25],darkMat,bodyPivot);
      box([.12,.07,.05],[0,.25,.25],darkMat,bodyPivot);
      group.userData={slimePivot:bodyPivot,legs:[],actorMats};
      return enableAnimalActorShadows(group);
    }

    if(type==='creeper'){
      const leaf=addMat(0x449b3e),mottle=addMat(0x2f752b),faceDark=addMat(0x141814);
      box([.42,.74,.26],[0,.74,0],leaf);
      box([.18,.26,.28],[-.10,.82,0],mottle);
      box([.16,.24,.28],[.11,.60,0],mottle);
      const headPivot=new THREE.Group();headPivot.position.set(0,1.11,0);group.add(headPivot);
      box([.44,.44,.44],[0,.22,0],leaf,headPivot);
      box([.14,.14,.46],[.12,.30,0],mottle,headPivot);
      box([.09,.09,.02],[-.10,.26,.225],faceDark,headPivot);
      box([.09,.09,.02],[.10,.26,.225],faceDark,headPivot);
      box([.12,.11,.02],[0,.16,.225],faceDark,headPivot);
      box([.06,.12,.02],[-.08,.10,.225],faceDark,headPivot);
      box([.06,.12,.02],[.08,.10,.225],faceDark,headPivot);
      const legs=[];
      for(const x of [-.14,.14])for(const z of [.14,-.14]){
        legs.push(limbPivot([x,.37,z],[.18,.37,.18],[0,-.185,0],mottle));
      }
      group.userData={legs,headPivot,actorMats};
      return enableAnimalActorShadows(group);
    }

    const [coat,detail]=animalMaterialFor(type);
    const torso=new THREE.Mesh(new THREE.BoxGeometry(.66,.48,.42),coat);torso.position.y=.48;group.add(torso);
    const head=new THREE.Mesh(new THREE.BoxGeometry(.34,.34,.34),coat);head.position.set(0,.77,.27);group.add(head);
    const legs=[];for(const x of [-.22,.22])for(const z of [-.13,.16]){const leg=limbPivot([x,.32,z],[.16,.34,.16],[0,-.17,0],detail);legs.push(leg);}group.userData={legs,actorMats};return enableAnimalActorShadows(group);
  }
  function disposeAnimalActorGroup(group){
    if(!group)return;
    scene.remove(group);
    group.traverse(o=>{if(o.geometry)o.geometry.dispose();});
    for(const mat of group.userData.actorMats||[])mat.dispose();
  }
  function setAnimalModels(actors){
    const active=new Set();
    for(let index=0;index<actors.length;index++){
      const actor=actors[index],key=String(actor.uid||index);
      const appearanceKey=[actor.type,actor.model||'',actor.profession||'',actor.variant||'',Array.isArray(actor.color)?actor.color.join(','):''].join('|');
      active.add(key);
      let group=animalActors.get(key);
      if(!group||group.userData.appearanceKey!==appearanceKey){
        if(group)disposeAnimalActorGroup(group);
        group=makeAnimalActor(actor.type,actor);
        group.userData.appearanceKey=appearanceKey;
        animalActors.set(key,group);scene.add(group);
      }
      group.position.set(actor.x,actor.y,actor.z);
      group.rotation.y=Number(actor.yaw)||0;
      const isBaby=!!actor.isBaby;
      const baseScale=Math.max(0.35,Math.min(1.5,(Number(actor.scale)||1)*(isBaby?0.56:1)));
      const fuse=Math.max(0,Math.min(1,Number(actor.fuse)||0));
      const swell=fuse>0?1+fuse*0.26+Math.sin((Number(actor.animTime)||0)*26)*0.05:1;
      group.scale.set(baseScale*swell,baseScale*(fuse>0?1-fuse*0.08:1),baseScale*swell);

      if(group.userData.collarGroup) group.userData.collarGroup.visible=!!actor.tamed;
      if(group.userData.angryEyes) for(const e of group.userData.angryEyes) e.visible=!!actor.angry;
      if(group.userData.woolMeshes) for(const w of group.userData.woolMeshes) w.visible=!actor.sheared;

      // Individual hurt flash or creeper detonation flash
      const hurt=!!actor.hurt;
      const flashWhite=fuse>0&&Math.sin((Number(actor.animTime)||0)*(10+fuse*22))>0;
      for(const mat of group.userData.actorMats||[]){
        if(hurt){
          mat.emissive.setHex(0xd92626);
          mat.emissiveIntensity=0.85;
        } else if(flashWhite){
          mat.emissive.setHex(0xfff0c8);
          mat.emissiveIntensity=0.95;
        } else if(mat.emissiveIntensity>0&&mat.emissive.getHex()!==0x600e0e&&mat.emissive.getHex()!==0xff2020&&mat.emissive.getHex()!==0xa81212){
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity=0;
        }
      }

      const t=Number(actor.animTime)||0;
      const walkPhase=Number(actor.walk)||0;
      const swing=Math.sin(walkPhase)*.58;
      const legs=group.userData.legs||[];
      const sitting=!!actor.sitting && (actor.type==='dog'||actor.type==='cat');
      if(group.userData.bodyPivot){
        if(sitting){
          group.userData.bodyPivot.rotation.x=-0.52;
          group.userData.bodyPivot.position.set(0,-0.08,-0.05);
        } else {
          group.userData.bodyPivot.rotation.x=0;
          group.userData.bodyPivot.position.set(0,0,0);
        }
      }
      if(actor.type==='spider'&&group.userData.spiderBaseYaws){
        for(let leg=0;leg<legs.length;leg++){
          const side=leg<4?-1:1;
          const phase=walkPhase+(leg%2===0?0:Math.PI);
          legs[leg].rotation.y=group.userData.spiderBaseYaws[leg]+Math.sin(phase)*0.28*side;
          legs[leg].rotation.z=Math.cos(phase)*0.16;
        }
      } else if(sitting&&legs.length>=4){
        legs[0].rotation.x=-0.12;
        legs[2].rotation.x=-0.12;
        legs[1].rotation.x=-1.35;
        legs[3].rotation.x=-1.35;
      } else {
        for(let leg=0;leg<legs.length;leg++){
          legs[leg].rotation.x=(leg===0||leg===3)?swing:-swing;
        }
      }
      if(group.userData.headPivot){
        const grazePitch=actor.grazing?0.48+Math.sin(t*5.5)*0.08:(Number(actor.headPitch)||0);
        group.userData.headPivot.rotation.x=grazePitch;
        group.userData.headPivot.rotation.y=Number(actor.headYaw)||0;
        group.userData.headPivot.scale.setScalar(isBaby?1.36:1);
      }
      if(group.userData.tailPivot){
        if(actor.type==='dog'){
          const hp=Math.max(0,Math.min(1,Number(actor.healthRatio!==undefined?actor.healthRatio:1)));
          group.userData.tailPivot.rotation.x=(actor.tamed?(0.15+hp*0.85):0.35)+(sitting?0.25:0);
          group.userData.tailPivot.rotation.y=Math.sin(t*(actor.tamed||actor.greet?11:4.2))*(actor.tamed||actor.greet?0.42:0.14);
        }
        else if(actor.type==='cat')group.userData.tailPivot.rotation.z=Math.sin(t*3.2)*0.18;
        else if(actor.type==='fox')group.userData.tailPivot.rotation.y=Math.sin(t*4.5)*0.22;
        else group.userData.tailPivot.rotation.z=Math.sin(t*2.8)*0.10;
      }
      if(group.userData.wings){
        const flap=actor.grounded===false?Math.sin(t*22)*0.85+0.45:Math.abs(Math.sin(walkPhase))*0.25;
        group.userData.wings[0].rotation.z=-flap;
        group.userData.wings[1].rotation.z=flap;
      }
      if(group.userData.slimePivot){
        const hop=actor.grounded===false?1.18:0.86+Math.sin(t*4.5)*0.06;
        const width=1/Math.sqrt(hop);
        group.userData.slimePivot.scale.set(width,hop,width);
      }
      const arms=group.userData.arms||[];
      if(arms.length) {
        if(actor.type==='villager'){
          arms[0].rotation.x=actor.greet?-1.05+Math.sin(t*7)*.42:swing*.72;
          arms[0].rotation.z=actor.greet?-.20:0;
          arms[1].rotation.x=actor.greet?0.08:-swing*.72;
          arms[1].rotation.z=0;
        } else {
          const baseArm=Number(group.userData.baseArmPose)||-1.25;
          arms[0].rotation.x=baseArm+Math.sin(t*3.5)*0.08+swing*0.18;
          arms[1].rotation.x=(actor.type==='skeleton'?-0.45:baseArm)-Math.sin(t*3.5)*0.08-swing*0.18;
        }
      }
    }
    for(const [key,group]of animalActors)if(!active.has(key)){
      disposeAnimalActorGroup(group);animalActors.delete(key);
    }
  }

  function setTextureFilter(_mode) {
    // BoxCraft's block atlas is authored as pixel art; do not blur it.
    for (const tex of [atlas, normalAtlas, pbrAtlas]) {
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.anisotropy = 1;
      tex.needsUpdate = true;
    }
  }

  function refreshAtlas() {
    atlas.needsUpdate = true;
    normalAtlas.needsUpdate = true;
    pbrAtlas.needsUpdate = true;
    rebuildOreGlowAtlas();
  }

  function setEffects(next = {}) {
    for (const key of Object.keys(baseShaderEffects)) {
      if (typeof next[key] === 'boolean') baseShaderEffects[key] = next[key];
    }
    applyRegisteredShaderEffects();
    return { ...effects };
  }

  function updateShaderState(frame) {
    const time = Number(frame.shaderTime) || 0;
    waterMaterial.opacity = effects.waterTint ? 0.56 : 0.46;
    if (isPhysicalWater) {
      uWaterTint.value.setHex(effects.waterTint ? 0x2675ad : 0x32627e);
      if (uWaterOpacity) uWaterOpacity.value = effects.waterTint ? 0.54 : 0.44;
      uWaterWaveAmp.value = effects.waterWaves ? 1.0 : 0.0;
      uWaterShimmerAmp.value = effects.waterShimmer ? 1.0 : 0.15;
    } else {
      waterMaterial.color.setHex(effects.waterTint ? 0x2d7eb8 : 0x32627e);
      waterMaterial.shininess = effects.waterShimmer
        ? 92 + (effects.waterWaves ? Math.sin(time * 1.35) * 12 : 0)
        : 22;
      waterMaterial.specular.setHex(effects.waterShimmer ? 0x91cfff : 0x416781);
    }
    if (hasTSL && uSolidTint) {
      uSolidTint.value.setHex(effects.colorGrading ? 0xfffaf0 : 0xffffff);
    } else {
      solidMaterial.color.setHex(effects.colorGrading ? 0xfffaf0 : 0xffffff);
    }
    solidMaterial.dithering = effects.terrainDither;
  }


  // 4.22 bounded client shader extension API.
  const shaderMaterials = new Map();
  const shaderMaterialBindings = new Map();
  const shaderEffectProfiles = new Map();
  const shaderEffectOrder = [];
  const SHADER_ID = /^[a-z0-9][a-z0-9._-]{1,47}$/;
  const SHADER_EFFECTS = new Set(['waterWaves','waterShimmer','colorGrading','warmLighting','terrainDither','waterTint']);
  function registerShaderMaterial(id, descriptor = {}) {
    id = String(id || '').toLowerCase();
    if (!SHADER_ID.test(id)) throw new Error('Shader material ID must be 2-48 lowercase characters.');
    if (shaderMaterials.has(id)) throw new Error('Shader material already registered: ' + id);
    if (!descriptor || typeof descriptor !== 'object') throw new Error('Shader material descriptor must be an object.');
    const hex = value => {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0 || n > 0xffffff) throw new Error('Material colours must be 24-bit integers.');
      return n;
    };
    const colorHex = hex(descriptor.color === undefined ? 0xffffff : descriptor.color);
    const material = new THREE.MeshStandardNodeMaterial({
      color: colorHex,
      emissive: hex(descriptor.emissive === undefined ? 0x000000 : descriptor.emissive),
      emissiveIntensity: Math.max(0, Math.min(4, Number(descriptor.emissiveIntensity) || 0)),
      roughness: Math.max(0.04, Math.min(1, Number(descriptor.roughness) || 0.8)),
      metalness: Math.max(0, Math.min(1, Number(descriptor.metalness) || 0))
    });
    if (hasTSL && typeof TSL.color === 'function') material.colorNode = TSL.color(colorHex);
    else if (typeof THREE.color === 'function') material.colorNode = THREE.color(colorHex);
    shaderMaterials.set(id, material);
    return { id, type: 'MeshStandardNodeMaterial', backend: 'WebGPU' };
  }
  function attachShaderMaterial(mesh, id) {
    const material = shaderMaterials.get(String(id || '').toLowerCase());
    if (!material || !mesh || mesh.isMesh !== true) return false;
    let root = mesh;
    while (root.parent) root = root.parent;
    if (root !== scene) return false;
    if (!shaderMaterialBindings.has(mesh)) shaderMaterialBindings.set(mesh, mesh.material);
    mesh.material = material;
    return true;
  }
  function removeShaderMaterial(id) {
    id = String(id || '').toLowerCase();
    const material = shaderMaterials.get(id);
    if (!material) return false;
    for (const [mesh, original] of shaderMaterialBindings) {
      if (mesh.material === material) mesh.material = original;
      if (mesh.material === original) shaderMaterialBindings.delete(mesh);
    }
    shaderMaterials.delete(id);
    material.dispose();
    return true;
  }
  function applyRegisteredShaderEffects() {
    Object.assign(effects, baseShaderEffects);
    for (const id of shaderEffectOrder) {
      const entry = shaderEffectProfiles.get(id);
      if (entry) effects[entry.effect] = entry.enabled;
    }
  }
  function registerShaderEffect(id, descriptor = {}) {
    id = String(id || '').toLowerCase();
    if (!SHADER_ID.test(id) || shaderEffectProfiles.has(id)) throw new Error('Invalid or duplicate shader effect ID.');
    const effect = String(descriptor.effect || '');
    if (!SHADER_EFFECTS.has(effect)) throw new Error('Unsupported effect. Allowed: ' + Array.from(SHADER_EFFECTS).join(', '));
    const entry = { id, effect, enabled: descriptor.enabled !== false, order: Math.max(-100, Math.min(100, Number(descriptor.order) || 0)) };
    shaderEffectProfiles.set(id, entry);
    shaderEffectOrder.push(id);
    shaderEffectOrder.sort((a,b) => shaderEffectProfiles.get(a).order - shaderEffectProfiles.get(b).order || a.localeCompare(b));
    applyRegisteredShaderEffects();
    return { id, effect, enabled: entry.enabled, order: entry.order };
  }
  function setShaderEffectEnabled(id, enabled) {
    const entry = shaderEffectProfiles.get(String(id || '').toLowerCase());
    if (!entry) return false;
    entry.enabled = !!enabled;
    applyRegisteredShaderEffects();
    return true;
  }
  function removeShaderEffect(id) {
    id = String(id || '').toLowerCase();
    if (!shaderEffectProfiles.delete(id)) return false;
    const index = shaderEffectOrder.indexOf(id);
    if (index >= 0) shaderEffectOrder.splice(index, 1);
    applyRegisteredShaderEffects();
    return true;
  }
  async function validateWGSL(source) {
    const code = String(source || '');
    if (!code.trim() || code.length > 32768) throw new Error('WGSL source must be 1-32768 characters.');
    if (!device || typeof device.createShaderModule !== 'function') throw new Error('WebGPU shader compilation is unavailable.');
    const module = device.createShaderModule({ code, label: 'BoxCraft mod WGSL validation' });
    if (typeof module.getCompilationInfo !== 'function') return { valid: true, diagnostics: [], executed: false };
    const info = await module.getCompilationInfo();
    const diagnostics = (info.messages || []).slice(0, 32).map(item => ({
      type: String(item.type || 'info'), message: String(item.message || '').slice(0, 500),
      lineNum: Number(item.lineNum) || 0, linePos: Number(item.linePos) || 0
    }));
    return { valid: !diagnostics.some(item => item.type === 'error'), diagnostics, executed: false };
  }
  function getShaderModStats() {
    return { materials: shaderMaterials.size, effects: shaderEffectProfiles.size,
      effectOrder: shaderEffectOrder.slice(), wgsl: 'compile-only', maxWGSLBytes: 32768 };
  }

  function renderFrame(frame = {}) {
    if (disposed || deviceLost) return;
    const width = Math.max(1, Math.floor(frame.width || canvas.width || 1));
    const height = Math.max(1, Math.floor(frame.height || canvas.height || 1));
    if (width !== lastWidth || height !== lastHeight) {
      renderer.setSize(width, height, false);
      lastWidth = width;
      lastHeight = height;
    }
    camera.aspect = width / height;
    camera.fov = Number(frame.fov) || 70;
    camera.updateProjectionMatrix();
    const cam = frame.camPos || { x: 0, y: 0, z: 0 };
    const target = frame.targetPos || [cam.x, cam.y, cam.z - 1];
    camera.position.set(cam.x, cam.y, cam.z);
    camera.lookAt(target[0], target[1], target[2]);

    const playerPos = frame.playerPos || cam;
    updateViewModel(frame);
    rebuildCloudField(playerPos);
    const cloudTime = Number(frame.shaderTime) || 0;
    cloudRoot.position.set(
      Math.sin(cloudTime * 0.015) * 4.5,
      0,
      Math.cos(cloudTime * 0.011) * 3.0
    );

    const caveMode = frame.underground === true;
    const underwater = frame.underwater === true;
    const weather = frame.weather || {};
    const weatherIntensity = Number(weather.intensity) || 0;
    const isStorm = weather.type === 'storm';
    const isRain = weather.type === 'rain' || isStorm;
    const isSnow = weather.type === 'snow';

    const time = ((Number(frame.worldTime) || 0) % 1 + 1) % 1;
    const daylight = Math.max(0, Math.min(1, Number(frame.daylight) || 0));
    const smoothstep = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const sunAngle = time * Math.PI * 2;
    const sunHeight = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle);
    const sunZ = -Math.sin(sunAngle) * 0.34 + Math.cos(sunAngle * 2) * 0.05;
    const shadowsActive = !caveMode && !underwater && sunHeight > -0.05 && weatherIntensity < 0.90;

    // Zero-allocation chunk visibility + shadow-frustum caster culling
    const chunkSize = Math.max(1, Number(frame.chunkSize) || 16);
    const pcx = Math.floor(playerPos.x / chunkSize);
    const pcz = Math.floor(playerPos.z / chunkSize);
    const maxChunkDistance = Math.max(1, Number(frame.renderDistance) || 16);
    const maxDistSq = maxChunkDistance * maxChunkDistance + 2;
    for (const entry of chunks.values()) {
      const dx = entry.cx - pcx;
      const dz = entry.cz - pcz;
      const distSq = dx * dx + dz * dz;
      const visible = distSq <= maxDistSq;
      if (entry.solid) {
        entry.solid.visible = visible;
        entry.solid.castShadow = visible && shadowsActive && distSq <= 9;
      }
      if (entry.oreGlow) entry.oreGlow.visible = visible;
      if (entry.glass) entry.glass.visible = visible;
      if (entry.water) entry.water.visible = visible;
    }

    let sky;
    if (weather.lightningFlash > 0) {
      sky = [0.96, 0.98, 1.0];
    } else if (underwater) {
      sky = [0.08, 0.24, 0.38];
    } else if (caveMode) {
      sky = [0.22, 0.25, 0.30];
    } else {
      const baseSky = frame.fogColor || frame.skyMix || [0.56, 0.78, 0.96];
      if (weatherIntensity > 0.01) {
        const stormSky = isSnow ? [0.65, 0.72, 0.80] : [0.36, 0.42, 0.50];
        sky = [
          baseSky[0] * (1 - weatherIntensity) + stormSky[0] * weatherIntensity,
          baseSky[1] * (1 - weatherIntensity) + stormSky[1] * weatherIntensity,
          baseSky[2] * (1 - weatherIntensity) + stormSky[2] * weatherIntensity
        ];
      } else {
        sky = baseSky;
      }
    }
    scene.background.setRGB(sky[0], sky[1], sky[2], THREE.SRGBColorSpace);
    fog.color.setRGB(sky[0], sky[1], sky[2], THREE.SRGBColorSpace);

    // Snap shadow frustum target to shadow texel grid so block shadows never crawl
    const shadowTexel = 56 / 2048;
    const snapX = Math.round(cam.x / shadowTexel) * shadowTexel;
    const snapY = Math.round(Math.max(0, cam.y - 3) / shadowTexel) * shadowTexel;
    const snapZ = Math.round(cam.z / shadowTexel) * shadowTexel;
    sunLight.castShadow = shadowsActive;
    sunLight.target.position.set(snapX, snapY, snapZ);
    sunLight.position.set(
      snapX + sunX * 32,
      snapY + Math.max(5, sunHeight * 32),
      snapZ + sunZ * 32
    );

    const skyOrbitRadius = 132;
    const sunElev = sunHeight * skyOrbitRadius * 0.84;
    sunModel.position.set(
      cam.x + sunX * skyOrbitRadius,
      cam.y + sunElev,
      cam.z + sunZ * skyOrbitRadius
    );
    sunModel.lookAt(cam.x, cam.y, cam.z);
    const sunVisibilityFade = smoothstep(-0.14, 0.14, sunHeight);
    sunModel.visible = !caveMode && !underwater && (weatherIntensity < 0.85) && sunVisibilityFade > 0.01;
    sunCoronaRing.rotation.z = cloudTime * 0.14;
    const twilightFactor = 1 - Math.min(1, Math.abs(sunHeight) / 0.36);
    const twilightBlend = smoothstep(0, 1, twilightFactor);
    sunHaloMat.color.setRGB(1.0, 0.88 - twilightBlend * 0.24, 0.60 - twilightBlend * 0.34);
    sunHaloMat.opacity = 0.82 * sunVisibilityFade;
    sunCoronaMat.opacity = 0.42 * sunVisibilityFade;

    moonModel.position.set(
      cam.x - sunX * skyOrbitRadius,
      cam.y - sunElev,
      cam.z - sunZ * skyOrbitRadius
    );
    moonModel.lookAt(cam.x, cam.y, cam.z);
    const moonVisibilityFade = smoothstep(-0.14, 0.14, -sunHeight);
    moonModel.visible = !caveMode && !underwater && (weatherIntensity < 0.85) && moonVisibilityFade > 0.01;
    moonHaloMat.opacity = 0.76 * moonVisibilityFade;
    moonRimMat.opacity = 0.34 * moonVisibilityFade;

    const nightFactor = smoothstep(0.18, -0.18, sunHeight);
    starDome.position.set(cam.x, cam.y, cam.z);
    starDome.rotation.y = time * Math.PI * 0.4;
    starDome.visible = !caveMode && !underwater && (weatherIntensity < 0.7) && nightFactor > 0.03;
    starMat.opacity = nightFactor * (0.76 + Math.sin(cloudTime * 1.8) * 0.12);

    moonLight.position.set(cam.x - sunX * 28, cam.y + Math.max(6, -sunHeight * 28), cam.z - sunZ * 28);
    moonLight.target.position.set(cam.x, Math.max(0, cam.y - 3), cam.z);
    const brightnessScale = frame.brightnessMode === 'darker' ? 0.78 :
      frame.brightnessMode === 'balanced' ? 0.92 : 1.00;

    // Warm sunlit key vs cool sky-blue shadows (Complementary/BSL color contrast)
    const daylightFactor = smoothstep(0.015, 0.98, daylight);
    if (weather.lightningFlash > 0) {
      sunLight.intensity = 5.2;
      sunLight.color.setRGB(0.92, 0.96, 1.0);
    } else if (underwater) {
      sunLight.intensity = (0.02 + daylightFactor * 0.65) * brightnessScale;
    } else {
      sunLight.intensity = caveMode ? 0.04 : (0.02 + daylightFactor * 2.58) * (1 - weatherIntensity * 0.45) * brightnessScale;
    }
    moonLight.intensity = caveMode ? 0.04 : (0.16 + (1 - daylightFactor) * 0.44) * (underwater ? 0.5 : 1) * brightnessScale;
    moonLight.color.setRGB(0.62, 0.76, 1.0);
    skyFill.intensity = caveMode ? 0.56 : (0.30 + Math.pow(daylightFactor, 0.78) * 0.78) * (underwater ? 0.6 : (1 - weatherIntensity * 0.25)) * brightnessScale;
    skyFill.color.setRGB(
      caveMode ? 0.48 : (underwater ? 0.18 : 0.24 + daylightFactor * 0.48 + twilightBlend * 0.14),
      caveMode ? 0.53 : (underwater ? 0.42 : 0.36 + daylightFactor * 0.50 + twilightBlend * 0.04),
      caveMode ? 0.62 : (underwater ? 0.56 : 0.66 + daylightFactor * 0.32 - twilightBlend * 0.04)
    );
    skyFill.groundColor.setRGB(
      caveMode ? 0.16 : 0.12 + daylightFactor * 0.22,
      caveMode ? 0.18 : 0.14 + daylightFactor * 0.21,
      caveMode ? 0.24 : 0.24 + daylightFactor * 0.14
    );
    if (weather.lightningFlash <= 0) {
      sunLight.color.setRGB(
        caveMode ? 0.28 : (underwater ? 0.28 : 0.58 + daylightFactor * 0.42 + twilightBlend * 0.12 + (effects.warmLighting ? 0.05 : 0)),
        underwater ? 0.52 : (0.60 + daylightFactor * 0.34 - twilightBlend * 0.14 - (effects.warmLighting ? 0.025 : 0)),
        underwater ? 0.64 : (0.76 + daylightFactor * 0.12 - twilightBlend * 0.28 - (effects.warmLighting ? 0.06 : 0))
      );
    }
    scene.environmentIntensity = caveMode ? 0.24 : (underwater ? 0.20 : 0.30 + daylightFactor * 0.22);

    // Sync sky dome, cloud colors, and shader uniforms
    const cloudWarmR = 1.0 - weatherIntensity * 0.42 + twilightBlend * 0.06;
    const cloudWarmG = 1.0 - weatherIntensity * 0.44 - twilightBlend * 0.10;
    const cloudWarmB = 1.0 - weatherIntensity * 0.38 - twilightBlend * 0.18;
    cloudTopMaterial.color.setRGB(
      Math.max(0.22, cloudWarmR * (0.28 + daylightFactor * 0.72)),
      Math.max(0.24, cloudWarmG * (0.30 + daylightFactor * 0.70)),
      Math.max(0.32, cloudWarmB * (0.38 + daylightFactor * 0.62))
    );
    cloudUnderMaterial.color.setRGB(
      Math.max(0.16, (0.68 - weatherIntensity * 0.35) * (0.25 + daylightFactor * 0.75)),
      Math.max(0.18, (0.76 - weatherIntensity * 0.35) * (0.28 + daylightFactor * 0.72)),
      Math.max(0.26, (0.90 - weatherIntensity * 0.30) * (0.36 + daylightFactor * 0.64))
    );

    if (skyDome) {
      skyDome.position.set(cam.x, cam.y, cam.z);
      skyDome.visible = !caveMode && !underwater;
    }
    if (hasTSL && uSunDir) {
      uSunDir.value.set(sunX, sunHeight * 0.84, sunZ).normalize();
      uSkyHorizon.value.setRGB(sky[0], sky[1], sky[2], THREE.SRGBColorSpace);
      const zenithR = Math.max(0.02, sky[0] * (0.34 + twilightBlend * 0.28));
      const zenithG = Math.max(0.04, sky[1] * (0.56 - twilightBlend * 0.10));
      const zenithB = Math.max(0.10, sky[2] * (0.96 - twilightBlend * 0.14));
      uSkyZenith.value.setRGB(zenithR, zenithG, zenithB, THREE.SRGBColorSpace);
      uSunGlowColor.value.setRGB(
        1.0,
        0.86 - twilightBlend * 0.28,
        0.56 - twilightBlend * 0.36,
        THREE.SRGBColorSpace
      );
      uDaylight.value = daylightFactor;
      uTwilight.value = twilightBlend * (1 - weatherIntensity * 0.7);
      uSkySunVisibility.value = sunVisibilityFade * (1 - weatherIntensity * 0.85);
      uWetness.value = isRain ? Math.min(1, weatherIntensity * 1.15) : 0;
      uWindStrength.value = (caveMode || underwater) ? 0.35 : (1.0 + weatherIntensity * 0.85);
    }

    const activeLights = Array.isArray(frame.localLights) ? frame.localLights : [];
    for (let i = 0; i < localLightPool.length; i++) {
      const light = localLightPool[i];
      const source = activeLights[i];
      if (!source) {
        light.visible = false;
        light.intensity = 0;
        continue;
      }
      light.visible = true;
      light.position.set(source.x, source.y, source.z);
      light.color.setHex(Number(source.color) || 0xffaa4c);
      light.distance = Math.max(4, Number(source.range) || 10);
      light.decay = 1.85;
      const isFlame = source.id === 12 || source.id === 102 || source.id === 114;
      const flicker = isFlame
        ? 0.96 + Math.sin(time * 17 + source.x * 2.3 + source.z * 1.7) * 0.035
        : 1;
      light.intensity = Math.max(0, Number(source.intensity) || 24) * flicker;
    }
    sunLight.shadow.camera.updateProjectionMatrix();
    fog.near = underwater ? 1.0 : (caveMode ? 7 : Math.max(0, Number(frame.fogStart) || 0));
    fog.far = underwater
      ? 16.0
      : (caveMode
        ? Math.max(72, Number(frame.fogEnd) || 72)
        : Math.max(fog.near + 1, (Number(frame.fogEnd) || 48) * (1 - weatherIntensity * 0.35)));
    scene.fog = frame.fogEnabled === false ? null : fog;
    updateShaderState(frame);
    renderer.render(scene, camera);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const key of Array.from(chunks.keys())) {
      const parts = key.split(',');
      removeChunk(Number(parts[0]), Number(parts[1]));
    }
    for (const [name, entry] of dynamicLayers) {
      scene.remove(entry.object);
      entry.object.geometry.dispose();
      dynamicLayers.delete(name);
    }
    atlas.dispose();
    normalAtlas.dispose();
    pbrAtlas.dispose();
    studioEnvTexture.dispose();
    playerSkinTexture.dispose();
    oreGlowAtlas.dispose();
    oreGlowMaterial.dispose();
    animalAtlas.dispose();
    if (skyDome) {
      scene.remove(skyDome);
      skyDome.geometry.dispose();
      skyDome.material.dispose();
    }
    cloudTopInstanced.dispose();
    cloudUnderInstanced.dispose();
    cloudSphereGeometry.dispose();
    cloudTopMaterial.dispose();
    cloudUnderMaterial.dispose();
    heldSkinMaterial.dispose();
    heldSleeveMaterial.dispose();
    heldDarkMaterial.dispose();
    for (const material of heldMaterials.values()) material.dispose();
    for (const material of toolVariantMaterials.values()) material.dispose();
    viewModelRoot.traverse(object => { if (object.geometry) object.geometry.dispose(); });
    for (const group of animalActors.values()) disposeAnimalActorGroup(group);
    animalActors.clear();
    for (const mats of animalMaterials.values()) for (const m of mats) m.dispose();
    animalMaterials.clear();
    for (const m of villagerMaterials.values()) m.dispose();
    villagerMaterials.clear();
    for (const layer of playerActorLayers.values()) for (const group of layer.values()) {
      group.traverse(object=>{if(object.geometry)object.geometry.dispose();});
      for (const material of group.userData.materials||[]) material.dispose();
    }
    playerActorLayers.clear();
    camera.remove(viewModelRoot);
    scene.remove(cloudRoot);
    solidMaterial.dispose();
    glassMaterial.dispose();
    sunTex.dispose();
    moonTex.dispose();
    sunHaloTex.dispose();
    moonHaloTex.dispose();
    sunModel.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    moonModel.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    starGeom.dispose();
    starMat.dispose();
    scene.remove(moonLight);
    scene.remove(moonLight.target);
    for (const light of localLightPool) {
      scene.remove(light);
      light.visible = false;
    }
    waterMaterial.dispose();
    actorMaterial.dispose();
    itemDropMaterial.dispose();
    animalMaterial.dispose();
    crackMaterial.dispose();
    bridgeMaterial.dispose();
    for (const material of shaderMaterials.values()) material.dispose();
    shaderMaterials.clear();
    shaderMaterialBindings.clear();
    shaderEffectProfiles.clear();
    shaderEffectOrder.length = 0;
    renderer.dispose();
  }

  return {
    backend: 'WebGPU',
    renderer,
    scene,
    camera,
    syncChunkMesh,
    removeChunk,
    setGeometryLayer: (name, positions, colors, uvs) => setDynamicLayer(name, positions, colors, uvs, actorMaterial, 20),
    setItemDropLayer: (positions, colors, uvs) => setDynamicLayer('itemDrops', positions, colors, uvs, itemDropMaterial, 18),
    setAnimalLayer,
    setAnimalModels,
    setPlayerActorLayer,
    setLineLayer,
    setTextureFilter,
    refreshAtlas,
    setEffects,
    registerShaderMaterial, attachShaderMaterial, removeShaderMaterial,
    registerShaderEffect, setShaderEffectEnabled, removeShaderEffect,
    validateWGSL, getShaderModStats,
    getDeviceInfo: () => ({ ...deviceInfo, deviceLost }),
    renderFrame,
    dispose
  };
}

export const createBoxCraftWebGPURenderer = createPicoCraftWebGPURenderer;

