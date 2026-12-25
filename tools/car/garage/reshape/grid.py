import sys
from PIL import Image,ImageDraw
n=sys.argv[1];I=[]
for t,sc in (("f",2.4),("r",2.4),("s",5.4)):
    im=Image.open(f"ort/{n}_{t}.png").convert("RGB");W,H=im.size;d=ImageDraw.Draw(im);p=W/sc
    k=-30
    while k<=30:
        x=W/2+k*.1*p*(1 if t!="r" else -1)*(1 if t!="s" else 1);z=H/2-(k*.1-.85+0)*p
        if 0<=x<W: d.line((x,0,x,H),fill=(255,0,0) if k%5==0 else (255,170,170));k%5==0 and d.text((x+2,2),f"{k*.1:.1f}",fill="blue")
        if 0<=z<H: d.line((0,z,W,z),fill=(255,0,0) if k%5==0 else (255,170,170));k%5==0 and d.text((2,z),f"{k*.1:.1f}",fill="blue")
        k+=1
    I.append(im)
O=Image.new("RGB",(1800,1021));O.paste(I[0],(0,0));O.paste(I[1],(900,0));O.paste(I[2],(300,637));ImageDraw.Draw(O).text((20,700),n,fill="white");O.save(f"ort/{n}.jpg")
