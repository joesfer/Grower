"""Writes original.h with the functions of the C++ sources that the TypeScript code is tested against."""
import re
import subprocess

COMMIT = "9ddb9427d801338b12754bbb5a7e0472ad439a0e"


def function(file, signature):
    source = subprocess.run(["git", "show", f"{COMMIT}:src/{file}"], capture_output=True, check=True, text=True).stdout
    source = source.replace("\r", "")
    start = source.index("\n" + signature) + 1
    end = source.index("\n}\n", start) + 3
    return source[start:end]


def replace(text, old, new):
    assert old in text, old
    return text.replace(old, new)


sample = function("SamplerNode.cpp", "void Sampler::SampleMesh(")
# all the random numbers come from a single generator
sample = replace(sample, "(float)rand() / RAND_MAX", "nextRandom()")

thickness = function("GrowerShape.cpp", "size_t GrowerShape::CalculateThickness(")
# the thickness curve is a straight line from the root to the tips
thickness = replace(thickness, "MRampAttribute thicknessRemapping(thisMObject(), thickness);", "")
thickness = replace(thickness, "thicknessRemapping.getValueAtPosition(", "straightRamp(")

functions = [
    sample,
    function("GrowerNode.cpp", "inline void insertUnique("),
    function("GrowerNode.cpp", "void Grower::Grow("),
    function("TrimmerNode.cpp", "int Trimmer::GetMaxDepth("),
    function("TrimmerNode.cpp", "void Trimmer::Trim("),
    function("GrowerShape.cpp", "void GrowerShape::CreateMesh("),
    thickness,
]
code = "\n".join(functions)
# JavaScript numbers are doubles
code = re.sub(r"\bfloat\b", "double", code)
code = re.sub(r"\b(\d+\.\d*|\d*\.\d+)f\b", r"\1", code)
code = replace(code, "sqrtf", "sqrt").replace("FLT_MAX", "DBL_MAX")
code = replace(code, "3.14159265 / 4", "M_PI / 4")
code = replace(code, "3.141592 /", "M_PI /")

with open("original.h", "w") as output:
    output.write(code)
