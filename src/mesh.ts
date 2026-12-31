/*
 * Triangle meshes, and reading and writing them as OBJ files.
 */

export interface Mesh {
	/** x, y, z of each vertex */
	positions: Float64Array;
	/** Unit normals, x, y, z of each vertex */
	normals: Float64Array;
	/** Three vertex indices per triangle */
	triangles: Uint32Array;
}

/** Vertex normals, averaging the faces around each vertex weighted by their area. */
export function vertexNormals(positions: Float64Array, triangles: Uint32Array): Float64Array {
	const normals = new Float64Array(positions.length);
	for (let t = 0; t < triangles.length; t += 3) {
		const a = 3 * triangles[t], b = 3 * triangles[t + 1], c = 3 * triangles[t + 2];
		const abX = positions[b] - positions[a], abY = positions[b + 1] - positions[a + 1], abZ = positions[b + 2] - positions[a + 2];
		const acX = positions[c] - positions[a], acY = positions[c + 1] - positions[a + 1], acZ = positions[c + 2] - positions[a + 2];
		const nX = abY * acZ - abZ * acY, nY = abZ * acX - abX * acZ, nZ = abX * acY - abY * acX;
		for (const v of [a, b, c]) {
			normals[v] += nX;
			normals[v + 1] += nY;
			normals[v + 2] += nZ;
		}
	}
	for (let v = 0; v < normals.length; v += 3) {
		const length = Math.hypot(normals[v], normals[v + 1], normals[v + 2]);
		if (length === 0) continue;
		normals[v] /= length;
		normals[v + 1] /= length;
		normals[v + 2] /= length;
	}
	return normals;
}

/** Reads the vertices and faces of an OBJ file. Polygons become triangle fans, and anything else is ignored. */
export function parseObj(text: string): Mesh {
	const positions: number[] = [];
	const triangles: number[] = [];
	for (const line of text.split("\n")) {
		const words = line.trim().split(/\s+/);
		if (words[0] === "v") {
			positions.push(Number(words[1]), Number(words[2]), Number(words[3]));
		} else if (words[0] === "f") {
			// "vertex/texture/normal", counting from 1, or backwards from the last vertex if negative
			const face = words.slice(1).map((word) => {
				const index = parseInt(word, 10);
				return index < 0 ? positions.length / 3 + index : index - 1;
			});
			for (let i = 2; i < face.length; i++) triangles.push(face[0], face[i - 1], face[i]);
		}
	}
	const vertexCount = positions.length / 3;
	if (triangles.length === 0) throw new Error("The file has no faces");
	if (!positions.every(Number.isFinite) || !triangles.every((index) => index >= 0 && index < vertexCount)) {
		throw new Error("The file is not a valid OBJ mesh");
	}
	const mesh = { positions: Float64Array.from(positions), triangles: Uint32Array.from(triangles) };
	return { ...mesh, normals: vertexNormals(mesh.positions, mesh.triangles) };
}

/** Writes a mesh of quads as an OBJ file. */
export function quadsToObj(vertices: Float64Array, quads: Uint32Array): string {
	const lines: string[] = [];
	for (let v = 0; v < vertices.length; v += 3) {
		lines.push(`v ${vertices[v].toFixed(6)} ${vertices[v + 1].toFixed(6)} ${vertices[v + 2].toFixed(6)}`);
	}
	for (let q = 0; q < quads.length; q += 4) {
		lines.push(`f ${quads[q] + 1} ${quads[q + 1] + 1} ${quads[q + 2] + 1} ${quads[q + 3] + 1}`);
	}
	return lines.join("\n") + "\n";
}
