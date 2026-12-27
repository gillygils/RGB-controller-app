# some.py key... : makes the pictures of only these cars again (garage.js stays)
import sys;want=sys.argv[1:]
import apppack as a
for d in a.D:
    if d["k"] in want: print(a.one(d)[0]["id"])
