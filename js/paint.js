// Draws the surface and the dots. Positions arrive in CSS pixels.
// One dot is x, y, depth, radius, r, g, b. One corner of the surface is x, y, depth, height.
export const DOT = 7;

const DOT_VERTEX = `
attribute vec4 dot; attribute vec3 color;
uniform vec2 size; uniform float ratio;
varying vec3 fill; varying float half_;
void main() {
  gl_Position = vec4(dot.x / size.x * 2. - 1., 1. - dot.y / size.y * 2., dot.z, 1.);
  half_ = dot.w * ratio + 1.;
  gl_PointSize = half_ * 2.;
  fill = color;
}`;
const DOT_FRAGMENT = `
precision mediump float;
varying vec3 fill; varying float half_;
void main() {
  float d = length(gl_PointCoord - .5) * 2. * half_;
  float a = clamp(half_ - .5 - d, 0., 1.) * clamp((half_ - 1.) * 2., 0., 1.);
  gl_FragColor = vec4(fill * a, a);
}`;
const SURFACE_VERTEX = `
attribute vec4 corner;
uniform vec2 size;
varying highp float height;
void main() {
  gl_Position = vec4(corner.x / size.x * 2. - 1., 1. - corner.y / size.y * 2., corner.z, 1.);
  height = corner.w;
}`;
// Contour lines, drawn per pixel so they stay sharp from any side. Every fourth one is heavier, as on a map.
const SURFACE_FRAGMENT = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
varying highp float height;
uniform float strength, levels, weight, edge, phase, traced, trace;
uniform vec3 above, below, traceAbove, traceBelow;
uniform vec4 quiet[8]; uniform int boxes;
void main() {
  float level = height * levels + phase;
  float slope = max(fwidth(level), 1e-5);
  float heavy = mod(floor(level + .5), 4.) < .5 ? 1.9 : 1.;
  float away = abs(fract(level - .5) - .5) / slope;
  float a = (1. - smoothstep(weight * heavy * .5 - .5, weight * heavy * .5 + .5, away)) * strength;
  // The one line at the height the visitor points at.
  float apart = abs(height - traced) * levels / slope;
  float on = (1. - smoothstep(weight * 1.65 - .5, weight * 1.65 + .5, apart)) * trace * strength;
  a = max(a * (1. - trace * .3), on);
  // Faint behind the words: each box is left, bottom, right, top.
  for (int i = 0; i < 8; i++) {
    if (i >= boxes) break;
    vec2 out_ = max(max(quiet[i].xy - gl_FragCoord.xy, gl_FragCoord.xy - quiet[i].zw), 0.);
    a *= clamp(length(out_) / 40., 0., 1.);
  }
  vec3 ink = gl_FragCoord.y > edge ? mix(above, traceAbove, on) : mix(below, traceBelow, on);
  gl_FragColor = vec4(ink * a, a);
}`;

export function makePainter(canvas, triangles) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  return gl ? withWebGL(canvas, gl, triangles) : withCanvas(canvas);
}

function withWebGL(canvas, gl, triangles) {
  let dots, surface, dotBuffer, cornerBuffer, indexBuffer, lines, ratio = 1, width = 1, height = 1;

  function program(vertex, fragment) {
    const made = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source.trim());
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(made, shader);
    }
    gl.linkProgram(made);
    return made;
  }

  /** Where the values of a program go. Asked once, because asking is slow. */
  function places(made) {
    const found = { program: made };
    for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(made, i);
      found[name.replace('[0]', '')] = gl.getUniformLocation(made, name);
    }
    for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_ATTRIBUTES); i++) {
      const { name } = gl.getActiveAttrib(made, i);
      found[name] = gl.getAttribLocation(made, name);
    }
    return found;
  }

  function setUp() {
    lines = gl.getExtension('OES_standard_derivatives');
    dots = places(program(DOT_VERTEX, DOT_FRAGMENT));
    if (lines) surface = places(program(SURFACE_VERTEX, SURFACE_FRAGMENT));
    [dotBuffer, cornerBuffer, indexBuffer] = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    gl.enable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.polygonOffset(1.5, 3);
  }
  setUp();
  canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', setUp);


  return {
    flat: !lines,
    resize(w, h, sharp) {
      ratio = Math.min(window.devicePixelRatio || 1, sharp);
      [width, height] = [w, h];
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    clear() {
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    /** `edge` is the height on screen where the ground changes colour, and the ink with it. */
    surface(corners, { strength, levels, weight, edge, above, below, boxes, phase, trace }) {
      if (!lines || strength <= 0) return;
      gl.useProgram(surface.program);
      gl.uniform2f(surface.size, width, height);
      gl.uniform1f(surface.strength, strength);
      gl.uniform1f(surface.levels, levels);
      gl.uniform1f(surface.phase, phase);
      gl.uniform1f(surface.traced, trace.height);
      gl.uniform1f(surface.trace, trace.shown);
      gl.uniform3fv(surface.traceAbove, trace.above);
      gl.uniform3fv(surface.traceBelow, trace.below);
      gl.uniform1f(surface.weight, weight * ratio);
      gl.uniform1f(surface.edge, (height - edge) * ratio);
      const quiet = new Float32Array(32).fill(-1e5);
      boxes.slice(0, 8).forEach((box, i) => quiet.set([box.left, height - box.bottom, box.right, height - box.top].map((edge) => edge * ratio), i * 4));
      gl.uniform4fv(surface.quiet, quiet);
      gl.uniform1i(surface.boxes, Math.min(8, boxes.length));
      gl.uniform3fv(surface.above, above);
      gl.uniform3fv(surface.below, below);
      gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, corners, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(surface.corner);
      gl.vertexAttribPointer(surface.corner, 4, gl.FLOAT, false, 0, 0);
      // First only the depth, so hills hide what is behind them; then the lines.
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.colorMask(false, false, false, false);
      gl.drawElements(gl.TRIANGLES, triangles.length, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.drawElements(gl.TRIANGLES, triangles.length, gl.UNSIGNED_SHORT, 0);
    },
    dots(data, count) {
      if (!count) return;
      gl.depthMask(false);
      gl.useProgram(dots.program);
      gl.uniform2f(dots.size, width, height);
      gl.uniform1f(dots.ratio, ratio);
      gl.bindBuffer(gl.ARRAY_BUFFER, dotBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * DOT), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(dots.dot);
      gl.enableVertexAttribArray(dots.color);
      gl.vertexAttribPointer(dots.dot, 4, gl.FLOAT, false, DOT * 4, 0);
      gl.vertexAttribPointer(dots.color, 3, gl.FLOAT, false, DOT * 4, 16);
      gl.drawArrays(gl.POINTS, 0, count);
    },
  };
}

/** Dots only, for browsers without WebGL. */
function withCanvas(canvas) {
  const pen = canvas.getContext('2d');
  let width = 1, height = 1;
  return {
    flat: true,
    resize(w, h, sharp) {
      const ratio = Math.min(window.devicePixelRatio || 1, sharp, 1.5);
      [width, height] = [w, h];
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    },
    clear: () => pen.clearRect(0, 0, width, height),
    surface() {},
    dots(data, count) {
      for (let i = 0; i < count; i++) {
        const o = i * DOT;
        pen.fillStyle = `rgb(${data[o + 4] * 255} ${data[o + 5] * 255} ${data[o + 6] * 255})`;
        pen.beginPath();
        pen.arc(data[o], data[o + 1], data[o + 3], 0, 7);
        pen.fill();
      }
    },
  };
}
