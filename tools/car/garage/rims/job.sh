#!/bin/bash
S=/tmp/claude-0/s/462911085653/scratchpad; cd $S/$1; p=$2; [ "$p" = "-" ] && p=""
[ -e $S/rims/out/${p}$3.npz ] && exit 0
PRE=$p nice timeout 1500 $S/car/v/bin/python $S/rims/rimpass.py $3 > $S/rims/log/${p}$3.log 2>&1
grep "^RIMS" $S/rims/log/${p}$3.log >> $S/rims/done.log || echo "FAIL $1 $p$3 $(grep -h "Error" $S/rims/log/${p}$3.log | tail -1 | cut -c1-160)" >> $S/rims/done.log
