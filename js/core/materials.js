import * as THREE from 'three';

/** Единое состояние освещения/атмосферы: обновляется из sky.js, читается всеми шейдерами. */
export const env = {
  sunDir: new THREE.Vector3(0.35, 0.8, 0.45).normalize(),
  sunColor: new THREE.Color(0xfff2dd),
  skyColor: new THREE.Color(0x9dc0e8),
  groundColor: new THREE.Color(0x40453c),
  fogColor: new THREE.Color(0xbcd0e0),
  fogDensity: 0.00022,
  night: 0,
  time: 0,
  waterLevel: -7,
};

const U = {
  uSunDir: { value: env.sunDir },
  uSunColor: { value: env.sunColor },
  uSkyColor: { value: env.skyColor },
  uGroundColor: { value: env.groundColor },
  uFogColor: { value: env.fogColor },
  uFogDensity: { value: env.fogDensity },
  uNight: { value: env.night },
  uTime: { value: 0 },
};

const UNIFORMS_GLSL = /* glsl */`
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec3 uGroundColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNight;
`;

const FOG = /* glsl */`
  float fogAmount(float d) {
    float f = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
    return clamp(f, 0.0, 1.0);
  }
`;

const LIGHT = /* glsl */`
  vec3 ambientLight(vec3 n) {
    float dayK = 0.22 + 0.78 * (1.0 - uNight);
    vec3 sky = mix(uSkyColor, vec3(0.86, 0.88, 0.9) * dayK, 0.42);
    vec3 grd = mix(uGroundColor, vec3(0.42, 0.4, 0.34) * dayK, 0.35);
    return mix(grd, sky, n.y * 0.5 + 0.5) * AMBIENT_K;
  }
`;

const BUILDING_VERT = /* glsl */`
  attribute vec3 aInfo;
  varying vec3 vWorld;
  varying vec3 vNrm;
  varying vec3 vCol;
  varying vec3 vInfo;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vNrm = normalize(mat3(modelMatrix) * normal);
    vCol = color;
    vInfo = aInfo;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BUILDING_FRAG = /* glsl */`
  varying vec3 vWorld;
  varying vec3 vNrm;
  varying vec3 vCol;
  varying vec3 vInfo;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 345.45));
    p += dot(p, p + 34.345);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 n = normalize(vNrm);
    float H = max(vInfo.y, 1.0);
    float seed = vInfo.x;
    vec3 base = vCol;
    vec3 emis = vec3(0.0);
    float v = vWorld.y - vInfo.z;
    float detail = 1.0 - smoothstep(90.0, 320.0, length(vWorld - cameraPosition));

    if (n.y > 0.55) {
      base *= 0.60;
      float g = hash21(floor(vWorld.xz * 0.22) + seed);
      base *= mix(0.96, 0.88 + 0.24 * step(0.72, g), detail);
      base *= mix(0.96, 0.94 + 0.12 * hash21(floor(vWorld.xz * 1.7) + seed * 3.1), detail);
    } else {
      float u = abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x;
      base *= mix(0.62, 1.0, smoothstep(0.0, 2.8, v));
      vec2 g = vec2(u / 3.4, v / 3.15);
      vec2 id = floor(g);
      vec2 f = fract(g);
      vec2 fw = fwidth(g);
      // вдали окна сливаются в шум: подмешиваем среднюю яркость вместо мойра
      float cover = 1.0 - smoothstep(0.12, 0.50, max(fw.x, fw.y));
      float winHard = step(0.26, f.x) * step(f.x, 0.74) * step(0.34, f.y) * step(f.y, 0.80);
      float win = mix(0.20, winHard, cover) * step(2.6, v) * step(v, H - 1.9);
      base = mix(base, base * 0.24, win * 0.92);
      float lit = step(0.58, hash21(id + seed * 7.31));
      float warm = hash21(id * 1.7 + seed);
      vec3 lampCol = mix(vec3(1.0, 0.70, 0.34), vec3(1.0, 0.92, 0.74), warm);
      emis += win * lit * uNight * lampCol * 1.8;
    }

    float ao = mix(0.50, 1.0, smoothstep(0.0, 9.0, v));
    float ndl = max(dot(n, uSunDir), 0.0);
    vec3 col = base * (ambientLight(n) * ao + uSunColor * (0.55 * ndl) * ao) + emis;

    float d = length(vWorld - cameraPosition);
    col = mix(col, uFogColor, fogAmount(d));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const FLAT_VERT = /* glsl */`
  varying vec3 vWorld;
  varying vec3 vNrm;
  varying vec3 vCol;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vNrm = normalize(mat3(modelMatrix) * normal);
    vCol = color;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FLAT_FRAG = /* glsl */`
  varying vec3 vWorld;
  varying vec3 vNrm;
  varying vec3 vCol;
  void main() {
    vec3 n = normalize(vNrm);
    float ndl = max(dot(n, uSunDir), 0.0);
    vec3 col = vCol * (ambientLight(n) + uSunColor * (0.55 * ndl));
    float d = length(vWorld - cameraPosition);
    col = mix(col, uFogColor, fogAmount(d));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const AMBIENT_K = '1.05';

export function makeBuildingMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: BUILDING_VERT,
    fragmentShader: `#define AMBIENT_K ${AMBIENT_K}\n${UNIFORMS_GLSL}\n${LIGHT}\n${FOG}\n${BUILDING_FRAG}`,
    vertexColors: true,
    side: THREE.FrontSide,
  });
}

/**
 * Плоский слой (дороги, landuse). `offset` сдвигает слой назад по глубине:
 * нужно, чтобы на дистанции он не мерцал с подложкой и землёй.
 */
export function makeFlatMaterial({ offset = 0 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: FLAT_VERT,
    fragmentShader: `#define AMBIENT_K ${AMBIENT_K}\n${UNIFORMS_GLSL}\n${LIGHT}\n${FOG}\n${FLAT_FRAG}`,
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: offset > 0,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: offset * 2,
  });
}

const BLOCK_VERT = /* glsl */`
  attribute vec3 aInfo;
  varying vec3 vWorld;
  varying vec3 vNrm;
  varying vec3 vCol;
  varying vec3 vInfo;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vNrm = normalize(mat3(modelMatrix) * normal);
    vCol = color;
    vInfo = aInfo;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BLOCK_FRAG = /* glsl */`
  varying vec3 vWorld;
  varying vec3 vNrm;
  varying vec3 vCol;
  varying vec3 vInfo;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 345.45));
    p += dot(p, p + 34.345);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 n = normalize(vNrm);
    float H = max(vInfo.y, 1.0);
    float seed = vInfo.x;
    vec3 base = vCol;
    vec3 emis = vec3(0.0);
    float v = vWorld.y - vInfo.z;

    if (n.y > 0.5) {
      // крыша: свой цвет уже задан, только приглушаем и чуть шумим
      base *= 0.86 + 0.18 * hash21(floor(vWorld.xz * 0.5) + seed);
    } else if (n.y < -0.5) {
      base *= 0.6;
    } else {
      // окна: пиксельная сетка, края жёсткие — никакого мыла
      float u = abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x;
      vec2 g = vec2(u / 3.2, v / 3.0);
      vec2 f = fract(g);
      float win = step(0.24, f.x) * step(f.x, 0.78) * step(0.32, f.y) * step(f.y, 0.80);
      win *= step(2.4, v) * step(v, H - 1.8);
      base = mix(base, base * 0.20, win);
      float lit = step(0.55, hash21(floor(g) + seed * 7.31));
      vec3 lampCol = mix(vec3(1.0, 0.74, 0.36), vec3(1.0, 0.94, 0.78), hash21(floor(g) * 1.7 + seed));
      emis += win * lit * uNight * lampCol * 2.2;
    }

    float ao = mix(0.55, 1.0, smoothstep(0.0, 6.0, v));
    float ndl = max(dot(n, uSunDir), 0.0);
    vec3 col = base * (ambientLight(n) * ao + uSunColor * (0.55 * ndl) * ao) + emis;

    float d = length(vWorld - cameraPosition);
    col = mix(col, uFogColor, fogAmount(d));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Фасад кубического дома: чёткие пиксельные окна, свет в окнах ночью. */
export function makeFacadeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: BLOCK_VERT,
    fragmentShader: `#define AMBIENT_K ${AMBIENT_K}\n${UNIFORMS_GLSL}\n${LIGHT}\n${FOG}\n${BLOCK_FRAG}`,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
}

export function makeWaterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...U,
      uWaterColor: { value: new THREE.Color(0x14283c) },
      uDeepColor: { value: new THREE.Color(0x0a1622) },
    },
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `#define AMBIENT_K ${AMBIENT_K}\n${UNIFORMS_GLSL}\n${FOG}\n` + /* glsl */`
      uniform float uTime;
      uniform vec3 uWaterColor;
      uniform vec3 uDeepColor;
      varying vec3 vWorld;

      void main() {
        vec2 p = vWorld.xz;
        float w1 = sin(p.x * 0.075 + uTime * 0.55);
        float w2 = sin(p.y * 0.098 - uTime * 0.42);
        float w3 = sin((p.x + p.y) * 0.042 + uTime * 0.31);
        float w4 = sin((p.x - p.y) * 0.19 - uTime * 0.9);
        vec3 n = normalize(vec3((w1 * 0.55 + w4 * 0.18) * 0.10, 1.0, (w2 * 0.55 + w3 * 0.25) * 0.10));

        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 3.0);

        vec3 col = mix(uDeepColor, uWaterColor, 0.5 + 0.5 * w3);
        col = mix(col, uSkyColor * 0.85, 0.18 + 0.62 * fres);

        vec3 h = normalize(viewDir + uSunDir);
        float spec = pow(max(dot(n, h), 0.0), 220.0);
        col += uSunColor * spec * 2.2;

        // блики-«дорожка» от солнца и луны
        float glint = pow(max(dot(reflect(-viewDir, n), uSunDir), 0.0), 12.0);
        col += uSunColor * glint * 0.22;

        float d = length(vWorld - cameraPosition);
        col = mix(col, uFogColor, fogAmount(d));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 4,
  });
}

export function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: U.uSunDir,
      uSunColor: U.uSunColor,
      uZenith: { value: new THREE.Color(0x2f6ea8) },
      uHorizon: { value: new THREE.Color(0xc3d8e6) },
      uNight: U.uNight,
      uTime: U.uTime,
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform float uNight;
      uniform float uTime;
      varying vec3 vDir;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.07; a *= 0.5; }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.52));
        col = mix(uHorizon * 0.92, col, smoothstep(-0.10, 0.06, h));

        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sd, 1400.0) * 6.0;
        col += uSunColor * pow(sd, 10.0) * 0.16;

        // облака: только днём, тонкая пелена
        float day = 1.0 - uNight;
        if (h > 0.02) {
          vec2 cp = d.xz / max(h + 0.12, 0.12) * 1.6 + vec2(uTime * 0.004, uTime * 0.0016);
          float c = fbm(cp * 1.4);
          c = smoothstep(0.52, 0.95, c) * smoothstep(0.02, 0.35, h);
          vec3 cloudCol = mix(uHorizon, vec3(1.0), 0.55) * (0.85 + 0.35 * day);
          col = mix(col, cloudCol, c * 0.55 * day);
        }

        // звёзды
        if (uNight > 0.02 && h > 0.0) {
          vec3 sp = d * 340.0;
          vec2 gid = floor(sp.xz * 2.0 + sp.y * 1.7);
          float rnd = hash(gid);
          float star = step(0.9975, rnd) * smoothstep(0.0, 0.25, h);
          float tw = 0.65 + 0.35 * sin(uTime * 2.0 + rnd * 60.0);
          col += vec3(0.9, 0.95, 1.0) * star * tw * uNight * 1.6;
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

export { U as sharedUniforms };
