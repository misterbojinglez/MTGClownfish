"""The card back: writes card-back.svg beside this file (488 x 680 units, a card's shape).

Aged brown leather, a gilt oval with five gems, and in it the clownfish as a heraldic beast: helmed and scarred,
a longsword and a d20 behind him. Few shapes and a dark outline, so he still reads on a card an inch tall.
card-back.webp in ../public is this drawing at 976 x 1360 (see card-back.cjs, which renders it).
"""
import math, pathlib

INK, GOLD, GOLD_HI, GOLD_LO = '#1a0d06', '#b98a3e', '#ecc878', '#6b4318'
CX, CY = 244, 340

def poly(pts): return 'M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in pts) + ' Z'
def ring(r, n, off=-90, cy=CY): return [(CX + r * math.cos(math.radians(off + i * 360 / n)), cy + r * math.sin(math.radians(off + i * 360 / n))) for i in range(n)]

# the d20, point up: its outline, the face towards you, and the edges between them
hexa, tri = ring(176, 6), ring(112, 3)
d20 = poly(hexa) + poly(tri)
for i in range(3):
    x, y = tri[i]
    for k in (-1, 0, 1):
        hx, hy = hexa[(2 * i + k) % 6]
        d20 += f' M{x:.1f} {y:.1f} L{hx:.1f} {hy:.1f}'

BODY = 'M92 356 C108 312 158 268 224 266 C276 266 310 298 334 324 L334 364 C310 394 274 424 220 424 C164 424 122 402 100 376 Z'
TAIL = 'M322 324 C350 308 370 284 402 262 C392 294 396 312 386 330 L394 344 L386 358 C396 376 390 398 404 428 C370 408 350 384 322 364 Z'
DORSAL = 'M206 274 L222 214 L236 250 L260 214 L268 256 L294 232 L298 274 L322 262 L326 322 Z'
BELLY = 'M190 414 L180 462 L206 442 L222 468 L238 416 Z M260 412 L278 448 L290 426 L312 434 L308 380 Z'
PEC = 'M226 350 C252 338 282 346 300 366 L284 370 L292 386 L272 386 L272 402 C250 402 230 384 226 350 Z'
HELM = 'M112 328 C120 284 162 254 214 254 C221 272 221 292 215 310 C186 302 158 308 140 322 L130 364 L114 348 Z'
HORN = 'M178 266 C146 254 126 226 134 176 C146 210 170 228 206 238 C210 250 208 260 202 268 Z'

SCALES = ' '.join(f'M{x} {y} q9 7 0 16' for x, y in ((250, 284), (250, 304), (250, 324), (264, 294), (264, 314)))

gems = ''
for i, c in enumerate(['#efe6c8', '#3f7fb8', '#3a3036', '#b8402a', '#4b8a4c']):
    a = math.radians(-90 + i * 72)
    x, y = CX + 178 * math.cos(a), CY + 258 * math.sin(a)
    gems += (f'<circle cx="{x:.1f}" cy="{y:.1f}" r="17" fill="{INK}"/><circle cx="{x:.1f}" cy="{y:.1f}" r="14.5" fill="url(#gilt)"/>'
             f'<circle cx="{x:.1f}" cy="{y:.1f}" r="10" fill="{c}" stroke="{INK}" stroke-width="1.5"/>'
             f'<ellipse cx="{x-3:.1f}" cy="{y-4:.1f}" rx="3.6" ry="2.2" fill="#fff" opacity=".45"/>')

corner = ('<path d="M34 112 L34 34 L112 34 C92 44 80 50 72 62 C58 72 46 90 34 112 Z" fill="url(#gilt)" stroke="{0}" stroke-width="2.5"/>'
          '<path d="M44 82 L44 44 L82 44 C64 54 54 64 44 82 Z" fill="#3a1f0e" stroke="{0}" stroke-width="1.5"/>').format(INK)
corners = ''.join(f'<g transform="translate({488 if a else 0} {680 if b else 0}) scale({-1 if a else 1} {-1 if b else 1})">{corner}</g>' for a in (0, 1) for b in (0, 1))

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 488 680" width="976" height="1360">
<defs>
<linearGradient id="gilt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{GOLD_HI}"/><stop offset=".5" stop-color="{GOLD}"/><stop offset="1" stop-color="{GOLD_LO}"/></linearGradient>
<linearGradient id="fish" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dc8038"/><stop offset=".55" stop-color="#bd5720"/><stop offset="1" stop-color="#642510"/></linearGradient>
<linearGradient id="bone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0e4c6"/><stop offset="1" stop-color="#a8946c"/></linearGradient>
<linearGradient id="steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a39d92"/><stop offset="1" stop-color="#3f3a35"/></linearGradient>
<linearGradient id="blade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d8d2c2"/><stop offset=".5" stop-color="#d8d2c2"/><stop offset=".5" stop-color="#857d70"/><stop offset="1" stop-color="#857d70"/></linearGradient>
<radialGradient id="hide" cx=".5" cy=".5" r=".75"><stop offset="0" stop-color="#8a5a2f"/><stop offset=".6" stop-color="#633a1b"/><stop offset="1" stop-color="#38200f"/></radialGradient>
<radialGradient id="well" cx=".5" cy=".46" r=".6"><stop offset="0" stop-color="#a87843"/><stop offset=".55" stop-color="#6d4120"/><stop offset="1" stop-color="#2c170a"/></radialGradient>
<filter id="grain" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".035 .05" numOctaves="5" seed="7"/><feColorMatrix values="0 0 0 0 .08  0 0 0 0 .04  0 0 0 0 .02  1.9 0 0 0 -.72"/></filter>
<clipPath id="card"><rect x="16" y="16" width="456" height="648" rx="16"/></clipPath><clipPath id="body"><path d="{BODY}"/></clipPath>
</defs>
<rect width="488" height="680" fill="#120a05"/>
<g clip-path="url(#card)"><rect width="488" height="680" fill="url(#hide)"/><rect width="488" height="680" filter="url(#grain)" opacity=".75"/></g>
<rect x="27" y="27" width="434" height="626" rx="9" fill="none" stroke="{INK}" stroke-width="7"/><rect x="27" y="27" width="434" height="626" rx="9" fill="none" stroke="url(#gilt)" stroke-width="3"/>
{corners}
<ellipse cx="244" cy="340" rx="178" ry="258" fill="url(#well)"/>
<ellipse cx="244" cy="340" rx="178" ry="258" fill="none" stroke="{INK}" stroke-width="15"/><ellipse cx="244" cy="340" rx="178" ry="258" fill="none" stroke="url(#gilt)" stroke-width="9"/>
<ellipse cx="244" cy="340" rx="166" ry="246" fill="none" stroke="{GOLD}" stroke-width="1.6" opacity=".7"/>
{gems}
<path d="{poly(hexa)}" fill="#2c170a" opacity=".45"/><path d="{d20}" fill="none" stroke="{GOLD_HI}" stroke-width="3.2" stroke-linejoin="round" opacity=".6"/>
<g stroke="{INK}" stroke-width="6" stroke-linejoin="round" paint-order="stroke">
<path d="M233 190 L255 190 L255 530 L244 556 L233 530 Z" fill="url(#blade)"/>
<path d="M238 140 h12 v44 h-12 Z" fill="#4a2512"/><circle cx="244" cy="132" r="11" fill="url(#gilt)"/>
<path d="M186 176 C204 188 226 184 244 184 C262 184 284 188 302 176 L302 190 C284 202 262 198 244 198 C226 198 204 202 186 190 Z" fill="url(#gilt)"/>
</g>
<g transform="translate(244 344) scale(.92) translate(-248 -344)">
<g stroke="{INK}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">
<path d="{TAIL}" fill="#91401b"/><path d="{DORSAL}" fill="#91401b"/><path d="{BELLY}" fill="#642510"/><path d="{BODY}" fill="url(#fish)"/></g>
<g clip-path="url(#body)" stroke="{INK}" stroke-width="5">
<path d="M196 240 C222 290 222 390 190 446 L226 446 C252 392 250 292 228 240 Z" fill="url(#bone)"/>
<path d="M278 240 C296 300 296 380 276 446 L302 446 C318 384 318 300 304 240 Z" fill="url(#bone)"/>
<path d="{SCALES}" fill="none" stroke-width="3" stroke-linecap="round" opacity=".7"/>
<path d="M92 384 C160 440 280 440 340 372 L340 460 L92 460 Z" fill="{INK}" stroke="none" opacity=".28"/></g>
<path d="{BODY}" fill="none" stroke="{INK}" stroke-width="5"/>
<path d="M336 332 L374 306 M340 344 L378 344 M336 356 L376 384 M226 244 L230 264 M262 240 L262 266 M294 252 L294 280" stroke="{INK}" stroke-width="4" stroke-linecap="round" fill="none"/>
<path d="{PEC}" fill="#b85a26" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>
<path d="M242 360 L278 368 M242 366 L264 384" stroke="{INK}" stroke-width="3.5" stroke-linecap="round"/>
<g stroke="{INK}" stroke-width="5" stroke-linejoin="round"><path d="{HORN}" fill="url(#bone)"/><path d="{HELM}" fill="url(#steel)"/></g>
<path d="M120 334 C138 308 176 294 216 298" fill="none" stroke="{INK}" stroke-width="10"/><path d="M120 334 C138 308 176 294 216 298" fill="none" stroke="url(#gilt)" stroke-width="5"/>
<path d="M140 340 L190 320 C190 334 176 346 160 347 C150 347 143 345 140 340 Z" fill="{INK}" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>
<path d="M148 341 L182 328 C180 337 171 342 160 343 C154 343 150 342 148 341 Z" fill="#f0b444"/><path d="M164 334 L170 332 L168 342 L163 343 Z" fill="{INK}"/>
<path d="M180 312 L166 372 M190 350 C186 364 178 374 168 380" stroke="{INK}" stroke-width="3.5" stroke-linecap="round" fill="none"/>
<path d="M102 378 C118 378 136 380 152 392 M152 392 L156 402" fill="none" stroke="{INK}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="150" cy="296" r="3" fill="{GOLD_HI}"/><circle cx="174" cy="284" r="3" fill="{GOLD_HI}"/><circle cx="200" cy="279" r="3" fill="{GOLD_HI}"/>
</g>
</svg>'''
pathlib.Path(__file__).with_name('card-back.svg').write_text(svg)
