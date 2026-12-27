# where a cropped render really starts: Blender cuts the border's edges down to whole pixels in 32-bit numbers
import numpy as np
f=np.float32
def org(o,shape,w=760,h=646):
    x0,y0,x1,y1=map(int,o);X0,X1=int(f(x0/w)*f(w)),int(f(x1/w)*f(w));Y0,Y1=int(f(1-y1/h)*f(h)),int(f(1-y0/h)*f(h));q=(X0,h-Y1,X1,h-Y0)
    return q,(q[3]-q[1],q[2]-q[0])==tuple(shape)
if __name__=="__main__":
    import glob
    for p in sorted(glob.glob("out/*.npz")): z=np.load(p);print(p,z["org"].tolist(),z["mask"].shape,org(z["org"],z["mask"].shape))
