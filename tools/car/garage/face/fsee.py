# fsee.py out.jpg : what the app will show, in a few looks (from the packed pictures)
import sys,numpy as np;sys.path.insert(0,"/tmp/claude-0/s/462911085653/scratchpad/paint");import comp
from PIL import Image,ImageDraw,ImageFont
comp.COAT=[.0055,.0136,.1364,.3];ID="yamaha-mt-07-front";r,g,b,w=(1,.02,.01),(.02,1,.05),(.01,.06,1),(1,1,1);cy,mg,ye,o=(0,.7,1),(1,.02,.6),(1,.6,0),(1,.25,0);k=(0,0,0)
T=[("Off",None,[k]*8),("Each LED its own color",None,[r,g,b,w,w,b,g,r]),("White",None,[w]*8),("Rainbow",None,[r,o,ye,g,cy,b,(.3,.02,1),mg]),("Red paint, blue lights","#b8101a",[b]*8),("White paint, blinkers","#eceded",[o]*8)]
f=ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",24);I=Image.new("RGB",(776*3-16,(646+44)*2));d=ImageDraw.Draw(I)
for i,(n,c,l) in enumerate(T): x,y=i%3*776,i//3*690;I.paste(Image.fromarray((comp.car("",ID,"front",[c],[np.array(q) for q in l])[0]*255).astype("uint8")),(x,y));d.text((x+12,y+654),n,font=f,fill=(230,230,235))
I.save(sys.argv[1],quality=90)
