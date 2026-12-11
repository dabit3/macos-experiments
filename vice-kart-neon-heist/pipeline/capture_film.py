import argparse
import base64
import os
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FPS = 60


def stamp(seconds):
    return f"0:{int(seconds//60):02}:{seconds%60:05.2f}"


def capture(base, output, size):
    width, height = size
    trace = []
    beats = {}
    labels = {
        "grid": ("How to race", "W / ↑  ACCELERATE     A D / ← →  STEER"),
        "roulette": ("Mystery crates", "HIT A CRATE  /  PRESS E TO USE YOUR ITEM"),
        "pursuit": ("Interceptor inbound", "DODGE VICE PD  /  A JAMMER BREAKS THE CHASE"),
        "turbo": ("Drift turbos", "DRIFT WITH SPACE  /  RELEASE TO BOOST"),
        "finalLap": ("The final lap", "FINAL LAP  /  HIT THE CYAN BOOST PADS"),
        "results": ("The podium", "THE PODIUM  /  RACE AGAIN TO BEAT YOUR BEST"),
    }
    silent = output.with_suffix(".silent.mp4")
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.environ.get("CHROME_PATH",str(Path.home()/".local/bin/google-chrome")),
            headless=False,args=["--use-gl=angle","--use-angle=gl-egl","--disable-software-rasterizer"])
        page = browser.new_page(viewport={"width":width,"height":height},device_scale_factor=1)
        page.goto(base.rstrip("/")+"/?seed=832&capture=1")
        page.wait_for_function("window.ViceFilm && document.fonts.status === 'loaded'")
        cdp = page.context.new_cdp_session(page)
        encoder = subprocess.Popen(["ffmpeg","-hide_banner","-loglevel","error","-y","-f","image2pipe",
          "-framerate",str(FPS),"-i","-","-c:v","h264_nvenc","-preset","p4","-cq","19",
          "-pix_fmt","yuv420p",str(silent)],stdin=subprocess.PIPE)
        finish = None
        try:
            for i in range(70*FPS):
                go = i==FPS*3
                state = page.evaluate("start => ViceFilm.step(start)",go)
                trace.append(state)
                if go:
                    beats["grid"]=i/FPS
                for event in state["events"]:
                    if event["kind"] in labels:
                        beats.setdefault(event["kind"],i/FPS)
                    if event["kind"] == "ability":
                        key = f"ability{event['id']}"
                        beats.setdefault(key,i/FPS)
                if state["mode"]=="results" and finish is None:
                    finish=i
                    beats["results"]=i/FPS
                image = cdp.send("Page.captureScreenshot",{"format":"jpeg","quality":86,
                  "captureBeyondViewport":False,"optimizeForSpeed":True})
                encoder.stdin.write(base64.b64decode(image["data"]))
                if not i%300:
                    print(f"Frame {i} ({i/FPS:.1f}s), {state['mode']}",flush=True)
                if finish is not None and i>=finish+FPS*7:
                    break
            missing = labels.keys() - beats.keys()
            abilities = {f"ability{i}" for i in range(5)}
            if missing or not abilities <= beats.keys():
                raise RuntimeError(f"Missing walkthrough beats: {sorted(missing | (abilities-beats.keys()))}")
            print("Sequence:",beats,flush=True)
        finally:
            encoder.stdin.close()
            if encoder.wait():
                raise RuntimeError("NVENC frame encoder failed")
        wav = output.with_suffix(".wav")
        url = page.evaluate((ROOT/"pipeline/film_audio.js").read_text(),trace)
        with page.expect_download() as info:
            page.evaluate("""url => {const a=document.createElement('a');a.href=url;
                a.download='mix.wav';a.click();}""",url)
        info.value.save_as(wav)
        browser.close()
    ass = output.with_suffix(".ass")
    ass.write_text("""[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Vice,Barlow Condensed Black,54,&H00DBF0FF,&H00DBF0FF,&H00261530,&H90261530,-1,-1,0,0,100,100,2,0,1,4,4,2,180,180,52,1
Style: Card,Barlow Condensed Black,82,&H00DBF0FF,&H00DBF0FF,&H00261530,&H90261530,-1,-1,0,0,100,100,5,0,1,5,6,2,180,180,132,1
Style: End,Barlow Condensed Black,106,&H00DBF0FF,&H00DBF0FF,&H00261530,&H90261530,-1,-1,0,0,100,100,3,0,1,4,5,4,136,136,0,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
""")
    meta = output.with_suffix(".chapters.txt")
    hook_start, hook_length = beats["pursuit"]-.35, 2.1
    total = len(trace)/FPS+hook_length
    end_card = total-2.75
    featured = {key:t+hook_length for key,t in beats.items() if key in labels}
    chapters = [(0,"Cold open"),(hook_length,"Vice Kart: Neon Heist")]
    chapters += [(t,labels[key][0]) for key,t in featured.items()]
    chapters.append((end_card,"Play Vice Kart"))
    with ass.open("a") as out, meta.open("w") as table:
        table.write(";FFMETADATA1\ntitle=Vice Kart: Neon Heist — Ocean Drive\n")
        for (start,title),(end,_) in zip(chapters,chapters[1:]+[(total,"")]):
            table.write(f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={round(start*1000)}\nEND={round(end*1000)-1}\ntitle={title}\n")
        def caption(start,end,style,text):
            out.write(f"Dialogue: 0,{stamp(start)},{stamp(end)},{style},,0,0,0,,{{\\fad(160,210)}}{text}\n")
        caption(.16,hook_length,"Card","OUTRUN THE CITY")
        caption(hook_length+.24,hook_length+2.91,"Card","OCEAN DRIVE GRAND PRIX")
        for i,(key,start) in enumerate(featured.items()):
            end=min(start+3.25,chapters[i+3][0])
            caption(start,end,"Vice",labels[key][1])
        caption(end_card,total,"End",r"VICE KART\N{\fs76\c&H8EF4EC&}NEON HEIST\N{\fs42\c&HDBF0FF&}RACE OCEAN DRIVE")
    hook_end = hook_start+hook_length
    edit = (f"[0:v]split[hv][mv];[1:a]asplit[ha][ma];"
            f"[hv]trim={hook_start}:{hook_end},setpts=PTS-STARTPTS[v0];"
            f"[ha]atrim={hook_start}:{hook_end},asetpts=PTS-STARTPTS,"
            f"afade=t=out:st={hook_length-.24}:d=0.24[a0];"
            f"[mv]setpts=PTS-STARTPTS[v1];[ma]asetpts=PTS-STARTPTS[a1];"
            f"[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][bed];"
            f"[3:v]scale={width}:{height},setsar=1[card];"
            f"[v][card]overlay=enable='gte(t,{end_card})',ass={ass}:fontsdir={ROOT/'assets/fonts'}[film];"
            f"[bed]afade=t=out:st={total-1.4}:d=1.4[audio]")
    subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-y","-i",str(silent),"-i",str(wav),
      "-f","ffmetadata","-i",str(meta),"-i",str(ROOT/"assets/processed/ocean-film-end.webp"),
      "-filter_complex",edit,"-map","[film]","-map","[audio]",
      "-map_chapters","2","-map_metadata","2","-r",str(FPS),"-c:v","h264_nvenc","-preset","p5","-b:v","10M",
      "-c:a","aac","-b:a","192k","-movflags","+faststart",str(output)],check=True)
    print(f"Encoded {len(trace)} separately rendered frames at {FPS} FPS with offline stereo audio.",flush=True)


if __name__ == "__main__":
    args = argparse.ArgumentParser(description="Render the deterministic Vice Kart walkthrough with Chrome, X11 and NVENC.")
    args.add_argument("output",type=Path)
    args.add_argument("--url",default="http://localhost:8767")
    args.add_argument("--size",nargs=2,type=int,default=(1920,1080),metavar=("WIDTH","HEIGHT"))
    config = args.parse_args()
    capture(config.url,config.output.resolve(),config.size)
