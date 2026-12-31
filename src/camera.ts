/*
 * A camera that orbits around a point, and the matrices for WebGL (in column order).
 */
import type { Mesh } from "./mesh.ts";
import type { Vector } from "./grower.ts";

export type Matrix = Float32Array;

export const subtract = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector, b: Vector): Vector =>
	[a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalized = (v: Vector): Vector => {
	const length = Math.hypot(...v);
	return [v[0] / length, v[1] / length, v[2] / length];
};

export function multiply(a: Matrix, b: Matrix): Matrix {
	const result = new Float32Array(16);
	for (let column = 0; column < 4; column++) {
		for (let row = 0; row < 4; row++) {
			for (let k = 0; k < 4; k++) result[4 * column + row] += a[4 * k + row] * b[4 * column + k];
		}
	}
	return result;
}

/** Axes of a view: right, up, and backwards */
function viewAxes(eye: Vector, target: Vector): [Vector, Vector, Vector] {
	const back = normalized(subtract(eye, target));
	const right = normalized(cross([0, 1, 0], back));
	return [right, cross(back, right), back];
}

export function lookAt(eye: Vector, target: Vector): Matrix {
	const [x, y, z] = viewAxes(eye, target);
	return new Float32Array([
		x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
	]);
}

export function orthographic(size: number, near: number, far: number): Matrix {
	return new Float32Array([
		1 / size, 0, 0, 0, 0, 1 / size, 0, 0, 0, 0, 2 / (near - far), 0, 0, 0, (far + near) / (near - far), 1,
	]);
}

function perspective(slope: number, aspect: number, near: number, far: number): Matrix {
	return new Float32Array([
		1 / (slope * aspect), 0, 0, 0, 0, 1 / slope, 0, 0,
		0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0,
	]);
}

export class Camera {
	target: Vector = [0, 0, 0];
	distance = 3;
	/** Rotation around the vertical axis, and height angle, in radians */
	yaw = 0;
	pitch = 0.15;
	/** Tangent of half of the vertical field of view */
	private readonly slope = 0.3;

	eye(): Vector {
		const horizontal = this.distance * Math.cos(this.pitch);
		return [
			this.target[0] + horizontal * Math.sin(this.yaw),
			this.target[1] + this.distance * Math.sin(this.pitch),
			this.target[2] + horizontal * Math.cos(this.yaw),
		];
	}

	viewProjection(aspect: number): Matrix {
		const projection = perspective(this.slopeFor(aspect), aspect, this.distance / 20, this.distance * 20);
		return multiply(projection, lookAt(this.eye(), this.target));
	}

	/** Direction of the ray through a point of the image. x and y go from -1 to 1, and y points up. */
	ray(x: number, y: number, aspect: number): Vector {
		const [right, up, back] = viewAxes(this.eye(), this.target);
		const slope = this.slopeFor(aspect);
		return [0, 1, 2].map((k) => right[k] * x * slope * aspect + up[k] * y * slope - back[k]) as Vector;
	}

	/** Keeps the model in view when the image is narrow */
	private slopeFor(aspect: number): number {
		return this.slope / Math.min(1, aspect);
	}
}

/** First point where a ray meets the mesh, or null. */
export function intersect(mesh: Mesh, origin: Vector, direction: Vector): Vector | null {
	const { positions, triangles } = mesh;
	const vertex = (i: number): Vector => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
	let nearest = Infinity;
	for (let t = 0; t < triangles.length; t += 3) {
		// Solve origin + distance * direction = a + u * ab + v * ac with Cramer's rule
		const a = vertex(triangles[t]);
		const ab = subtract(vertex(triangles[t + 1]), a);
		const ac = subtract(vertex(triangles[t + 2]), a);
		const p = cross(direction, ac);
		const determinant = dot(ab, p);
		if (determinant === 0) continue;
		const fromA = subtract(origin, a);
		const u = dot(fromA, p) / determinant;
		if (u < 0 || u > 1) continue;
		const q = cross(fromA, ab);
		const v = dot(direction, q) / determinant;
		if (v < 0 || u + v > 1) continue;
		const distance = dot(ac, q) / determinant;
		if (distance > 0 && distance < nearest) nearest = distance;
	}
	if (nearest === Infinity) return null;
	return [origin[0] + nearest * direction[0], origin[1] + nearest * direction[1], origin[2] + nearest * direction[2]];
}
