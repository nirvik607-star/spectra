/**
 * @visualizer Harmonic Flow Fields
 * @rating 5 Stars
 * @feedback 
 * @palette Index: 0
 */
/**
 * harmonicFlow.js
 * Spectra v3 Visualizer Module
 * Continuous horizontal flow lines evaluated using 3D Simplex noise, vertical accordion compression, and drifting spotlights.
 */
export default class HarmonicFlow {
    constructor(gl) {
        this.gl = gl;
        this.name = "Harmonic Flow Fields";
        this.rating = 0;
        this.feedback = "";
        this.activePaletteIndex = 0;

        // Curated matte palettes
        this.palettes = [
            // Muted Gold & Ash
            [
                [0.09, 0.09, 0.10], // Matte Charcoal BG
                [0.45, 0.40, 0.32], // Muted Bronze-Gold
                [0.94, 0.88, 0.80]  // Soft Champagne Accent
            ],
            // Orchid Horizon
            [
                [0.10, 0.08, 0.11], // Matte Plum-Black BG
                [0.52, 0.36, 0.48], // Muted Orchid Purple
                [0.96, 0.82, 0.90]  // Pastel Pearl Lavender Accent
            ],
            // Atlantic Mist
            [
                [0.08, 0.10, 0.11], // Matte Atlantic Slate BG
                [0.34, 0.46, 0.50], // Muted Atlantic Blue
                [0.82, 0.92, 0.94]  // Soft Seafoam Mist Accent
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
        uniform float u_momentum;
        uniform float u_spring_value;

        uniform vec3 u_palette_bg;
        uniform vec3 u_palette_primary;
        uniform vec3 u_palette_accent;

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

        void main() {
            vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution.xy) / u_resolution.y;

            // Offset parameters driven by momentum and spring physics
            float xOffset = u_time * (0.15 + u_momentum * 0.3);
            float yCompress = 1.0 + u_spring_value * 0.8;

            // Evaluate 3D Simplex noise
            float noiseVal = snoise(vec3(uv.x * 1.2 - xOffset, uv.y * 1.8, u_time * 0.15));

            // Grid compression
            float gridSin = sin(uv.y * 24.0 * yCompress + noiseVal * (3.0 + u_bass * 2.0));
            
            // Render thin strands
            float lineGlow = smoothstep(0.96, 0.99, abs(gridSin));
            
            // Vignette fade out on top/bottom
            lineGlow *= exp(-abs(uv.y) * 2.2);

            // Dynamic spotlights
            vec2 spotA = vec2(cos(u_time * 0.5) * 0.5, sin(u_time * 0.4) * 0.2);
            vec2 spotB = vec2(sin(-u_time * 0.4) * 0.6, cos(u_time * 0.3) * 0.2);

            // Light masks
            float lightA = exp(-dot(uv - spotA, uv - spotA) / 0.15);
            float lightB = exp(-dot(uv - spotB, uv - spotB) / 0.20);

            // Background mix
            float dist = length(uv);
            vec3 color = mix(u_palette_bg, u_palette_bg * 0.65, dist);

            // Add primary grid base
            color += u_palette_primary * lineGlow * 0.35;

            // Illuminate segments using spot accent colors
            color += u_palette_accent * lineGlow * lightA * (0.8 + u_highs * 0.6);
            color += u_palette_accent * lineGlow * lightB * (0.8 + u_mids * 0.6);
            
            // Soft sub-bass ambient glow
            color += u_palette_primary * (0.02 / (dist + 0.18)) * (0.5 + u_subBass * 0.8);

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
        gl.uniform1f(gl.getUniformLocation(this.program, "u_momentum"), audioState.momentum);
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
