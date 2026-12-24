# Turns the pictures from render.py into the two files per view that car.js uses.
# Needs numpy, Pillow and ImageMagick. If a picture changes, give it a new name in
# car.js so phones don't keep an old one.
# base = colour jpeg; the light passes = one grayscale 3x3 atlas, square-root encoded
import numpy as np,sys
from PIL import Image,ImageFilter
C="./"
NAME={"hero":"front"}
def rd(p):
    import subprocess
    from io import BytesIO
    b=subprocess.run(["convert",C+p,"-depth","16","rgb:-"],capture_output=True).stdout
    return (np.frombuffer(b,"<u2").reshape(-1,760,3)/65535.)
def lin(a): return np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
def bl(a,r): return np.asarray(Image.fromarray((np.clip(a,0,1)*255).astype("uint8")).filter(ImageFilter.GaussianBlur(r)))/255.
for v,n in [(a,int(b)) for a,b in (x.split(":") for x in sys.argv[1:])]:
    H=420 if v.startswith("row") else 646
    b=rd(f"{v}_base.png");Image.fromarray((b*255).astype("uint8")).save(f"../../car/{NAME.get(v,v)}.jpg",quality=88)
    at=np.zeros((H*3,760*3))
    for k in range(n):
        g=lin(rd(f"{v}_p{k}.png")).max(2)
        g=g+.35*bl(g,9)+.22*bl(g,30)          # camera bloom
        r,c=divmod(k,3);at[r*H:r*H+H,c*760:c*760+760]=np.sqrt(np.clip(g/1.6,0,1))
    Image.fromarray((at*255).astype("uint8")).save(f"../../car/{NAME.get(v,v)}-lights.jpg",quality=84)
