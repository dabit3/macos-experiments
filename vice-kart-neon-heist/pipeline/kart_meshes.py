import base64
import io
import json
import os
import struct
import time
from concurrent.futures import ThreadPoolExecutor

import requests
import numpy as np
from PIL import Image
from scipy import ndimage

from fal_client import ROOT

RAW = ROOT / "assets/raw"
ENDPOINT = "https://queue.fal.run/fal-ai/trellis-2"
REFERENCES = (0,1,1,0,4)
PAINT = np.array([[.065,.65,.63],[.87,.19,.075],[.93,.55,.075],[.53,.23,.73],[.89,.91,.85]])


def read_glb(path):
    data = path.read_bytes()
    length, kind = struct.unpack_from("<II",data,12)
    if kind != 0x4e4f534a:
        raise ValueError("Missing glTF header")
    gltf = json.loads(data[20:20+length])
    payload = memoryview(data)[28+length:]

    def accessor(index):
        a = gltf["accessors"][index]
        view = gltf["bufferViews"][a["bufferView"]]
        dtype = np.dtype({5123:"<u2",5125:"<u4",5126:"<f4"}[a["componentType"]])
        width = {"SCALAR":1,"VEC2":2,"VEC3":3}[a["type"]]
        stride = view.get("byteStride",width*dtype.itemsize)
        return np.ndarray((a["count"],width),dtype,payload,view.get("byteOffset",0)+a.get("byteOffset",0),
                          strides=(stride,dtype.itemsize)).copy()

    for mesh in gltf["meshes"]:
        for part in mesh["primitives"]:
            material = gltf["materials"][part["material"]]["pbrMetallicRoughness"]
            texture = gltf["textures"][material["baseColorTexture"]["index"]]
            source = texture.get("source")
            if source is None:
                source = texture["extensions"]["EXT_texture_webp"]["source"]
            view = gltf["bufferViews"][gltf["images"][source]["bufferView"]]
            offset = view.get("byteOffset",0)
            rgb = Image.open(io.BytesIO(payload[offset:offset+view["byteLength"]])).convert("RGB")
            att = part["attributes"]
            uv = accessor(att["TEXCOORD_0"])
            u, v = (np.clip(uv,0,1)*(rgb.width-1,rgb.height-1)).T
            pixels = np.asarray(rgb,dtype=np.float32)/255
            paint = np.column_stack([ndimage.map_coordinates(pixels[:,:,i],[v,u],order=1) for i in range(3)])
            yield (accessor(att["POSITION"]), paint,
                   accessor(part["indices"]).reshape((-1,3)))


def pack_mesh(path):
    skin = int(path.stem.rsplit("-",1)[1])
    parts = list(read_glb(path))
    points = np.concatenate([a for a,_,_ in parts])
    colors = np.concatenate([b for _,b,_ in parts])
    offsets = np.cumsum([0]+[len(a) for a,_,_ in parts])
    faces = np.concatenate([c+offsets[i] for i,(_,_,c) in enumerate(parts)])
    width, height = points[:,[0,2]], points[:,1]
    axes = np.linalg.eigh(np.cov(width.T))[1]
    long = axes[:,-1]
    forward = width @ long
    rear = height[forward<np.quantile(forward,.22)].max()
    nose = height[forward>np.quantile(forward,.78)].max()
    if nose > rear:
        long *= -1
    coords = np.column_stack((width @ long,width @ [long[1],-long[0]],height))
    lo, hi = np.quantile(coords,[.003,.997],axis=0)
    origin = (lo+hi)/2
    origin[2] = lo[2]
    scale = 2/(hi[0]-lo[0])
    coords = (coords-origin)*scale
    police = skin == 4
    if police:
        coords[:,:2] *= 1.21
    wheels = []
    for side in (-1,1):
        damp = (side*coords[:,1]>.33) & (coords[:,2]<.32) & (colors.mean(axis=1)<.22)
        for front in (-1,1):
            band = damp & (front*coords[:,0]>.21)
            if np.count_nonzero(band)<20:
                raise ValueError(f"Could not locate wheels in {path.name}")
            x,y,_ = np.median(coords[band],axis=0)
            wheels.append([round(float(x),3),round(float(abs(y) if police else max(.46,abs(y))),3)*side,front])
    centers = coords[faces].mean(axis=1)
    dark = colors[faces].mean(axis=(1,2))<.24
    wheel = np.zeros(len(faces),dtype=bool)
    for x,y,_ in wheels:
        outboard = np.sign(y)*centers[:,1]>abs(y)-(.04 if police else .125)
        wheel |= outboard & (np.abs(centers[:,0]-x)<.30) & (centers[:,2]<.43) & (dark | (not police))
    chroma = np.minimum(colors[:,0],colors[:,2])-colors[:,1]
    spill = (chroma>.36)&(colors.max(axis=1)>.63)
    body = ~wheel & ~spill[faces].all(axis=1)
    if police:
        body &= ~((centers[:,2]<.17) & ((np.abs(centers[:,1])>.47) | (np.abs(centers[:,0])>.85)))
    else:
        x,y,z = centers.T
        body &= ~((x<-.38)&(z>.29))
        body &= ~((abs(x)<.27)&(abs(y)<.17)&(z>.32))
    faces = faces[body]
    coords, weld = np.unique(np.round(coords,3),axis=0,return_inverse=True)
    faces = weld[faces]
    faces = faces[(faces[:,0]!=faces[:,1])&(faces[:,1]!=faces[:,2])&(faces[:,0]!=faces[:,2])]
    cross = np.cross(coords[faces[:,1]]-coords[faces[:,0]],coords[faces[:,2]]-coords[faces[:,0]])
    normals = np.zeros_like(coords)
    for corner in faces.T:
        np.add.at(normals,corner,cross)
    normals /= np.maximum(1e-7,np.linalg.norm(normals,axis=1,keepdims=True))
    keep, indices = np.unique(faces,return_inverse=True)
    paint = np.broadcast_to(PAINT[skin],coords.shape).copy()
    vertices = np.column_stack((coords,normals,paint))[keep].astype("<f4")
    return {"vertices":base64.b64encode(vertices.tobytes()).decode(),
            "indices":base64.b64encode(indices.astype("<u4").tobytes()).decode(),
            "wheels":wheels}


def pack():
    meshes = [pack_mesh(RAW / f"ocean-trellis-{i}.glb") for i in range(len(REFERENCES))]
    (ROOT / "assets/processed/ocean-meshes.js").write_text(
        "globalThis.OCEAN_MESHES="+json.dumps(meshes,separators=(",",":"))+";\n")


def reference(index, column):
    atlas = Image.open(RAW / "sunset-lineup.png").convert("RGB")
    w, h = atlas.size
    cell = atlas.crop((column*w//5, h//5, (column+1)*w//5, h//2))
    r,g,b=np.asarray(cell,dtype=np.int16).transpose(2,0,1)
    fg = (np.minimum(r,b)-g < 35) | (np.maximum(r,b)<103)
    labels,_ = ndimage.label(fg)
    counts = np.bincount(labels.ravel())
    counts[0]=0
    matte = ndimage.binary_fill_holes(labels==counts.argmax())
    if index in (2,3):
        hsv=np.array(cell.convert("HSV"))
        hue,saturation,_ = hsv.transpose(2,0,1)
        panels = ((hue<20) | (hue>245)) if index==2 else ((hue>95) & (hue<151))
        hue[panels & (saturation>75)] = 30 if index==2 else 187
        cell=Image.fromarray(hsv,"HSV").convert("RGB")
    cell=cell.convert("RGBA")
    cell.putalpha(Image.fromarray(matte.astype("uint8")*255))
    cell = cell.crop(cell.getbbox())
    background = Image.new("RGBA", (512,512), (0,0,0,0))
    cell.thumbnail((444,444),Image.Resampling.LANCZOS)
    background.paste(cell, ((512-cell.width)//2,(512-cell.height)//2))
    return background


def generate(job):
    index, column = job
    output = RAW / f"ocean-trellis-{index}.glb"
    if output.exists():
        return
    image = io.BytesIO()
    reference(index,column).save(image, "PNG")
    headers = {"Authorization": "Key " + os.environ["FAL_KEY"]}

    def checked(response):
        if not response.ok:
            raise RuntimeError(f"TRELLIS.2 HTTP {response.status_code}: {response.text}")
        return response.json()

    data = {"image_url":"data:image/png;base64,"+base64.b64encode(image.getvalue()).decode(),
            "seed":1600+index,"decimation_target":22000,"texture_size":1024}
    ticket = checked(requests.post(ENDPOINT,json=data,headers=headers,timeout=90))
    for _ in range(240):
        state = checked(requests.get(ticket["status_url"],headers=headers,timeout=30))
        if state["status"] == "COMPLETED":
            break
        time.sleep(4)
    else:
        raise TimeoutError(f"mesh {index} did not finish")
    result = checked(requests.get(ticket["response_url"],headers=headers,timeout=60))
    response = requests.get(result["model_glb"]["url"], timeout=90)
    response.raise_for_status()
    if not response.content.startswith(b"glTF"):
        raise ValueError("TRELLIS.2 did not return binary glTF")
    output.write_bytes(response.content)
    print(f"TRELLIS.2: {output.name}", flush=True)


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(generate, enumerate(REFERENCES)))
    pack()
