from PIL import Image, ImageDraw


def poses(target, combat=False):
    image = Image.new("RGB", (1024, 1024), "#ff00ff")
    d = ImageDraw.Draw(image)
    for row in range(4):
        for col in range(4):
            x, y = 128 + 256 * col, 144 + 256 * row
            facing = (-1, 0, 1, 0)[row]
            stride = (0, 24, 0, -24)[col]
            d.ellipse((x-24, y-74, x+24, y-26), fill="#dedede")
            d.rounded_rectangle((x-33, y-26, x+33, y+35), radius=12, fill="#b6b6b6")
            for side in (-1, 1):
                foot = (x+side*25+stride*side//2, y+64+stride*side//3)
                d.line([(x+side*14, y+20), foot], fill="#888888", width=17)
                hand = (x+side*48+14*facing, y+16-stride*side//2)
                if combat and side == 1 and col != 3:
                    hand = (x+(23, 56, 44)[col]+12*facing, y+(-40, -11, 22)[col])
                    d.line([hand, (hand[0]+(33,52,43)[col], hand[1]+(-27,-6,30)[col])],
                           fill="#f3efc3", width=9)
                if combat and side == -1 and col == 3:
                    hand = (x+facing*25-12, y-5)
                    d.ellipse((hand[0]-34, hand[1]-29, hand[0]+32, hand[1]+28), fill="#c0a478")
                d.line([(x+side*23, y-16), hand], fill="#dddddd", width=15)
    image.save(target)
