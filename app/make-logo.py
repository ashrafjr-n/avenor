"""Draws the AVENOR mark: app/public/logo.svg and icon.png. Run again after changing COLORS."""
from pathlib import Path
from PIL import Image, ImageDraw
OUT = Path(__file__).parent / 'public'
COLORS = ['#ff9a62', '#f4649b', '#a56bff', '#4f8dff', '#2fd0d6', '#5fe08a']
BODY = ['.##############.', '.#............#.', '.#............#.', '.#...#....#...#.', '.#...#....#...#.', '.#............#.',
        '.#............#.', '.##############.', '....##....##....', '....##....##....']
rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
def color(x, y):
    t = (x + y * 1.1) / (15 + 9 * 1.1) * (len(COLORS) - 1); i = min(int(t), len(COLORS) - 2); f = t - i
    return tuple(round(a + (b - a) * f) for a, b in zip(rgb(COLORS[i]), rgb(COLORS[i + 1])))
cells = [(x, y, color(x, y)) for y, row in enumerate(BODY) for x, c in enumerate(row) if c == '#']
rects = ''.join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="#{r:02x}{g:02x}{b:02x}"/>' for x, y, (r, g, b) in cells)
(OUT / 'logo.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10" shape-rendering="crispEdges">{rects}</svg>\n')
S = 1024; img = Image.new('RGBA', (S * 2, S * 2)); d = ImageDraw.Draw(img)
d.rounded_rectangle((200, 200, 1848, 1848), 370, fill='#2b2d31'); d.rounded_rectangle((208, 208, 1840, 1840), 362, fill='#050506')
img = img.resize((S, S), Image.LANCZOS); d = ImageDraw.Draw(img); u = 38; ox, oy = (S - 16 * u) // 2, (S - 10 * u) // 2
for x, y, c in cells: d.rectangle((ox + x * u, oy + y * u, ox + (x + 1) * u - 1, oy + (y + 1) * u - 1), fill=c)
img.save(OUT / 'icon.png', optimize=True)
