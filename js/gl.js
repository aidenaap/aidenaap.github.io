// The little WebGL2 both canvases share (rink-scene.js and renderer.js).

export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const pixelRatio = () => Math.min(window.devicePixelRatio || 1, 2);

export function context(canvas, options) {
    const gl = canvas.getContext('webgl2', options);
    if (!gl) throw new Error('WebGL2 unavailable');
    return gl;
}

// Compiles a shader pair. `u` holds every uniform's location by name.
export function program(gl, vertex, fragment) {
    const id = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, `#version 300 es\nprecision highp float;\n${src}`);
        gl.compileShader(s);
        gl.attachShader(id, s);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(id) || gl.getAttachedShaders(id).map((s) => gl.getShaderInfoLog(s)).join('\n'));
    }
    const u = {};
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
        const { name } = gl.getActiveUniform(id, i);
        u[name] = gl.getUniformLocation(id, name);
    }
    return { id, u };
}

// One interleaved float buffer. `sizes` = floats per attribute, in location order (0, 1, 2 …).
export function vertexArray(gl, data, sizes) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const stride = sizes.reduce((a, b) => a + b, 0);
    let at = 0;
    sizes.forEach((n, loc) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride * 4, at * 4);
        at += n;
    });
    return { vao, count: data.length / stride };
}

export function anisotropy(gl, target, max) {
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(target, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(max, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
}
