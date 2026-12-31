// Runs the original C++ algorithms, with just enough of the types they use to compile. See README.md
#include <alloca.h>
#include <algorithm>
#include <cassert>
#include <cfloat>
#include <climits>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <sstream>
#include <stack>
#include <string>
#include <vector>

struct MVector {
	double x, y, z;
	MVector(double x = 0, double y = 0, double z = 0) : x(x), y(y), z(z) {}
	double length() const { return sqrt(x * x + y * y + z * z); }
	void normalize() { const double l = length(); if (l > 0) { x /= l; y /= l; z /= l; } }
	MVector operator+(const MVector& v) const { return MVector(x + v.x, y + v.y, z + v.z); }
	MVector operator*(double s) const { return MVector(x * s, y * s, z * s); }
	double operator*(const MVector& v) const { return x * v.x + y * v.y + z * v.z; }
	MVector operator^(const MVector& v) const { return MVector(y * v.z - z * v.y, z * v.x - x * v.z, x * v.y - y * v.x); }
	void operator+=(const MVector& v) { *this = *this + v; }
	void operator/=(double s) { x /= s; y /= s; z /= s; }
	bool isEquivalent(const MVector& v, double tolerance) const { return (*this + v * -1).length() <= tolerance; }
};
MVector operator*(double s, const MVector& v) { return v * s; }

typedef double MMatrix[4][4];
struct MPoint : MVector {
	MPoint(double x = 0, double y = 0, double z = 0) : MVector(x, y, z) {}
	MPoint(const MVector& v) : MVector(v) {}
	MVector operator-(const MPoint& p) const { return MVector(x - p.x, y - p.y, z - p.z); }
	double distanceTo(const MPoint& p) const { return (*this - p).length(); }
	MPoint operator*(double s) const { return MVector::operator*(s); }
	MPoint operator*(const MMatrix& t) const {
		return MPoint(x * t[0][0] + y * t[1][0] + z * t[2][0] + t[3][0], x * t[0][1] + y * t[1][1] + z * t[2][1] + t[3][1],
			x * t[0][2] + y * t[1][2] + z * t[2][2] + t[3][2]);
	}
};

template <class T> struct MArray : std::vector<T> {
	unsigned int length() const { return (unsigned int)this->size(); }
	void setLength(unsigned int n) { this->resize(n); }
	void append(const T& t) { this->push_back(t); }
};
typedef MArray<MPoint> MPointArray;
typedef MArray<MVector> MVectorArray, MFloatVectorArray;
typedef MArray<int> MIntArray;
typedef std::string MString;
struct MColor {
	double r, g, b;
	MColor operator+(const MColor& c) const { return { r + c.r, g + c.g, b + c.b }; }
};
typedef MArray<MColor> MColorArray;
struct MSpace { enum { kWorld }; };

struct MFnMesh {
	MPointArray points;
	MFloatVectorArray normals;
	MIntArray triangles;
	MColorArray colors;
	void getVertexColors(MColorArray& c, const MString*) const { c = colors; }
	void getTriangles(MIntArray& counts, MIntArray& vertices) const { vertices = triangles; }
	void getVertexNormals(bool, MFloatVectorArray& n) const { n = normals; }
	void getPoints(MPointArray& p, int) const { p = points; }
};

namespace RenderLib { namespace DataStructures { typedef unsigned int SampleIndex_t; } }
using RenderLib::DataStructures::SampleIndex_t;

// Exhaustive search for the nearest neighbors, sorted by distance
struct KdTree {
	const MPointArray* points;
	bool Init(const MPointArray& p, const MVectorArray&) { points = &p; return true; }
	size_t NearestNeighbors(const MPoint pos, double searchRadius, int maxNeighbors, SampleIndex_t* result) {
		std::vector<std::pair<double, SampleIndex_t>> found;
		for (unsigned int i = 0; i < points->length(); i++) {
			const MVector d = (*points)[i] - pos;
			if (d * d < searchRadius * searchRadius) found.push_back({ d * d, i });
		}
		const size_t count = std::min(found.size(), (size_t)maxNeighbors);
		std::partial_sort(found.begin(), found.begin() + count, found.end());
		for (size_t i = 0; i < count; i++) result[i] = found[i].second;
		return count;
	}
};

const size_t INVALID_PARENT = 1 << 30;
struct growerNode_t {
	MPoint pos;
	MVector surfaceNormal;
	size_t parent = INVALID_PARENT;
	bool trimmed = false;
	std::vector<size_t> children;
};
struct GrowerData {
	std::vector<growerNode_t> nodes;
	std::vector<std::vector<SampleIndex_t>> m_cachedAffectedPoints, m_cachedClosestNode, m_cachedBannedAliveNodes;
	std::vector<std::vector<bool>> m_cachedActiveAttractors;
};
struct SamplerCacheData {
	struct triSampling_t { int triangle; double cdf; };
	std::vector<triSampling_t> triangleIds;
	std::vector<std::pair<double, double>> triangleBarycentricCoords;
	std::vector<double> randomNumbers;
};
struct Sampler {
	void SampleMesh(MFnMesh& mesh, int numSamples, bool useVertexColor, const MString& colorSetName, bool doCachePlacement,
		SamplerCacheData* samplerCacheData, MPointArray& points, MVectorArray& normals);
};
struct Grower {
	void Grow(const MPointArray& points, const MVectorArray& normals, const MPoint& sourcePos, const double searchRadius,
		const double killRadius, const int maxNeighbors, const double nodeGrowDist, bool useCachedSolution, GrowerData* inOutData);
};
struct Trimmer {
	int GetMaxDepth(const std::vector<growerNode_t>& nodes) const;
	void Trim(std::vector<growerNode_t>& nodes, const int maxLength);
};
double curveStart; // thickness at the root
void straightRamp(double position, double& value) { value = curveStart * (1 - position); }
struct GrowerShape {
	void CreateMesh(const GrowerData* data, const size_t activeNodes, const int tubeSections, const double* thickness,
		MPointArray& vertices, MIntArray& indices, MIntArray& polygonCounts) const;
	size_t CalculateThickness(std::vector<growerNode_t>& nodes, double thicknessScale, double* thicknessArray);
};

// Same generator as src/random.ts, with seed 1
uint32_t randomState = 1;
double nextRandom() {
	randomState += 0x6d2b79f5;
	uint32_t t = (randomState ^ (randomState >> 15)) * (1 | randomState);
	t = (t + (t ^ (t >> 7)) * (61 | t)) ^ t;
	return (t ^ (t >> 14)) / 4294967296.0;
}

#include "original.h"

// harness mesh.obj samples searchRadius killRadius growDist maxNeighbors painted length tubeSections
int main(int argc, char** argv) {
	MFnMesh mesh;
	std::ifstream file(argv[1]);
	for (std::string line; std::getline(file, line);) {
		std::istringstream words(line);
		std::string type;
		words >> type;
		if (type == "v") {
			MPoint p;
			words >> p.x >> p.y >> p.z;
			mesh.points.append(p);
		} else if (type == "f") {
			for (int i, k = 0; k < 3 && words >> i; k++) mesh.triangles.append(i - 1);
		}
	}
	mesh.normals.resize(mesh.points.size());
	for (size_t t = 0; t < mesh.triangles.size(); t += 3) {
		const int* v = &mesh.triangles[t];
		const MVector n = (mesh.points[v[1]] - mesh.points[v[0]]) ^ (mesh.points[v[2]] - mesh.points[v[0]]);
		for (int k = 0; k < 3; k++) mesh.normals[v[k]] += n;
	}
	for (MVector& n : mesh.normals) n.normalize();
	const bool painted = atoi(argv[7]);
	if (painted) for (const MPoint& p : mesh.points) { const double c = p.x > 0.1 ? 0 : 1; mesh.colors.append({ c, c, c }); }

	SamplerCacheData cache;
	MPointArray points;
	MVectorArray normals;
	Sampler().SampleMesh(mesh, atoi(argv[2]), painted, "", false, &cache, points, normals);

	MPoint low = points[0], high = points[0];
	for (const MPoint& p : points) {
		low = MPoint(std::min(low.x, p.x), std::min(low.y, p.y), std::min(low.z, p.z));
		high = MPoint(std::max(high.x, p.x), std::max(high.y, p.y), std::max(high.z, p.z));
	}
	const MVector size = high - low;
	const double scale = std::max(size.x, std::max(size.y, size.z));

	GrowerData data;
	Grower().Grow(points, normals, MPoint(-0.3, 0.1, 0.1), atof(argv[3]) * scale, atof(argv[4]) * scale, atoi(argv[6]), atof(argv[5]) * scale, false, &data);
	Trimmer trimmer;
	trimmer.Trim(data.nodes, (int)ceil(trimmer.GetMaxDepth(data.nodes) * atof(argv[8])) + 1);
	std::vector<double> thickness(data.nodes.size());
	GrowerShape shape;
	curveStart = 0.05;
	const size_t activeNodes = shape.CalculateThickness(data.nodes, 1, &thickness[0]);
	MPointArray vertices;
	MIntArray indices, counts;
	shape.CreateMesh(&data, activeNodes, atoi(argv[9]), &thickness[0], vertices, indices, counts);

	printf("%zu nodes\n", data.nodes.size());
	for (const growerNode_t& n : data.nodes) {
		printf("%d %.6f %.6f %.6f\n", n.parent == INVALID_PARENT ? -1 : (int)n.parent, n.pos.x, n.pos.y, n.pos.z);
	}
	printf("%zu vertices\n", vertices.size());
	for (const MPoint& p : vertices) printf("%.6f %.6f %.6f\n", p.x, p.y, p.z);
	printf("%zu quads\n", indices.size() / 4);
	for (size_t i = 0; i < indices.size(); i += 4) printf("%d %d %d %d\n", indices[i], indices[i + 1], indices[i + 2], indices[i + 3]);
}
