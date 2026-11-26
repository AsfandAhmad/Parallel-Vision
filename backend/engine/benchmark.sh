#!/bin/bash
# Runs the full experiment and writes results.csv
# threads = 0 means the sequential baseline
cd "$(dirname "$0")"
OUT=results.csv
echo "workload,filter,threads,run,time_s,checksum" > $OUT
export OMP_PROC_BIND=false
for f in sharpen edge blur; do
  for t in 0 1 2 4 8 12 16; do
    ./photofilter big 20000 $t $f 3 | tee -a $OUT
  done
done
for t in 0 1 2 4 8 12 16; do
  ./photofilter batch 500 $t sharpen 2 | tee -a $OUT
done
mkdir -p samples && ./photofilter samples samples
echo DONE
