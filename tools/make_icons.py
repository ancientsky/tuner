"""產生 PWA 圖示（需要 Pillow）：python3 tools/make_icons.py"""
from PIL import Image, ImageDraw
import math, os
os.makedirs('icons', exist_ok=True)
def draw(size, safe=1.0, rounded=True):
    S = size * 4
    im = Image.new('RGBA', (S, S), (20, 17, 14, 255))
    d = ImageDraw.Draw(im)
    if rounded and safe == 1.0:
        mask = Image.new('L', (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=S // 5, fill=255)
        bg = Image.new('RGBA', (S, S), (0, 0, 0, 0)); bg.paste(im, (0, 0), mask); im = bg; d = ImageDraw.Draw(im)
    cx, cy = S / 2, S * 0.60
    R = S * 0.36 * safe
    w = int(S * 0.055 * safe)
    box = [cx - R, cy - R, cx + R, cy + R]
    d.arc(box, 205, 335, fill=(120, 96, 56, 255), width=w)           # 儀表弧
    d.arc(box, 258, 282, fill=(79, 210, 154, 255), width=w)         # 準音區（綠）
    for a in (-50, -25, 0, 25, 50):                                  # 刻度
        t = math.radians(270 + a * 0.9)
        r1, r2 = R * 0.80, R * 0.92
        d.line([cx + r1 * math.cos(t), cy + r1 * math.sin(t), cx + r2 * math.cos(t), cy + r2 * math.sin(t)], fill=(168, 146, 112, 255), width=int(w * 0.4))
    t = math.radians(270 + 12)                                       # 指針
    L = R * 0.78
    d.line([cx, cy, cx + L * math.cos(t), cy + L * math.sin(t)], fill=(230, 201, 141, 255), width=int(w * 0.9))
    r = S * 0.045 * safe
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(201, 162, 94, 255))
    # 底部「音叉」圓點
    return im.resize((size, size), Image.LANCZOS)
draw(192).save('icons/icon-192.png')
draw(512).save('icons/icon-512.png')
draw(512, safe=0.78, rounded=False).save('icons/icon-maskable-512.png')
draw(180, rounded=False).convert('RGB').save('icons/apple-touch-icon.png')
