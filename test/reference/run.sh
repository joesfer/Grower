#!/bin/sh
# Records the output of the original code in ../fixtures. Run it from this folder.
set -e
python3 prepare.py
g++ -O2 -w -o harness harness.cpp
bunny=../../docs/models/bunny.obj
./harness $bunny 300 0.5 0.01 0.01 10 0 1 3 > ../fixtures/whole.txt
./harness $bunny 600 0.2 0.03 0.02 40 1 0.6 4 > ../fixtures/painted_and_trimmed.txt
