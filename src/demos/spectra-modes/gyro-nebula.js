/**
 * @visualizer Gyroscopic Nebula Ring
 * @rating 4 Stars
 * @feedback 
 * @palette Index: 0
 */
/**
 * gyroNebula_v1.js
 * Spectra v3 Freestyle Visualizer (3)
 * Nested 3D gyroscopic torus rings wiggling to highs and rotating inside a glowing nebula.
 * Uses raymarching, torus SDFs, 3D normal shading, and ambient occlusion.
 */
export default class GyroNebula_v1 {
    constructor(gl) {
        this.gl = gl;
        this.name = "Gyroscopic Nebula Ring";
        this.rating = 4;
        this.feedback = "";
        this.activePaletteIndex = 0;

        // Custom matte palettes
        this.palettes = [
            // Palette 1: Deep Indigo & Turquoise
            [
                [0.10, 0.08, 0.15], // Matte Indigo BG
                [0.20, 0.60, 0.70], // Muted Turquoise Primary
                [0.35, 0.95, 0.85]  // Electric Mint Accent
            ],
            // Palette 2: Charcoal & Coral Gold
            [
                [0.12, 0.10, 0.10], // Matte Dark Grey BG
                [0.85, 0.40, 0.25], // Copper Orange Primary
                [0.98, 0.75, 0.15]  // Gold Accent
            ],
            // Palette 3: Matte Plum & Orchid Pink
            [
                [0.12, 0.08, 0.12], // Matte Plum BG
                [0.55, 0.35, 0.70], // Purple Primary
                [0.98, 0.50, 0.75]  // Orchid Pink Accent
            ]
        ];

        this.program = null;
        this.vao = null;
        this.vbo = null;

        this.initShaders();
        this.initBuffers();
    }

    initShaders() {
        const gl = this.gl;

        const vsSource = `#version 300 es
        in vec2 a_position;
        out vec2 v_uv;
        void main() {
            v_uv = a_position * 0.5 + 0.5;
            gl_Position = vec4(a_position, 0.0, 1.0);
        }`;

        const fsSource = `#version 300 es
        precision highp float;
        in vec2 v_uv;
        out vec4 fragColor;

        uniform vec2 u_resolution;
        uniform float u_time;
        
        uniform float u_subBass;
        uniform float u_bass;
        uniform float u_mids;
        uniform float u_highs;
        uniform float u_beat;
        uniform float u_spring_value;

        uniform vec3 u_palette_bg;
        uniform vec3 u_palette_primary;
        uniform vec3 u_palette_accent;

        // 3D rotation helper matrices
        mat3 rotX(float a) {
            float c = cos(a), s = sin(a);
            return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
        }
        
        mat3 rotY(float a) {
            float c = cos(a), s = sin(a);
            return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
        }

        mat3 rotZ(float a) {
            float c = cos(a), s = sin(a);
            return mat3(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0);
        }

        // GLSL Simplex 3D noise
        vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
        vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
        float snoise(vec3 v){
            const vec2  C = vec2(1.0/6.0, 1.0/3.0) ;
            const vec4  D = vec4(0.0, 0.5, 1.0, 2.0);
            vec3 i  = floor(v + dot(v, C.yyy) );
            vec3 x0 =   v - i + dot(i, C.xxx) ;
            vec3 g = step(x0.yzx, x0.xyz);
            vec3 l = 1.0 - g;
            vec3 i1 = min( g.xyz, l.zxy );
            vec3 i2 = max( g.xyz, l.zxy );
            vec3 x1 = x0 - i1 + 1.0 * C.xxx;
            vec3 x2 = x0 - i2 + 2.0 * C.xxx;
            vec3 x3 = x0 - D.yyy;
            i = mod(i, 289.0 );
            vec4 p = permute( permute( permute(
                        i.z + vec4(0.0, i1.z, i2.z, 1.0 ))
                    + i.y + vec4(0.0, i1.y, i2.y, 1.0 ))
                    + i.x + vec4(0.0, i1.x, i2.x, 1.0 ));
            float n_ = 1.0/7.0;
            vec3  ns = n_ * D.wyz - D.xzx;
            vec4 j = p - 49.0 * floor(p * ns.z *ns.z);
            vec4 x_ = floor(j * ns.z);
            vec4 y_ = floor(j - 7.0 * x_ );
            vec4 x = x_ *ns.x + ns.yyyy;
            vec4 y = y_ *ns.x + ns.yyyy;
            vec4 h = 1.0 - abs(x) - abs(y);
            vec4 b0 = vec4( x.xy, y.xy );
            vec4 b1 = vec4( x.zw, y.zw );
            vec4 s0 = floor(b0)*2.0 + 1.0;
            vec4 s1 = floor(b1)*2.0 + 1.0;
            vec4 sh = -step(h, vec4(0.0));
            vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy ;
            vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww ;
            vec3 p0 = vec3(a0.xy,h.x);
            vec3 p1 = vec3(a0.zw,h.y);
            vec3 p2 = vec3(a1.xy,h.z);
            vec3 p3 = vec3(a1.zw,h.w);
            vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
            p0 *= norm.x;
            p1 *= norm.y;
            p2 *= norm.z;
            p3 *= norm.w;
            vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
            m = m * m;
            return 42.0 * dot( m*m, vec4( dot(p0,x0), dot(p1,x1),
                                        dot(p2,x2), dot(p3,x3) ) );
        }

        // Procedural Paper Texture
        float hash21(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float proceduralMatteTexture(vec2 uv) {
            vec2 st = uv * 320.0;
            vec2 ip = floor(st);
            vec2 fp = fract(st);
            
            float a = hash21(ip);
            float b = hash21(ip + vec2(1.0, 0.0));
            float c = hash21(ip + vec2(0.0, 1.0));
            float d = hash21(ip + vec2(1.0, 1.0));
            
            vec2 u = fp * fp * (3.0 - 2.0 * fp);
            float noiseVal = mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
            return 0.94 + 0.06 * noiseVal;
        }

        // Torus SDF
        float sdTorus(vec3 p, vec2 t) {
            vec2 q = vec2(length(p.xz) - t.x, p.y);
            return length(q) - t.y;
        }

        // Evaluate Scene Map (3 nested Toruses + center Sphere)
        float getMap(vec3 p) {
            // High frequency wiggles driven by u_highs
            float angle0 = atan(p.z, p.x);
            float wiggle = sin(angle0 * 12.0 + u_time * 8.0) * 0.014 * u_highs;
            float bassKick = u_bass * 0.09 + u_subBass * 0.05;

            // 1. Torus 0 (Outer) - Rotates X & Y
            float rx = u_time * 0.34 + u_spring_value * 0.10 + bassKick;
            float ry = u_time * 0.24;
            vec3 p0 = rotX(rx) * rotY(ry) * p;
            float d0 = sdTorus(p0, vec2(0.8, 0.024 + wiggle));

            // 2. Torus 1 (Middle) - Rotates Y & Z
            float rz = u_time * 0.38 + u_spring_value * 0.07 + bassKick * 0.7;
            vec3 p1 = rotY(-u_time * 0.43) * rotZ(rz) * p;
            float d1 = sdTorus(p1, vec2(0.55, 0.024 + wiggle));

            // 3. Torus 2 (Inner) - Rotates Z & X
            vec3 p2 = rotZ(u_time * 0.48 + u_spring_value * 0.12 + bassKick) * rotX(-u_time * 0.29) * p;
            float d2 = sdTorus(p2, vec2(0.32, 0.024 + wiggle));

            // 4. Center Sphere (scales to bass)
            float sphereRadius = 0.075 + 0.08 * u_bass + 0.03 * u_subBass;
            float d_sphere = length(p) - sphereRadius;

            return min(d_sphere, min(d0, min(d1, d2)));
        }

        // Central difference normal calculation
        vec3 getNormal(vec3 p) {
            const float eps = 0.001;
            const vec3 h = vec3(eps, 0.0, 0.0);
            return normalize(vec3(
                getMap(p + h.xyy) - getMap(p - h.xyy),
                getMap(p + h.yxy) - getMap(p - h.yxy),
                getMap(p + h.yyx) - getMap(p - h.yyx)
            ));
        }

        // Ambient Occlusion
        float getAO(vec3 p, vec3 n) {
            float occ = 0.0;
            float w = 1.0;
            for (int i = 1; i <= 4; ++i) {
                float stepSize = 0.08 * float(i);
                float d = getMap(p + n * stepSize);
                occ += (stepSize - d) * w;
                w *= 0.75;
            }
            return clamp(1.0 - 2.5 * occ, 0.0, 1.0);
        }

        void main() {
            vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution.xy) / u_resolution.y;
            float r = length(uv);

            // 1. Matte Background & Volumetric Nebula Glow
            float grain = proceduralMatteTexture(uv);
            
            // Soft polar warped background nebula
            float nNoise = snoise(vec3(uv * 1.6, u_time * 0.2)) * 0.5 + 0.5;
            float nebulaGlow = exp(-r * r * 1.5) * nNoise * 0.42;

            vec3 color = mix(u_palette_bg, u_palette_bg * 0.65, r) * grain;
            color += u_palette_primary * nebulaGlow * (0.6 + u_mids * 1.0);

            // 2. Projected drop shadow
            float d_shadow = getMap(vec3(uv - vec2(0.045, -0.045), 0.0));
            float shadowMask = smoothstep(-0.02, 0.12, d_shadow);
            color = mix(color * 0.65, color, shadowMask);

            // 3. Camera Setup for Raymarching
            vec3 ro = vec3(0.0, 0.0, -3.8); // Camera looking along Z
            vec3 rd = normalize(vec3(uv, 1.4)); // Field of view perspective

            // 4. Raymarching
            float t = 0.0;
            float maxDist = 8.0;
            bool hit = false;
            
            for (int i = 0; i < 60; ++i) {
                vec3 p = ro + rd * t;
                float d = getMap(p);
                if (d < 0.001) {
                    hit = true;
                    break;
                }
                t += d;
                if (t >= maxDist) break;
            }

            // 5. Lighting & Compositing
            if (hit) {
                vec3 p = ro + rd * t;
                vec3 normal = getNormal(p);
                
                vec3 lightDir = normalize(vec3(-1.0, 1.2, -1.8));
                float diff = max(0.0, dot(normal, lightDir));
                
                // Cel shading (2 transitions)
                float cel = smoothstep(0.0, 0.02, diff) * 0.42 + 
                            smoothstep(0.48, 0.50, diff) * 0.38 + 0.20;

                float ao = getAO(p, normal);

                // Highlight inner sphere vs outer rings
                float depthFactor = smoothstep(-0.1, 0.1, length(p) - 0.2);
                vec3 geometryColor = mix(u_palette_accent, u_palette_primary, depthFactor);
                
                vec3 shaded = geometryColor * cel * ao;

                // Soft specular light highlight
                float spec = pow(max(0.0, dot(normal, lightDir)), 14.0) * 0.35;
                shaded += vec3(1.0) * spec;

                // Fog fade out
                color = mix(shaded, color, smoothstep(2.5, 6.0, t));
            }

            // Soft central ambient spotlight
            float spot = exp(-dot(uv, uv) / 0.20);
            color += u_palette_accent * spot * (0.05 + u_subBass * 0.15);

            fragColor = vec4(color, 1.0);
        }`;

        const vs = this.compileShader(gl.VERTEX_SHADER, vsSource);
        const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSource);

        this.program = gl.createProgram();
        gl.attachShader(this.program, vs);
        gl.attachShader(this.program, fs);
        gl.linkProgram(this.program);

        if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
            const info = gl.getProgramInfoLog(this.program);
            gl.deleteProgram(this.program);
            this.program = null;
            throw new Error(`Could not link WebGL2 program:\n${info}`);
        }

        gl.deleteShader(vs);
        gl.deleteShader(fs);
    }

    initBuffers() {
        const gl = this.gl;

        const vertices = new Float32Array([
            -1.0, -1.0,
             1.0, -1.0,
            -1.0,  1.0,
            -1.0,  1.0,
             1.0, -1.0,
             1.0,  1.0
        ]);

        this.vao = gl.createVertexArray();
        this.vbo = gl.createBuffer();

        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

        const posAttr = gl.getAttribLocation(this.program, "a_position");
        gl.enableVertexAttribArray(posAttr);
        gl.vertexAttribPointer(posAttr, 2, gl.FLOAT, false, 0, 0);

        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }

    compileShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const info = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(`Shader compilation error (${type}):\n${info}`);
        }
        return shader;
    }

    cyclePalette() {
        this.activePaletteIndex = (this.activePaletteIndex + 1) % this.palettes.length;
        return this.activePaletteIndex;
    }

    render(gl, audioState, springState, dt, time) {
        if (!this.program) return;

        gl.useProgram(this.program);
        gl.bindVertexArray(this.vao);

        gl.uniform2f(gl.getUniformLocation(this.program, "u_resolution"), gl.canvas.width, gl.canvas.height);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_time"), time);

        gl.uniform1f(gl.getUniformLocation(this.program, "u_subBass"), audioState.subBass);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_bass"), audioState.bass);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_mids"), audioState.mids);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_highs"), audioState.highs);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_beat"), audioState.isBeat ? 1.0 : 0.0);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_spring_value"), springState.position);

        const palette = this.palettes[this.activePaletteIndex];
        gl.uniform3fv(gl.getUniformLocation(this.program, "u_palette_bg"), palette[0]);
        gl.uniform3fv(gl.getUniformLocation(this.program, "u_palette_primary"), palette[1]);
        gl.uniform3fv(gl.getUniformLocation(this.program, "u_palette_accent"), palette[2]);

        gl.drawArrays(gl.TRIANGLES, 0, 6);

        gl.bindVertexArray(null);
        gl.useProgram(null);
    }

    destroy() {
        const gl = this.gl;
        if (this.vbo) gl.deleteBuffer(this.vbo);
        if (this.vao) gl.deleteVertexArray(this.vao);
        if (this.program) gl.deleteProgram(this.program);
    }
}
