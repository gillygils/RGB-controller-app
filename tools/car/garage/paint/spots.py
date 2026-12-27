# Places where a badge or lettering was: filled from what is around them. h: straight across, a: from all sides, l: from the left.
import numpy as np
# in the paint pictures
COAT={"back":{"s_e34":[(366,243,402,279,"h")],"r_e60":[(364,208,396,239,"h")],"5":[(361,265,399,303,"h")],"141":[(348,236,403,282,"h")],"s_octavia":[(358,211,403,250,"h")],"s_sierra":[(536,250,592,278,"h")],
  "s_c993b":[(270,258,500,302,"h")],"s_fk8":[(358,224,402,260,"h")],"n3_polo":[(361,240,401,281,"h")],"r_f150":[(344,246,416,284,"h")],"s_rz34":[(488,212,590,239,"h")],"r_z32d":[(322,242,400,274,"h")],"133":[(360,262,398,316,"h"),(360,330,398,352,"h")],"s_brz":[(355,242,405,270,"h")],"s_mus67":[(329,384,427,416,"h")],"r_char69":[(163,238,262,256,"h")],"r_cvpi":[(219,318,278,334,"h")],"42":[(350,216,415,271,"h"),(182,226,246,244,"h")]},
 "front":{"s_e34":[(640,291,663,307,"a")],"r_e60":[(648,281,669,297,"a")],"s_sierra":[(635,298,659,314,"a")],"s_ek9":[(634,304,655,321,"a")],"s_r32":[(641,301,657,317,"a")],"s_c718a":[(616,303,632,316,"a")],"s_evo6":[(632,305,662,316,"a")],"r_jzx100d":[(655,332,685,348,"a")],"s_brz":[(646,314,671,331,"a")]}}
# in the car pictures themselves
CAR={"back":{k:COAT["back"][k] for k in ("r_e60","s_fk8","n3_polo","r_f150","s_mus67","r_cvpi")}|{"s_rz34":[(500,220,547,235,"l")]},"front":{k:COAT["front"][k] for k in ("s_e34","r_e60","s_sierra","s_ek9","s_r32","s_c718a")}}
def fill(a,box):
    x0,y0,x1,y1,how=box;a=a.astype("f4");s=a[y0:y1,x0:x1];nd=a.ndim==3
    if how=="l": a[y0:y1,x0:x1]=a[y0:y1,x0-4:x0].mean(1)[:,None];return a
    L=a[y0:y1,x0-3:x0].mean(1);R=a[y0:y1,x1:x1+3].mean(1);t=np.linspace(0,1,x1-x0);t=t[None,:,None] if nd else t[None]
    f=L[:,None]*(1-t)+R[:,None]*t
    if how=="a":
        T=a[y0-3:y0,x0:x1].mean(0);B=a[y1:y1+3,x0:x1].mean(0);b=a[y0-1:y1+1,x0-1:x1+1].copy();b[1:-1,1:-1]=f
        for _ in range(900): b[1:-1,1:-1]=(b[:-2,1:-1]+b[2:,1:-1]+b[1:-1,:-2]+b[1:-1,2:])/4
        f=b[1:-1,1:-1]
    a[y0:y1,x0:x1]=f;return a
