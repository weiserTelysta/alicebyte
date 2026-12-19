import { fragmentSource, vertexSource } from './shaders'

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
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(faces), gl.STATIC_DRAW)
  return { buffer, count: faces.length }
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
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource)
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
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
  const { buffer, count } = makeMesh(gl)
  let disposed = false
  return {
    resize(pixels) {
      const size = Math.round(pixels)
      if (canvas.width === size && canvas.height === size) return
      canvas.width = canvas.height = size
      gl.viewport(0, 0, canvas.width, canvas.height)
    },
    draw(rotation, mode, seconds, x = 0, y = 0, pressure = 0, hover = 0, origin = 0, age = 1) {
      if (disposed) return
      gl.uniform2f(pulse, origin, age)
      gl.uniform2f(contact, pressure, hover)
      gl.uniform2f(lamp, x, -y)
      gl.uniform3fv(angles, rotation)
      gl.uniform4fv(material, mode)
      gl.uniform1f(phase, seconds)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, PETALS)
    },
    dispose() {
      if (disposed) return
      disposed = true
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.useProgram(null)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
