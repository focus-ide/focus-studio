"""An orthographic skeleton strip. All panels share a scale and a floor."""
import math
import struct
import zlib

import numpy as np


def png(rgb):
    def pack(n):
        return struct.pack(">I",n)
    def block(tag,payload):
        return pack(len(payload))+tag+payload+pack(zlib.crc32(tag+payload))
    h,w,_ = rgb.shape
    header = pack(w)+pack(h)+bytes([8,2,0,0,0])
    rows = b"".join(bytes(1)+row.tobytes() for row in rgb)
    return bytes.fromhex("89504e470d0a1a0a")+block(b"IHDR",header)+block(b"IDAT",zlib.compress(rows))+block(b"IEND",b"")


def trace(image,a,b,width,color):
    x,y = np.minimum(a,b)-width-1
    u,v = np.maximum(a,b)+width+1
    h,w,_ = image.shape
    x,y,u,v = max(0,int(x)),max(0,int(y)),min(w,int(u)+1),min(h,int(v)+1)
    if x>=u or y>=v:
        return
    row,col = np.ogrid[y:v,x:u]
    dx,dy = b-a
    f = np.clip(((col-a[0])*dx+(row-a[1])*dy)/max(1e-8,dx*dx+dy*dy),0,1)
    alpha = np.clip(width+0.5-np.hypot(col-a[0]-f*dx,row-a[1]-f*dy),0,1)[...,None]
    tile = image[y:v,x:u]
    tile[:] = tile*(1-alpha)+color*alpha


def number(panel,value,color):
    bars = ((0,0,10,2),(8,0,10,10),(8,8,10,18),(0,16,10,18),
            (0,8,2,18),(0,0,2,10),(0,8,10,10))
    codes = ["abcdef","bc","abged","abgcd","fgbc","afgcd","afgecd","abc","abcdefg","abcdfg"]
    for i,letter in enumerate(str(value)):
        left = 14+14*i
        for line in "g" if letter=="-" else codes[int(letter)]:
            x,y,r,b = bars[ord(line)-97]
            panel[y+12:b+12,left+x:left+r] = color


def choose(count,hits):
    key = {0,count-1,*[entry[1] for entry in hits.values()]}
    while len(key) < min(8,count):
        sorted_frames = sorted(key)
        a,b = max(zip(sorted_frames,sorted_frames[1:]),key=lambda p:p[1]-p[0])
        key.add((a+b)//2)
    return sorted(key)


def draw(job,t,hits,bad):
    shown = choose(len(t.frames),hits)
    w,h = 178,300
    strip = np.full((h+22,len(shown)*w+8,3),[11,20,32],np.uint8)
    a = math.radians(job.set.view)
    xy = t.positions[shown] @ np.array([[math.cos(a),0],[math.sin(a),0],[0,-1]])
    x,y = xy[...,0],xy[...,1]
    lo,hi = y.min(),y.max()
    ground = -job.set.ground
    if lo-t.size*0.25 <= ground <= hi+t.size*0.25:
        lo,hi = min(lo,ground),max(hi,ground)
    span = np.ptp(x,axis=(1,2))
    tracking = np.ptp(x) > max(t.size,max(span)*1.5)
    scale = min(210/max(hi-lo,1e-8),144/max(max(span) if tracking else np.ptp(x),1e-8))
    offset = 160-(lo+hi)*scale/2
    normal,accent = (127,209,234),(255,126,77)
    for k,i in enumerate(shown):
        left = 8+k*w
        panel = strip[8:h,left:left+w-6]
        panel[:] = [25,40,59]
        marked = bad.get(i,set())
        color = accent if marked else normal
        panel[0:3] = color
        number(panel,t.frames[i],color)
        center = (x[k].min()+x[k].max())/2 if tracking else (x.min()+x.max())/2
        pt = xy[k]*scale+[86-center*scale,offset]
        floor = int(ground*scale+offset)
        if 40<=floor<278:
            panel[floor:floor+2,9:-9] = [74,103,127]
            step = max(5,t.size*scale/10)
            for u in np.arange((86-center*scale)%step,171,step):
                panel[floor+2:floor+6,int(u):int(u)+1] = [74,103,127]
        # A detached joint may intentionally start away from its parent's tip.
        for child,parent in t.parents:
            trace(panel,pt[parent,0],pt[child,0],1.2,(77,132,165))
        for j in sorted(range(len(pt)),key=lambda b:b in marked):
            start,end = pt[j]
            tint = accent if j in marked else normal
            trace(panel,start,end,2.4 if j in marked else 1.8,tint)
            trace(panel,start,start,3.8,tint)
            trace(panel,start,start,1.3,(21,34,49))
            if j in marked:
                mid = (start+end)/2
                trace(panel,mid,mid,5,(255,213,94))
        for b,tip,sole in t.feet:
            contact = pt[b,tip]+[0,sole*scale]
            trace(panel,contact,contact,3.0,accent if b in marked else (132,238,172))
        frac = i/max(1,len(t.frames)-1)
        panel[280:282,10:-10] = [54,79,98]
        panel[280:282,10:11+int(frac*150)] = color
    strip[h+9:h+13,8:-8] = [51,79,100]
    for i in bad:
        u = 8+int(i*(strip.shape[1]-18)/max(1,len(t.frames)-1))
        strip[h+6:h+16,u-1:u+2] = accent
    job.image("strip.png",png(strip))
    job.fact("legend")
    return shown
