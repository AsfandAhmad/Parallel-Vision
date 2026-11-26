#!/bin/bash
# Loop-schedule experiment for the report: 12000x12000 Gaussian blur, 12 threads, 3 repetitions each.
cd "$(dirname "$0")"
OUT=schedule_results.csv
echo "workload,filter,threads,run,time_s,checksum,schedule" > $OUT
./photofilter big 12000 0 blur 3 | sed 's/$/,sequential/' >> $OUT
for s in static dynamic,1 dynamic,16 guided; do
  ./photofilter big 12000 12 blur 3 "$s" | sed "s/\$/,\"$s\"/" >> $OUT
done
cat $OUT
