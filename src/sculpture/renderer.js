import vertexSource from './petal.vert?raw'
import fragmentSource from './glass.frag?raw'

const PETALS = 15
const ROWS = 76
const SIDES = 62

// All petals reuse a single indexed surface. Only uniforms change between frames.
function makeMesh(gl) {
  const faces = []
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < SIDES; x++) {
      const v = y * (SIDES + 1) + x
      const next = v + SIDES + 1
      faces.push(v, next, v + 1, v + 1, next, next + 1)
    }
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(faces), gl.STATIC_DRAW)
  return faces.length
}

function compile(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
  return shader
}

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' })
  if (!gl) return null
  const program = gl.createProgram()
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const location = (name) => gl.getUniformLocation(program, name)
  const angles = location('angles')
  const material = location('weights')
  const phase = location('phase')
  const contact = location('contact')
  const pulse = location('pulse')
  const lamp = location('lamp')
  gl.uniform3f(location('mesh'), ROWS, SIDES, PETALS)
  gl.enable(gl.DEPTH_TEST)
  const count = makeMesh(gl)
  return {
    resize(pixels) {
      const size = Math.round(pixels)
      if (canvas.width === size && canvas.height === size) return
      canvas.width = canvas.height = size
      gl.viewport(0, 0, canvas.width, canvas.height)
    },
    draw(rotation, mode, seconds, x = 0, y = 0, pressure = 0, hover = 0, origin = 0, age = 1) {
      gl.uniform2f(pulse, origin, age)
      gl.uniform2f(contact, pressure, hover)
      gl.uniform2f(lamp, x, -y)
      gl.uniform3fv(angles, rotation)
      gl.uniform4fv(material, mode)
      gl.uniform1f(phase, seconds)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, PETALS)
    },
  }
}
