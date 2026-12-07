from PIL import Image, ImageDraw, ImageFont

W = 1600
BG = (13, 13, 13)
CREAM = (245, 237, 227)
RED = (161, 14, 14)
EMBER = (255, 77, 28)
GOLD = (255, 179, 71)

img = Image.new("RGB", (W, W), BG)
d = ImageDraw.Draw(img)
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 38)

def label(cx, y, text):
    bbox = d.textbbox((0, 0), text, font=font)
    w = bbox[2] - bbox[0]
    d.text((cx - w / 2, y), text, font=font, fill=CREAM)

# 1 BREACH — top-left quadrant, ox=0 oy=0
# Upper block, ember, slanted bottom edge; lower fragment, red, slipped right/down
d.polygon([(220, 180), (580, 180), (580, 330), (220, 410)], fill=EMBER)
d.polygon([(280, 470), (580, 390), (580, 560), (280, 560)], fill=RED)
label(400, 640, "1 BREACH")

# 2 CLOSING GAP — top-right quadrant, ox=800
# Two gold bars; inner gap narrows 140px left -> 20px right; outer edges flat
d.polygon([(1020, 190), (1380, 190), (1380, 330), (1020, 370)], fill=GOLD)
d.polygon([(1020, 510), (1380, 350), (1380, 510), (1020, 550)], fill=GOLD)
label(1200, 640, "2 CLOSING GAP")

# 3 TILT — bottom-left quadrant, oy=800
# Thick cream beam sloping up to the right, heavy gold dot low-left, light red dot high-right
d.polygon([(220, 1080), (560, 980), (580, 1040), (240, 1140)], fill=CREAM)
d.ellipse([(225, 1125), (335, 1235)], fill=GOLD)
d.ellipse([(532, 912), (588, 968)], fill=RED)
label(400, 1440, "3 TILT")

# 4 SPLIT OUTCOME — bottom-right quadrant
# One disc split in two: red left half, gold right half shifted down/right
d.pieslice([(1020, 980), (1380, 1340)], start=90, end=270, fill=RED)
d.pieslice([(1060, 1020), (1420, 1380)], start=270, end=90, fill=GOLD)
label(1200, 1440, "4 SPLIT OUTCOME")

out = "/home/hatch/workspace/perps-prediction-markets/ratio/logo/concept-board-v2.png"
img.save(out)
print(out)
