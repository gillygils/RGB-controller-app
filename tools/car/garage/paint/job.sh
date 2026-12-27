#!/bin/bash
S=/tmp/claude-0/s/462911085653/scratchpad; cd $S/$1; p=$2; [ "$p" = "-" ] && p=""
[ -e $S/paint/out/${p}$4_$3.npz ] && exit 0
PRE=$p nice timeout 900 $S/car/v/bin/python $S/paint/paint.py $3 $4 > $S/paint/log/${p}$4_$3.log 2>&1
grep "^PAINT" $S/paint/log/${p}$4_$3.log >> $S/paint/done.log || echo "FAIL $1 $p$4 $3 $(grep -h "Error" $S/paint/log/${p}$4_$3.log | tail -1 | cut -c1-160)" >> $S/paint/done.log
