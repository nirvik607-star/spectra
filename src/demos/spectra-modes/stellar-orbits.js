/**
 * @visualizer Stellar Orbits Matrix v2
 * @rating 4 Stars
 * @feedback 
 * @palette Index: 0
 */
/**
 * stellarOrbitsMatrix_v2.js
 * Spectra v3 Upgraded Batch C Visualizer (v2)
 * Full kinetic orbital system with a central star, nested planets, and independent sub-orbiting moons.
 * Star core scales dynamically to u_dynamicEdge. Orbital speed scales to u_momentum.
 */
export default class StellarOrbitsMatrix_v2 {
    constructor(gl) {
        this.gl = gl;
        this.name = "Stellar Orbits Matrix v2";
        this.rating = 0;
        this.feedback = "";
        this.activePaletteIndex = 0;

        // 3 Dedicated palettes
        this.palettes = [
            // Palette 1: Warm Sand and Ocean Cyan
            [
                [0.15, 0.13, 0.12], // Dark Clay BG
                [0.90, 0.78, 0.55], // Warm Sand Primary
                [0.22, 0.78, 0.85]  // Ocean Cyan Accent
            ],
            // Palette 2: Vivid Rose Reds and Leaf Greens
            [
                [0.08, 0.04, 0.04], // Matte Deep Rose BG
                [0.22, 0.52, 0.28], // Leaf Green Primary
                [0.95, 0.12, 0.18]  // Rose Red Accent
            ],
            // Palette 3: Electric Cobalt and Matte Terracotta
            [
                [0.08, 0.09, 0.12], // Charcoal Indigo BG
                [0.25, 0.45, 0.85], // Electric Cobalt Primary
                [0.78, 0.38, 0.28]  // Matte Terracotta Accent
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
        uniform float u_dynamicEdge;

        uniform vec3 u_palette_bg;
        uniform vec3 u_palette_primary;
        uniform vec3 u_palette_accent;

        // Anti-aliased circle drawer using explicit smoothstep derivatives
        float drawCircle(vec2 uv, vec2 center, float radius) {
            float d = length(uv - center) - radius;
            float aa = 1.5 * fwidth(d);
            return smoothstep(aa, -aa, d);
        }

        // Anti-aliased thin outline circle drawer using fwidth
        float drawRing(vec2 uv, vec2 center, float radius, float thickness) {
            float d = abs(length(uv - center) - radius);
            float aa = 1.5 * fwidth(d);
            return smoothstep(thickness + aa, thickness - aa, d);
        }

        void main() {
            vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution.xy) / u_resolution.y;
            float r = length(uv);

            // Orbit velocity compounds dynamically with u_momentum
            // Settles back to a very slow clockwork glide (0.32 * u_time) in silence
            float baseSpeed = u_time * 0.32 + u_momentum * 1.6;

            // Define planet orbit path radii
            float R1 = 0.26;
            float R2 = 0.44;

            // Planet coordinates
            vec2 p1 = vec2(cos(baseSpeed), sin(baseSpeed)) * R1;
            vec2 p2 = vec2(cos(-baseSpeed * 0.6 + 3.14), sin(-baseSpeed * 0.6 + 3.14)) * R2;

            // Moons coordinates orbiting relative to planets
            // Moons rotate faster around tracking parent bodies
            vec2 m1  = p1 + vec2(cos(baseSpeed * 3.8), sin(baseSpeed * 3.8)) * 0.055;
            vec2 m2  = p2 + vec2(cos(-baseSpeed * 4.6), sin(-baseSpeed * 4.6)) * 0.065;
            vec2 m2b = p2 + vec2(cos(baseSpeed * 2.8 + 1.8), sin(baseSpeed * 2.8 + 1.8)) * 0.045;

            // Body sizes
            // Original orbit math stays intact; only soft-cap the star so spring
            // strikes stay inside the first ring (R1 = 0.26).
            float springDrive = min(max(u_spring_value, 0.0), 2.5);
            float r_star = min(
                0.175,
                0.065 + u_dynamicEdge * 0.045 + springDrive * 0.014
            );
            
            float r_p1 = 0.016 + u_mids * 0.008;
            float r_m1 = 0.006;

            float r_p2 = 0.022 + u_subBass * 0.012;
            float r_m2 = 0.007;
            float r_m2b = 0.005;

            // Evaluate masks
            float mask_star = drawCircle(uv, vec2(0.0), r_star);
            float mask_p1 = drawCircle(uv, p1, r_p1);
            float mask_m1 = drawCircle(uv, m1, r_m1);
            
            float mask_p2 = drawCircle(uv, p2, r_p2);
            float mask_m2 = drawCircle(uv, m2, r_m2);
            float mask_m2b = drawCircle(uv, m2b, r_m2b);

            // Draw clean orbital pathways (rings)
            float ringThickness = 0.0012;
            float path1 = drawRing(uv, vec2(0.0), R1, ringThickness);
            float path2 = drawRing(uv, vec2(0.0), R2, ringThickness);
            float subPath1 = drawRing(uv, p1, 0.055, ringThickness * 0.8);
            float subPath2 = drawRing(uv, p2, 0.065, ringThickness * 0.8);

            // Matte background with radial depth
            vec3 color = mix(u_palette_bg, u_palette_bg * 0.65, r);

            // Layer orbital pathways (matte primary)
            color = mix(color, u_palette_primary * 0.45, path1);
            color = mix(color, u_palette_primary * 0.45, path2);
            color = mix(color, u_palette_primary * 0.35, subPath1);
            color = mix(color, u_palette_primary * 0.35, subPath2);

            // Layer planets (matte primary)
            color = mix(color, u_palette_primary * 0.75, mask_p1);
            color = mix(color, u_palette_primary * 0.75, mask_p2);

            // Layer moons (vibrant accent)
            color = mix(color, u_palette_accent, mask_m1);
            color = mix(color, u_palette_accent, mask_m2);
            color = mix(color, u_palette_accent, mask_m2b);

            // Layer central star core
            color = mix(color, u_palette_primary, mask_star);

            // High-intensity star corona bloom (flashes on beats)
            float coronaGlow = 0.015 / (abs(r - r_star) + 0.015);
            color += u_palette_accent * coronaGlow * (0.7 + u_beat * 0.5);

            // Ambient background flare scaled to u_dynamicEdge
            color += u_palette_primary * (0.025 / (r + 0.16)) * (0.2 + u_dynamicEdge * 0.8);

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
        
        // Pass the new dynamic range compressor uniform
        gl.uniform1f(gl.getUniformLocation(this.program, "u_dynamicEdge"), audioState.u_dynamicEdge);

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
