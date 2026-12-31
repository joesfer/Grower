/*
 * Draws the scene with WebGL 2: the tubes, the surface they grow on, and the attractors, with a light that casts shadows.
 */
import { type Camera, lookAt, type Matrix, multiply, orthographic } from "./camera.ts";
import type { Vector } from "./grower.ts";

const SHADOW_MAP_SIZE = 2048;
const FLOATS_PER_VERTEX = 7; // position, normal, lightness

const SHADED_VERTEX = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in float lightness;
uniform mat4 viewProjection, lightMatrix;
out vec3 worldPosition, worldNormal, shadowPosition;
out float vertexLightness;
void main() {
	worldPosition = position;
	worldNormal = normal;
	vertexLightness = lightness;
	shadowPosition = (lightMatrix * vec4(position, 1.0)).xyz * 0.5 + 0.5;
	gl_Position = viewProjection * vec4(position, 1.0);
}`;

const SHADED_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 worldPosition, worldNormal, shadowPosition;
in float vertexLightness;
uniform vec3 eye, lightDirection, baseColor, background;
uniform float shininess, fadeRadius;
uniform sampler2DShadow shadowMap;
out vec4 color;

float lit() {
	float sum = 0.0;
	float texel = 1.0 / float(textureSize(shadowMap, 0).x);
	for (int y = -2; y <= 2; y++) {
		for (int x = -2; x <= 2; x++) sum += texture(shadowMap, vec3(shadowPosition.xy + vec2(x, y) * texel * 1.5, shadowPosition.z - 0.002));
	}
	return sum / 25.0;
}

void main() {
	if (fadeRadius > 0.0) { // the ground, which fades into the background
		float fade = smoothstep(fadeRadius, 0.0, length(worldPosition.xz));
		color = vec4(background * (1.0 - 0.45 * fade * (1.0 - lit())), 1.0);
		return;
	}
	vec3 view = normalize(eye - worldPosition);
	vec3 n = normalize(worldNormal);
	if (dot(n, view) < 0.0) n = -n;
	float facing = max(dot(n, lightDirection), 0.0);
	float direct = facing * lit();
	vec3 ambient = mix(vec3(0.30, 0.28, 0.27), vec3(0.62, 0.64, 0.68), n.y * 0.5 + 0.5);
	vec3 albedo = baseColor * mix(0.12, 1.0, vertexLightness);
	float rim = pow(1.0 - max(dot(n, view), 0.0), 4.0);
	float highlight = pow(max(dot(n, normalize(lightDirection + view)), 0.0), 70.0) * direct + 0.12 * rim;
	color = vec4(pow(albedo * (ambient + 1.5 * direct) + shininess * highlight, vec3(1.0 / 2.2)), 1.0);
}`;

const DEPTH_VERTEX = `#version 300 es
layout(location = 0) in vec3 position;
uniform mat4 lightMatrix;
void main() { gl_Position = lightMatrix * vec4(position, 1.0); }`;

const DEPTH_FRAGMENT = `#version 300 es
void main() {}`;

const POINT_VERTEX = `#version 300 es
layout(location = 0) in vec3 position;
uniform mat4 viewProjection;
uniform float size;
void main() {
	gl_Position = viewProjection * vec4(position, 1.0);
	gl_Position.z -= 0.002 * gl_Position.w;
	gl_PointSize = size;
}`;

const POINT_FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 pointColor;
out vec4 color;
void main() {
	if (length(gl_PointCoord - 0.5) > 0.5) discard;
	color = vec4(pointColor, 1.0);
}`;

class Program {
	private readonly program: WebGLProgram;
	private readonly locations = new Map<string, WebGLUniformLocation | null>();
	private readonly gl: WebGL2RenderingContext;

	constructor(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
		this.gl = gl;
		this.program = gl.createProgram();
		for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
			const shader = gl.createShader(type)!;
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			gl.attachShader(this.program, shader);
		}
		gl.linkProgram(this.program);
		if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
			const logs = gl.getAttachedShaders(this.program)!.map((shader) => gl.getShaderInfoLog(shader));
			throw new Error(`${gl.getProgramInfoLog(this.program)} ${logs.join(" ")}`);
		}
	}

	use(uniforms: Record<string, number | Vector | Matrix>): void {
		const { gl } = this;
		gl.useProgram(this.program);
		for (const [name, value] of Object.entries(uniforms)) {
			if (!this.locations.has(name)) this.locations.set(name, gl.getUniformLocation(this.program, name));
			const location = this.locations.get(name)!;
			if (typeof value === "number") gl.uniform1f(location, value);
			else if (value.length === 3) gl.uniform3fv(location, value);
			else gl.uniformMatrix4fv(location, false, value as Matrix);
		}
	}
}

/** Vertices and triangles in the memory of the GPU */
class Geometry {
	count = 0;
	private readonly gl: WebGL2RenderingContext;
	private readonly vertexArray: WebGLVertexArrayObject;
	private readonly vertexBuffer: WebGLBuffer;
	private readonly indexBuffer: WebGLBuffer;

	constructor(gl: WebGL2RenderingContext) {
		this.gl = gl;
		this.vertexArray = gl.createVertexArray();
		this.vertexBuffer = gl.createBuffer();
		this.indexBuffer = gl.createBuffer();
		gl.bindVertexArray(this.vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
		[3, 3, 1].forEach((size, i) => {
			gl.enableVertexAttribArray(i);
			gl.vertexAttribPointer(i, size, gl.FLOAT, false, 4 * FLOATS_PER_VERTEX, [0, 12, 24][i]);
		});
	}

	set(positions: ArrayLike<number>, normals: ArrayLike<number> | null, lightness: ArrayLike<number> | null, triangles: Uint32Array | null): void {
		const { gl } = this;
		const vertexCount = positions.length / 3;
		const data = new Float32Array(FLOATS_PER_VERTEX * vertexCount);
		for (let i = 0; i < vertexCount; i++) {
			for (let k = 0; k < 3; k++) {
				data[FLOATS_PER_VERTEX * i + k] = positions[3 * i + k];
				if (normals) data[FLOATS_PER_VERTEX * i + 3 + k] = normals[3 * i + k];
			}
			data[FLOATS_PER_VERTEX * i + 6] = lightness ? lightness[i] : 1;
		}
		gl.bindVertexArray(this.vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
		if (triangles) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.DYNAMIC_DRAW);
		this.count = triangles ? triangles.length : vertexCount;
	}

	drawTriangles(): void {
		this.gl.bindVertexArray(this.vertexArray);
		this.gl.drawElements(this.gl.TRIANGLES, this.count, this.gl.UNSIGNED_INT, 0);
	}

	drawPoints(): void {
		this.gl.bindVertexArray(this.vertexArray);
		this.gl.drawArrays(this.gl.POINTS, 0, this.count);
	}
}

export interface View {
	camera: Camera;
	showSurface: boolean;
	showAttractors: boolean;
	showStart: boolean;
}

export class Renderer {
	readonly tubes: Geometry;
	readonly surface: Geometry;
	readonly attractors: Geometry;
	readonly start: Geometry;
	private readonly ground: Geometry;
	private readonly gl: WebGL2RenderingContext;
	private readonly canvas: HTMLCanvasElement;
	private readonly shaded: Program;
	private readonly depth: Program;
	private readonly points: Program;
	private readonly shadowFramebuffer: WebGLFramebuffer;
	private center: Vector = [0, 0, 0];
	private radius = 1;

	constructor(canvas: HTMLCanvasElement) {
		const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true });
		if (!gl) throw new Error("This page needs WebGL 2, which this browser doesn't have or has switched off");
		this.gl = gl;
		this.canvas = canvas;
		this.shaded = new Program(gl, SHADED_VERTEX, SHADED_FRAGMENT);
		this.depth = new Program(gl, DEPTH_VERTEX, DEPTH_FRAGMENT);
		this.points = new Program(gl, POINT_VERTEX, POINT_FRAGMENT);
		this.tubes = new Geometry(gl);
		this.surface = new Geometry(gl);
		this.attractors = new Geometry(gl);
		this.start = new Geometry(gl);
		this.ground = new Geometry(gl);

		// The only texture, always bound to the first unit
		gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
		gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		this.shadowFramebuffer = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFramebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
		gl.enable(gl.DEPTH_TEST);
	}

	/** Fits the light and the ground to a model, from the center and radius of a sphere around it, and its lowest height. */
	setBounds(center: Vector, radius: number, floor: number): void {
		this.center = center;
		this.radius = radius;
		const size = 4 * radius;
		this.ground.set(
			[-size, floor, -size, size, floor, -size, size, floor, size, -size, floor, size],
			null, null, new Uint32Array([0, 2, 1, 0, 3, 2]),
		);
	}

	render({ camera, showSurface, showAttractors, showStart }: View): void {
		const { gl, canvas, center, radius } = this;
		const lightDirection: Vector = [-0.4, 0.8, 0.45]; // length 1, to within 1%
		const lightEye = center.map((x, k) => x + 4 * radius * lightDirection[k]) as Vector;
		const lightMatrix = multiply(orthographic(1.6 * radius, radius, 8 * radius), lookAt(lightEye, center));

		gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFramebuffer);
		gl.viewport(0, 0, SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
		gl.clear(gl.DEPTH_BUFFER_BIT);
		this.depth.use({ lightMatrix });
		this.tubes.drawTriangles();
		if (showSurface) this.surface.drawTriangles();

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, canvas.width, canvas.height);
		const background: Vector = [0.93, 0.93, 0.92];
		gl.clearColor(...background, 1);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		const viewProjection = camera.viewProjection(canvas.width / canvas.height);
		const uniforms = { viewProjection, lightMatrix, lightDirection, background, eye: camera.eye(), fadeRadius: 0 };

		// The ground can't be seen from below
		if (camera.pitch > 0) {
			this.shaded.use({ ...uniforms, fadeRadius: 3 * radius });
			this.ground.drawTriangles();
		}
		this.shaded.use({ ...uniforms, baseColor: [0.5, 0.025, 0.02], shininess: 0.6 });
		this.tubes.drawTriangles();
		if (showSurface) {
			this.shaded.use({ baseColor: [0.62, 0.6, 0.56], shininess: 0.03 });
			this.surface.drawTriangles();
		}
		const pixel = canvas.height / 500;
		if (showAttractors) {
			this.points.use({ viewProjection, pointColor: [0.1, 0.55, 0.6], size: 3 * pixel });
			this.attractors.drawPoints();
		}
		if (showStart) {
			this.points.use({ viewProjection, pointColor: [0.1, 0.35, 0.85], size: 9 * pixel });
			this.start.drawPoints();
		}
	}
}
