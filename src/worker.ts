import { grow } from "./grower.ts";
import type { Request, Response } from "./messages.ts";
import { seededRandom } from "./random.ts";
import { sampleMesh } from "./sampler.ts";

self.onmessage = ({ data }: MessageEvent<Request>) => {
	const startTime = performance.now();
	// Always the same random numbers, so a small change of the settings makes a small change in the result
	const samples = sampleMesh(data.mesh, data.numSamples, data.lightness, seededRandom(1));
	const nodes = grow(samples, data.start, data.settings);
	const response: Response = { attractors: samples.points, nodes, milliseconds: performance.now() - startTime };
	self.postMessage(response);
};
