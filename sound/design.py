"""The game's sound effects, designed with the sound-effects skill: writes project.json, which sfx.py renders.

  python3 sound/design.py
  python3 ~/.claude/skills/sound-effects/scripts/sfx.py render sound/project.json --output sound/render_N \
      --record-takes --config ~/.music-skill/local-config.json

Palette: heavy card stock on stone and old wood; struck gold and glass for magic; each mana colour a voice of its own on
the chords the game's synthesized sounds use (client/src/audio.ts CHORDS). The interface stays dry. Arena ambience is a
quiet bed plus one-off events the game plays now and then.
"""
import os, sys
sys.path.insert(0, os.path.expanduser('~/.claude/skills/sound-effects/scripts'))
from sfxkit import *

EV, DV = 'fsd50k-eval', 'fsd50k-dev'
HALL = {'room': {'size': 1.3, 'decay': 1.3, 'mix': 0.18}}
VAST = {'room': {'size': 2.4, 'decay': 3.2, 'mix': 0.5}}


_thump = thump


def thump(start, high, low, length, gain=0, glide=0.08):
    """the kit's thump, 7 dB under it (a full-scale sine buries the recordings) and driven, so a phone's speaker has its harmonics"""
    return dict(_thump(start, high, low, length, gain=gain - 7, glide=glide), drive=0.45)


def surge(patch, notes, start=0, length=1.5, gain=0, env=None, filt=None, tail=1.0, pan=None, **src):
    d = {'source': {'type': 'surge', 'patch': patch, 'notes': notes, 'tail': tail, **src}, 'start': start, 'length': length,
         'gain_db': gain, 'env': env or {'attack': 0.005, 'hold': max(0, length - 0.405), 'decay': 0.4}}
    if filt: d['filter'] = filt
    if pan is not None: d['pan'] = pan
    return d


def inst(program, notes, start=0, length=1.5, gain=0, filt=None, env=None):
    d = {'source': {'type': 'instrument', 'program': program, 'notes': notes}, 'start': start, 'length': length, 'gain_db': gain,
         'env': env or {'attack': 0.002, 'hold': max(0, length - 0.302), 'decay': 0.3}}
    if filt: d['filter'] = filt
    return d


def chord(midis, length, vel=90, spread=0.03):
    return [[round(i * spread, 3), m, length, vel] for i, m in enumerate(midis)]


def drops(start, length, rate, lo, hi, gain=0, env=None, filt=None):
    d = {'source': {'type': 'drops', 'rate': rate, 'r_min_mm': lo, 'r_max_mm': hi, 'size_slope': 2}, 'start': start, 'length': length,
         'gain_db': gain, 'env': env or decay(length, 0.02)}
    if filt: d['filter'] = filt
    return d


def stone(start, hz, length, gain=0):
    """rock on rock: a few unrelated modes, soon dead"""
    return modal(start, length, hz, 5, modes=6, hardness=0.75, gain=gain, detune=25, ratios=[1, 1.47, 2.09, 2.56, 3.39, 4.08])


def bell(start, hz, length, gain=0):
    return modal(start, length, hz, 700, modes=5, hardness=0.5, gain=gain, detune=4, ratios=[1, 2.0, 2.76, 4.07, 5.4])


CARD = [take('350879', 0.071), take('350879', 0.17, gain=0), take('96131', 0.169, gain=1), take('96131', 0.55, gain=6)]
SLIDE = [take('217502', 0.465, gain=5), take('217502', 1.517, gain=5), take('217502', 1.658, gain=3), take('217502', 1.765, gain=5)]
DRY = {'style': False}
s = []

# ---- interface ----------------------------------------------------------------------------------------------------
s += [
    sound('ui_press', 'ui', 'Any button: a small bone counter set down on wood.', [
        modal(0, 0.09, 980, 6, modes=4, hardness=0.6), thump(0, 240, 150, 0.05, gain=-10)], trim_db=-9, vary={'pitch_cents': 25}, variants=3, **DRY),
    sound('ui_open', 'ui', 'A panel or menu opens: parchment drawn out, two soft notes up.', [
        whoosh(0, 0.2, 500, 2400, gain=4), modal(0, 0.25, 587, 40, modes=2, hardness=0.3, gain=-8), modal(0.1, 0.35, 880, 40, modes=2, hardness=0.3, gain=-9)],
        trim_db=-9, variants=2, vary={'pitch_cents': 10}, **DRY),
    sound('ui_close', 'ui', 'The same panel put away: the same two notes, falling.', [
        whoosh(0, 0.18, 380, 1700, gain=2, peak=0.25), modal(0.0, 0.2, 880, 40, modes=2, hardness=0.3, gain=-9), modal(0.08, 0.3, 587, 40, modes=2, hardness=0.3, gain=-8)],
        trim_db=-10, variants=2, vary={'pitch_cents': 10}, **DRY),
    sound('ui_error', 'ui', "That can't be done: two dull knocks, low and close together.", [
        modal(0, 0.12, 392, 5, modes=4, hardness=0.5), thump(0, 150, 95, 0.1, gain=-4),
        modal(0.12, 0.16, 349, 5, modes=4, hardness=0.5), thump(0.12, 135, 80, 0.13, gain=-4)], trim_db=-5, variants=2, vary={'pitch_cents': 15}, **DRY),
    sound('ui_decide', 'ui', 'The game waits for a decision of yours: two warm struck notes, a fourth up, easy to hear and easy to live with.', [
        inst(11, [[0, 69, 0.5, 80], [0.13, 74, 0.9, 74]], length=1.2), modal(0, 0.3, 440, 40, modes=2, hardness=0.4, gain=-14), bell(0.13, 1174.7, 0.8, gain=-20)], trim_db=-5, variants=1, **DRY),
    sound('ui_target', 'ui', 'A target or a choice is picked: a taut little pluck with a point on it.', [
        fm(0, 0.16, [[0, 740], [0.05, 587]], ratio=2, index=[[0, 1.6, 'db'], [0.12, 0.1]]), crack(0, gain=-14, cutoff=4000)], trim_db=-8, variants=3, vary={'pitch_cents': 20}, **DRY),
]

# ---- cards --------------------------------------------------------------------------------------------------------
s += [
    sound('card_draw', 'foley', 'A card slid off the library.', [
        rec(EV, [take('96131', 0.04, gain=8), take('423767', 0.3), take('423767', 0.8), take('423767', 1.3)], 0.05, 0.12, filt=hp(500), gain=-6),
        rec(DV, SLIDE, 0.0, 0.16, filt=hp(350)), whoosh(0, 0.2, 900, 3200, gain=-4)], trim_db=-8, vary={'pitch_cents': 60, 'gain_db': 1.5}),
    sound('card_place', 'foley', 'A card laid on the table: stock on wood, with a little weight.', [
        rec(EV, CARD, 0, 0.18, filt=hp(200)), thump(0.004, 150, 70, 0.09, gain=-7), modal(0.003, 0.1, 310, 3, modes=4, hardness=0.4, gain=-12)], trim_db=-7, vary={'pitch_cents': 50, 'gain_db': 1}),
    sound('card_tap', 'foley', 'A card turned on its side.', [
        rec(DV, SLIDE, 0, 0.1, filt=hp(900), cents=200), rec(EV, CARD, 0.06, 0.07, filt=hp(700), cents=300, gain=-5)], trim_db=-11, vary={'pitch_cents': 70, 'gain_db': 1.5}),
    sound('card_untap', 'foley', 'Untapping: the row of cards straightened in one sweep.', [
        *[rec(EV, CARD[i:] + CARD[:i], 0.05 * i + (0.01 if i == 2 else 0), 0.08, filt=hp(700), cents=150 + 90 * i, gain=-6 + i) for i in range(4)],
        whoosh(0, 0.3, 700, 2600, gain=-2)], trim_db=-9, variants=3, vary={'pitch_cents': 40, 'time_pct': 8}),
    sound('card_hover', 'foley', 'A card in the hand under the pointer: a fingertip on its edge.', [
        rec(EV, [take('202544', 0.533, gain=2), take('202544', 0.659, gain=3), take('202544', 0.697, gain=3), take('202544', 0.752)], 0, 0.045, filt=hp(1600))], trim_db=-18, vary={'pitch_cents': 80}, **DRY),
    sound('card_flip', 'foley', 'A card turned over: a snap of stock and the air it moves.', [
        rec(EV, '389170', 0, 0.24, offset=0.12, filt=hp(250)), rec(EV, CARD, 0.13, 0.1, filt=hp(500), gain=-3), whoosh(0, 0.2, 600, 2000)], trim_db=-7, vary={'pitch_cents': 60}),
    sound('shuffle', 'foley', 'A library shuffled: a riffle and the bridge falling.', [
        rec(DV, '256508', 0, 1.35, offset=0.30, filt=hp(180), env=clip(1.35, 0.005, 0.2)),
        rec(EV, [take('96131', 0.13), take('96131', 0.13)], 1.18, 0.34, filt=hp(180), gain=-2), thump(1.2, 140, 70, 0.1, gain=-12)], trim_db=-7, variants=2, vary={'pitch_cents': 60, 'gain_db': 1}),
]

# ---- lands: each kind arrives as its own ground ----------------------------------------------------------------------
s += [
    sound('land_w', 'foley', 'Plains: turf set down, a breath of open wind, one warm harp note over it.', [
        thump(0, 105, 48, 0.24, gain=-2), rec(DV, '166510', 0, 0.3, offset=0.03, filt=lp(2600), gain=-8), whoosh(0.02, 0.7, 500, 1500, gain=2, peak=0.35),
        inst(46, [[0, 67, 0.9, 70], [0.06, 74, 0.9, 60]], start=0.05, length=1.0, gain=-7)], chain=HALL, variants=2, trim_db=-4, vary={'pitch_cents': 25}),
    sound('land_u', 'foley', 'Island: a weight into deep water, and the drops coming down.', [
        rec(EV, '390005', 0, 1.1, offset=0.293, cents=-500), thump(0, 95, 42, 0.3, gain=-4), drops(0.12, 0.8, 260, 1, 4, gain=-12)], chain=HALL, variants=2, trim_db=-4, vary={'pitch_cents': 60}),
    sound('land_b', 'foley', 'Swamp: mud taking hold, and gas coming up through it.', [
        rec(DV, [take('30934', 0.005), take('30934', 2.052)], 0, 0.32, cents=-500, filt=lp(3500), gain=3), thump(0, 80, 38, 0.32, gain=-2),
        drops(0.14, 0.8, 26, 4, 12, gain=-5, env=clip(0.8, 0.05, 0.3))], chain=HALL, variants=2, trim_db=-4, vary={'pitch_cents': 40}),
    sound('land_r', 'foley', 'Mountain: a boulder grinding home, grit running off it.', [
        stone(0, 310, 0.4, gain=-4), stone(0.055, 236, 0.4, gain=-5), stone(0.13, 520, 0.25, gain=-11), thump(0, 100, 36, 0.4), rumble(0, 140, 0.8, gain=-2),
        rec(DV, '166510', 0.08, 0.42, offset=0.03, cents=-400, gain=4), rec(DV, '166510', 0.26, 0.4, offset=0.09, cents=100, gain=9)], chain=HALL, variants=2, trim_db=-3, vary={'pitch_cents': 40}),
    sound('land_g', 'foley', 'Forest: a root cracking, leaves shaken loose.', [
        rec(DV, [take('164472', 0.168), take('354102', 0.345)], 0, 0.2, cents=-400), thump(0.005, 110, 45, 0.28, gain=-3),
        rec(DV, [take('368453', 5.9), take('368453', 6.5)], 0.04, 0.9, filt=hp(700), gain=-2, env=decay(0.9, 0.06))], chain=HALL, variants=2, trim_db=-4, vary={'pitch_cents': 40}),
    sound('land_c', 'foley', 'Any other land: a flagstone settling, faintly ringing.', [
        stone(0, 390, 0.35, gain=-3), thump(0, 100, 42, 0.32), bell(0.01, 261.6, 1.0, gain=-19), bell(0.01, 392, 0.9, gain=-23)], chain=HALL, variants=2, trim_db=-4, vary={'pitch_cents': 30}),
]

# ---- casting: a voice for each colour, swelling for the half second a card flies to the stack ------------------------
RISE = [[0, 0], [0.45, 1, 'cos'], [0.7, 0.8], [1.5, 0]]
s += [
    sound('cast_w', 'magic', 'White: high clear voices and a bright bell, light opening.', [
        surge('giana_brotherz/pads/oah_choir', chord([72, 76, 79], 0.9), length=1.6, env=RISE, filt=lp(5200)),
        bell(0.45, 1046.5, 1.0, gain=-13), bell(0.5, 1568, 0.9, gain=-17), whoosh(0, 0.7, 600, 4200, gain=-2)], chain=HALL),
    sound('cast_u', 'magic', 'Blue: water drawn up through glass.', [
        surge('slowboat/atmospheres/ocean_shimmer_1', chord([69, 74, 76], 0.9), length=1.7, env=RISE), drops(0, 0.9, 420, 0.8, 3, gain=-6, env=swell(0.9, 0.6)),
        modal(0.45, 0.9, 1174.7, 126, modes=3, hardness=0.3, gain=-13), whoosh(0, 0.65, 300, 2600, gain=0)], chain=HALL),
    sound('cast_b', 'magic', 'Black: a breath drawn in, low voices close together, a flutter of dread.', [
        rec(EV, '341908', 0, 0.62, offset=0.80, cents=-700, reverse=True, filt=lp(3500), gain=2, env=swell(0.62)),
        surge('giana_brotherz/pads/deep_choir', chord([55, 58, 62, 67, 70], 1.0), length=1.8, gain=2, env=RISE),
        tone(0.1, 1.2, [[0, 196], [1.2, 185]], wave='saw', filt=lp(1400), gain=-13, env=RISE[:3] + [[1.2, 0]], tremolo={'rate_hz': 42, 'depth': 0.6}), thump(0.45, 90, 40, 0.5, gain=-5)], chain=HALL),
    sound('cast_r', 'magic', 'Red: fire catching all at once.', [
        rec(EV, [take('381855', 0.45), take('381856', 0.45), take('381862', 0.45)], 0, 1.3, env=[[0, 0], [0.4, 1, 'cos'], [1.3, 0]], filt=hp(260), gain=7),
        rec(DV, [take('376837', 0.6), take('376837', 1.1), take('376837', 3.0)], 0.35, 0.9, filt=hp(900), gain=1), thump(0.38, 120, 40, 0.5, gain=-3),
        tone(0.02, 1.1, [[0, 165], [0.45, 330], [1.1, 311]], wave='saw', filt=lp(1100), gain=-13, env=[[0, 0], [0.42, 1], [1.1, 0]])], chain=HALL, crackle=True),
    sound('cast_g', 'magic', 'Green: wood bending, leaves stirring, a deep drum under it.', [
        rec(DV, [take('368453', 5.85), take('368453', 6.4), take('368453', 7.0)], 0, 1.2, filt=hp(500), env=RISE[:3] + [[1.2, 0]], gain=-1),
        surge('argitoth/winds/block', chord([53, 60, 65, 69], 0.8), length=1.5, env=RISE, gain=-3), inst(116, [[0, 48, 0.8, 90]], start=0.42, length=0.9, gain=-3),
        rec(DV, '144890', 0.3, 0.5, offset=1.08, cents=-900, gain=-6)], chain=HALL),
    sound('cast_m', 'magic', 'More than one colour: gold, a wide chord with sparks running up it.', [
        surge('factory/pads/retro_choir', chord([67, 71, 73, 78], 0.9), length=1.6, env=RISE),
        *[bell(0.3 + 0.06 * i, f, 0.8, gain=-15 - i) for i, f in enumerate([784, 988, 1109, 1480, 1976])], whoosh(0, 0.7, 500, 3800, gain=0)], chain=HALL),
    sound('cast_c', 'magic', 'Colourless: old machinery of brass waking, a hollow fifth.', [
        tone(0, 1.4, 130.8, wave='saw', filt=lp(900), env=RISE[:3] + [[1.4, 0]], gain=-10), tone(0, 1.4, 196, wave='triangle', env=RISE[:3] + [[1.4, 0]], gain=-11), tone(0, 1.4, 523.3, wave='triangle', env=RISE[:3] + [[1.4, 0]], gain=-16),
        rec(DV, '386111', 0.42, 1.1, cents=-500, gain=-3, env=decay(1.1)), bell(0.43, 523, 0.9, gain=-12), whoosh(0, 0.6, 250, 1700, gain=2)], chain=HALL),
]
s = [dict(x, variants=3, trim_db=-5, vary={'pitch_cents': 12, 'gain_db': 1}) if x['id'].startswith('cast_') else x for x in s]

s += [
    sound('commander_cast', 'magic', 'A commander is cast: under the chord the game plays in its colours, a great curtain of light coming down, drums far below. The swell crests at a second.', [
        noise(0, 2.8, 'white', filt=bp([[0, 700], [1.1, 4200], [2.8, 1500]], 0.7), env=[[0, 0], [1.0, 1, 'cos'], [2.8, 0]], gain=4, spread=0.9),
        surge('giana_brotherz/pads/deep_choir', chord([38, 45, 50], 2.0, spread=0), length=3.0, env=[[0, 0], [1.0, 1, 'cos'], [2.0, 0.7], [3.0, 0]], gain=-2),
        inst(47, [[0, 38, 1.0, 95], [0.5, 38, 1.0, 105], [1.0, 38, 1.8, 120]], length=2.8, gain=1), *[bell(1.0 + 0.09 * i, f, 1.3, gain=-19) for i, f in enumerate([1174.7, 1760, 2349])]],
        channels=2, chain=HALL, variants=1, trim_db=-3),
    sound('commander_land', 'impact', 'A commander arrives: everything on the table jumps.', [
        crack(0, gain=-6), thump(0, 95, 28, 0.8), rumble(0, 130, 1.3, gain=0), stone(0.004, 280, 0.5, gain=-3), rec(DV, '94185', 0, 0.9, filt=lp(3500), env=decay(0.9), gain=0), inst(47, [[0, 33, 1.5, 127]], length=1.6, gain=-2),
        rec(DV, '166510', 0.16, 0.42, offset=0.09, cents=-300, gain=9)], chain={'saturation': {'drive': 0.3, 'mix': 0.5}, 'room': {'size': 1.9, 'decay': 1.9, 'mix': 0.24}}, variants=2, trim_db=1, vary={'pitch_cents': 25}, peak_at=0.02),
    sound('creature_big', 'impact', 'A big creature lands (power 5 or more): one heavy foot on stone.', [
        thump(0, 90, 34, 0.45, gain=-1), rumble(0, 150, 0.7, gain=-6), stone(0.002, 430, 0.3, gain=0), rec(DV, '332661', 0, 0.4, cents=300, gain=5), rec(DV, '166510', 0.03, 0.4, offset=0.09, cents=-300, gain=15)],
        chain=dict(HALL, saturation={'drive': 0.25, 'mix': 0.5}), variants=3, trim_db=-3, vary={'pitch_cents': 60, 'gain_db': 1}),
]

# ---- bolts, damage and life --------------------------------------------------------------------------------------------
s += [
    sound('bolt_fire', 'magic', 'A red bolt thrown: a tongue of flame going away.', [
        rec(DV, [take('244926', 0.27), take('244926', 1.95), take('244926', 1.24)], 0, 0.6, filt=hp(150)), whoosh(0, 0.5, 400, 2600, gain=2, peak=0.3)], chain=HALL, variants=3, trim_db=-3, vary={'pitch_cents': 60}),
    sound('bolt_dark', 'magic', 'A black bolt: something torn out and flung.', [
        whoosh(0, 0.5, 180, 1300, gain=6, peak=0.35), tone(0, 0.5, [[0, 520], [0.5, 110]], wave='saw', filt=lp(1500), gain=-8, tremolo={'rate_hz': 55, 'depth': 0.7}),
        rec(DV, '172623', 0, 0.3, offset=0.38, cents=-900, gain=-9)], chain=HALL, variants=3, trim_db=-3, vary={'pitch_cents': 60}),
    sound('bolt_arcane', 'magic', 'Any other bolt: a hard bright streak of light.', [
        fm(0, 0.45, [[0, 1760], [0.45, 440]], ratio=1.41, index=[[0, 3, 'db'], [0.4, 0.3]], gain=-6), whoosh(0, 0.45, 700, 4000, gain=4, peak=0.3), bell(0, 1480, 0.5, gain=-14)], chain=HALL, variants=3, trim_db=-4, vary={'pitch_cents': 60}),
    sound('burn_hit', 'impact', 'Fire landing: laid over the punch, a burst and embers.', [
        rec(DV, '94185', 0, 0.7, filt=lp([[0, 5000], [0.6, 700]]), env=decay(0.7), gain=4), rec(EV, '381855', 0, 0.9, offset=0.6, filt=hp(400), env=decay(0.9), gain=3), rec(DV, [take('376837', 0.63), take('376837', 1.15), take('376837', 5.0)], 0.03, 0.9, filt=hp(1000), gain=3), thump(0, 110, 38, 0.4, gain=-1)],
        chain=HALL, variants=3, trim_db=-2, vary={'pitch_cents': 60}, crackle=True),
    sound('life_gain', 'magic', 'Life gained: three harp notes and warm air.', [
        inst(46, [[0, 72, 0.8, 70], [0.08, 76, 0.8, 72], [0.16, 79, 1.2, 78]], length=1.5), bell(0.18, 1568, 1.0, gain=-18), whoosh(0, 0.7, 700, 2600, gain=-6)], chain=HALL, variants=2, trim_db=-5, vary={'pitch_cents': 8}),
    sound('life_drain', 'magic', 'Life lost without a blow: a heartbeat pulled away.', [
        thump(0, 85, 42, 0.22), thump(0.17, 72, 36, 0.3, gain=-3), whoosh(0.02, 0.6, 180, 1100, gain=4, peak=0.2), tone(0.03, 0.6, [[0, 233], [0.6, 147]], wave='triangle', gain=-10, vibrato={'rate_hz': 7, 'depth_cents': 40})],
        chain=HALL, variants=2, trim_db=-4, vary={'pitch_cents': 40}),
    sound('low_life', 'magic', 'Your life drops to ten or less: two beats of a heart, heard from inside.', [
        *[l for t in (0, 0.95) for l in (thump(t, 78, 40, 0.2), thump(t + 0.22, 66, 34, 0.28, gain=-4), noise(t, 0.13, 'pink', filt=bp(420, 0.8), env=decay(0.13, 0.01), gain=6), noise(t + 0.22, 0.13, 'pink', filt=bp(340, 0.8), env=decay(0.13, 0.01), gain=3))]],
        chain={'saturation': {'drive': 0.45, 'mix': 0.6}}, variants=1, trim_db=-3),
    sound('sweep', 'impact', 'A board wipe: the air goes out, then the blast crosses the whole table. The blast is at 0.32.', [
        noise(0, 0.32, 'pink', filt=bp([[0, 300], [0.32, 2600]], 0.9), env=swell(0.32, 0.9), gain=2, spread=0.6), rec(DV, '251759', 0.31, 2.2, env=clip(2.2, 0.002, 1.2), cents=-200),
        thump(0.32, 80, 24, 1.1, gain=2), rumble(0.32, 160, 2.0, gain=0), noise(0.34, 1.6, 'pink', filt=lp([[0, 6000], [1.6, 400]]), env=decay(1.6), gain=0, spread=0.9)],
        channels=2, chain={'saturation': {'drive': 0.3, 'mix': 0.5}, 'room': {'size': 2.2, 'decay': 2.2, 'mix': 0.2}}, variants=1, trim_db=1, peak_at=0.33),
]

# ---- removal: timed to the animations in client/src/scene/cardFx.ts -------------------------------------------------------
s += [
    sound('card_burn', 'magic', 'A card burns away: paper curling and spitting as it goes (0.65 s).', [
        rec(DV, [take('378639', 1.0), take('418274', 2.0), take('164471', 3.0)], 0, 0.9, filt=hp(500), gain=8, env=[[0, 0], [0.12, 1], [0.6, 0.7], [0.9, 0]]),
        rec(DV, '369490', 0, 0.7, offset=0.3, filt=hp(900), cents=-200, gain=2, env=clip(0.7, 0.02, 0.4)), whoosh(0, 0.8, 200, 900, gain=3, peak=0.4), thump(0, 95, 40, 0.4, gain=-6)],
        chain=HALL, variants=3, trim_db=-5, vary={'pitch_cents': 60, 'gain_db': 1}, crackle=True),
    sound('sacrifice', 'magic', 'A permanent is sacrificed: a blade drawn across, and a low bell for it.', [
        rec(DV, [take('336590', 0.02), take('336591', 0.02)], 0, 0.45, gain=-4), rec(EV, '133440', 0.12, 0.35, offset=0.3, cents=-500, gain=-10),
        inst(14, [[0, 46, 1.6, 90]], start=0.2, length=1.8, gain=-2, filt=lp(2200)), thump(0.2, 85, 36, 0.5, gain=-4)], chain=HALL, variants=2, trim_db=-4, vary={'pitch_cents': 25}),
    sound('ghost', 'magic', 'A little ghost rises off a creature that was killed: a thin sigh going up.', [
        rec(EV, '341908', 0.0, 0.9, offset=0.3, cents=-500, filt=bp(1500, 0.8), gain=-2, env=[[0, 0], [0.3, 1], [0.9, 0]]),
        tone(0.05, 1.3, [[0, 392], [0.6, 620], [1.3, 740]], gain=-9, vibrato={'rate_hz': 5.5, 'depth_cents': 55}, env=[[0, 0], [0.4, 1], [1.3, 0]]), whoosh(0, 1.3, 500, 1900, gain=0, peak=0.4)],
        chain={'room': {'size': 1.8, 'decay': 2.0, 'mix': 0.35}}, variants=3, trim_db=-9, vary={'pitch_cents': 120}),
    sound('exile_void', 'magic', 'The void takes a card: it opens (0 to 0.25), a hand comes up and strains (to 1.15), all of it dragged under (to 1.7), and it shuts at 1.9.', [
        whoosh(0, 0.35, 120, 1500, gain=6, peak=0.7), thump(0.02, 60, 110, 0.3, gain=-6),
        surge('psiome_send_sound/fx/horror', [[0, 50, 1.6, 90]], length=2.1, env=[[0, 0], [0.4, 0.7], [1.5, 1], [1.85, 0.3], [2.1, 0]], gain=0),
        rec(EV, '341908', 0.35, 0.75, offset=0.3, cents=-900, gain=2, filt=lp(2600)),
        noise(1.1, 0.62, 'pink', filt=bp([[0, 2200], [0.62, 160]], 1.1), env=swell(0.62, 0.85), gain=6), tone(1.1, 0.62, [[0, 330], [0.62, 48]], wave='triangle', gain=-6, env=swell(0.62, 0.85)),
        thump(1.88, 95, 30, 0.5, gain=2), crack(1.88, gain=-12, cutoff=1500)], chain=HALL, variants=2, trim_db=-3, vary={'pitch_cents': 25}),
    sound('claw_rake', 'impact', 'A phantom claw: the swipe, then four talons through the card. They bite at 0.32.', [
        whoosh(0, 0.36, 300, 2600, gain=6, peak=0.8), *[rec(DV, '172623', 0.26 + 0.022 * i, 0.26, offset=0.38, cents=-300 - 130 * i, gain=2 - i) for i in range(4)],
        rec(DV, '172623', 0.3, 0.3, offset=0.62, cents=-600, gain=5), thump(0.3, 120, 45, 0.3), rec(DV, '372535', 0, 0.7, offset=0.03, cents=-1200, gain=-3, filt=lp(2000))],
        chain=HALL, variants=2, trim_db=-1, vary={'pitch_cents': 50}, peak_at=0.33),
    sound('dagger_throw', 'foley', 'A dagger thrown: three turns through the air (0.75 s).', [
        *[whoosh(0.02 + 0.22 * i, 0.22, 700 + 250 * i, 2800 + 500 * i, gain=1 + 1.5 * i) for i in range(3)], rec(DV, [take('395264', 0.0), take('395265', 0.0)], 0.0, 0.3, gain=-6, filt=hp(800))], variants=2, trim_db=-7, vary={'pitch_cents': 70}),
    sound('dagger_stab', 'impact', 'It goes in to the hilt, and quivers.', [
        rec(DV, [take('259559', 0.209), take('259559', 1.064), take('259559', 1.851)], 0, 0.2, gain=-3), thump(0, 160, 55, 0.2), modal(0.005, 0.7, 640, 320, modes=4, hardness=0.8, gain=-17, detune=20),
        modal(0, 0.12, 260, 3, modes=5, hardness=0.7, gain=-5)], chain=HALL, variants=3, trim_db=-2, vary={'pitch_cents': 60}),
    sound('chaos_warp', 'magic', 'Chaos Warp: a burning swirl opens (0.35) and winds the card down into itself (to 1.45), then flares shut.', [
        *[whoosh(0.2 + t, d, 250, 1500 + 500 * i, gain=3) for i, (t, d) in enumerate([(0, 0.45), (0.36, 0.36), (0.66, 0.28), (0.9, 0.22), (1.08, 0.18)])],
        rec(EV, '381856', 0, 1.6, offset=0.2, filt=hp(100), gain=-4), tone(0.3, 1.15, [[0, 147], [1.15, 587]], wave='saw', filt=lp(1300), gain=-11, tremolo={'rate_hz': 38, 'depth': 0.6}, env=swell(1.15, 0.9)),
        rec(DV, '94185', 1.44, 0.6, filt=lp(3000), gain=-3, env=decay(0.6)), thump(1.44, 110, 34, 0.45)], chain=HALL, variants=1, trim_db=-2, crackle=True),
    sound('tornado', 'magic', "Cyclonic Rift's tornadoes cross the table and are gone (5 s).", [
        noise(0, 5, 'pink', filt=bp([[0, 260], [1.6, 620], [5, 240]], 0.9), env=[[0, 0], [0.7, 1, 'cos'], [3.0, 0.8], [5, 0]], gain=8, spread=0.8),
        noise(0, 5, 'brown', filt=lp(220), env=[[0, 0], [0.5, 1], [3.2, 0.7], [5, 0]], gain=2), {'source': {'type': 'wind', 'band_hz': 300, 'turbulence': 0.25, 'gust_hz': 1.2, 'whistle_hz': 620, 'whistle_db': -8}, 'start': 0, 'length': 5, 'env': [[0, 0], [0.8, 1], [3.2, 0.8], [5, 0]], 'gain_db': 2, 'spread': 0.7}],
        channels=2, variants=1, trim_db=-2),
    sound('bounce', 'magic', 'A permanent goes back to a hand: time run backwards, and a soft pop.', [
        rec(EV, '96131', 0, 0.3, offset=1.35, reverse=True, filt=hp(400), env=swell(0.3), gain=-2), whoosh(0, 0.36, 400, 3000, gain=3, peak=0.85), bell(0.33, 880, 0.5, gain=-14), thump(0.33, 200, 110, 0.08, gain=-6)], chain=HALL, variants=2, trim_db=-6, vary={'pitch_cents': 50}),
    sound('counterspell', 'magic', 'A spell countered: air rushes in, the great palm slams down at 0.16, and the ripple runs out through glass.', [
        noise(0, 0.18, 'pink', filt=bp([[0, 350], [0.17, 3600]], 0.9), env=swell(0.18, 0.92), gain=4), crack(0.16, gain=-5, cutoff=1800), thump(0.16, 115, 32, 0.6, gain=3), rec(DV, '332661', 0.16, 0.44, cents=-700),
        *[modal(0.19 + 0.03 * i, 1.6, f, 180, modes=2, hardness=0.3, gain=-14 - i) for i, f in enumerate([587, 880, 1318, 1760])],
        surge('slowboat/atmospheres/ocean_shimmer_1', chord([69, 74, 81], 0.8), start=0.2, length=1.8, gain=-5), rec(DV, '233605', 0.18, 0.5, offset=0.45, cents=-300, gain=-15)],
        channels=2, chain=HALL, variants=1, trim_db=0, peak_at=0.18),
]

# ---- what else happens in a game ----------------------------------------------------------------------------------------
s += [
    sound('token_make', 'magic', 'A token appears: a small puff, and it is there.', [
        whoosh(0, 0.18, 500, 2600, gain=2, peak=0.7), rec(EV, CARD, 0.14, 0.12, filt=hp(400), gain=-6), *[bell(0.14 + 0.05 * i, f, 0.5, gain=-13 - i) for i, f in enumerate([1174.7, 1760])]], chain=HALL, variants=3, trim_db=-7, vary={'pitch_cents': 40}),
    sound('counter_add', 'foley', 'A counter goes on a card: a glass bead set down.', [
        modal(0, 0.3, 1650, 60, modes=4, hardness=0.7, gain=-2), modal(0.045, 0.2, 1720, 40, modes=3, hardness=0.6, gain=-9), thump(0, 260, 170, 0.04, gain=-12)], variants=4, trim_db=-9, vary={'pitch_cents': 60}),
    sound('counter_remove', 'foley', 'A counter comes off: the bead picked up, lower and shorter.', [
        modal(0, 0.14, 1240, 25, modes=4, hardness=0.6), rec(DV, SLIDE, 0.0, 0.07, filt=hp(1500), gain=-9)], variants=3, trim_db=-11, vary={'pitch_cents': 60}),
    sound('equip', 'foley', 'An Equipment or Aura is attached: steel slid home, a clasp shut.', [
        rec(DV, [take('412430', 0.0), take('412430', 0.0, gain=1)], 0, 0.26, gain=-3), rec(DV, '386218', 0.17, 0.3, cents=300, gain=-6, env=decay(0.3)), thump(0.18, 170, 90, 0.1, gain=-8)], chain=HALL, variants=3, trim_db=-6, vary={'pitch_cents': 60, 'time_pct': 5}),
    sound('coin_flip', 'foley', 'A coin: struck off the thumb, turning, and down on the wood (it settles by 1.6).', [
        modal(0, 0.8, 2900, 500, modes=4, hardness=0.8, gain=-6, detune=10, ratios=[1, 1.52, 2.33, 3.1]), *[whoosh(0.08 + 0.07 * i, 0.06, 2500, 5200, gain=-8) for i in range(6)],
        rec(DV, '91482', 0.62, 1.4, offset=0.36, env=clip(1.4, 0.001, 0.5))], variants=2, trim_db=-5, vary={'pitch_cents': 60}),
    sound('dice_roll', 'foley', 'Dice across a wooden table, each bounce closer than the last.', [
        *[l for i, (t, g, f) in enumerate([(0, 0, 1050), (0.06, -4, 1270), (0.17, -2, 960), (0.25, -5, 1340), (0.36, -4, 1090), (0.42, -7, 1220), (0.52, -7, 1000), (0.58, -9, 1300), (0.66, -10, 1080), (0.71, -12, 1180), (0.75, -14, 1040)])
          for l in (modal(t, 0.07, f, 5, modes=5, hardness=0.85, gain=g, detune=40), modal(t, 0.09, 240 + 8 * i, 4, modes=3, hardness=0.4, gain=g - 5))]], variants=3, trim_db=-5, vary={'pitch_cents': 70, 'time_pct': 10, 'gain_db': 2}, crackle=True),
    sound('poison', 'magic', 'Poison: thick bubbles and a sour note sagging.', [
        drops(0, 0.9, 40, 4, 11, gain=5, env=clip(0.9, 0.01, 0.4)), fm(0, 0.9, [[0, 233], [0.9, 196]], ratio=1.06, index=1.5, gain=-10, env=decay(0.9, 0.03)), rec(DV, '148972', 0, 0.4, cents=-300, gain=-4)], chain=HALL, variants=2, trim_db=-5, vary={'pitch_cents': 60}),
    sound('crown', 'magic', 'Someone becomes the monarch: horns, short, and gold ringing.', [
        inst(60, [[0, 62, 0.22, 95], [0.2, 69, 0.22, 98], [0.4, 74, 1.0, 108], [0.4, 66, 1.0, 95]], length=1.8, gain=1), rec(DV, '349280', 0.4, 0.5, offset=0.11, gain=-14), bell(0.42, 1174.7, 1.3, gain=-17)], chain=HALL, variants=1, trim_db=-3),
    sound('daybreak', 'magic', 'It becomes day: a warm chord opens and one bird answers.', [
        surge('factory/pads/retro_choir', chord([62, 69, 74, 78], 1.4, spread=0.08), length=2.3, env=[[0, 0], [0.8, 1, 'cos'], [2.3, 0]]), rec(EV, '122618', 1.0, 0.8, offset=0.48, gain=-7), whoosh(0, 1.2, 500, 3000, gain=-3)], chain=HALL, variants=1, trim_db=-4),
    sound('nightfall', 'magic', 'It becomes night: the light drops, and something far off notices.', [
        surge('giana_brotherz/pads/deep_choir', chord([50, 53, 57], 1.5, spread=0), length=2.6, env=[[0, 0], [0.5, 1, 'cos'], [2.6, 0]], gain=2), rec(DV, '378334', 0.7, 2.2, offset=3.9, gain=4, filt=lp(1800), env=[[0, 0], [0.4, 1], [2.2, 0]]),
        whoosh(0, 1.2, 200, 1200, gain=1, peak=0.2)], chain={'room': {'size': 2.2, 'decay': 2.6, 'mix': 0.35}}, variants=1, trim_db=-4),
    sound('scry', 'magic', 'Scry or surveil: a look into still water.', [
        surge('slowboat/atmospheres/ocean_shimmer_1', chord([74, 81], 0.8, vel=70), length=1.5, env=RISE, gain=-3), *[modal(0.05 + 0.11 * i, 0.9, f, 160, modes=2, hardness=0.25, gain=-9) for i, f in enumerate([1174.7, 1318.5, 1760])]], chain=HALL, variants=2, trim_db=-8, vary={'pitch_cents': 15}),
    sound('mana', 'magic', 'A mote of mana arrives (A5; the game plays it at the pitch of its colour).', [
        bell(0, 880, 0.6), fm(0, 0.25, 1760, ratio=2, index=[[0, 1, 'db'], [0.2, 0.1]], gain=-14), whoosh(0, 0.12, 1500, 4000, gain=-6)], chain=HALL, variants=3, trim_db=-12, vary={'pitch_cents': 6, 'gain_db': 1}),
    sound('your_turn', 'magic', 'Your turn: a deep drum and two horns opening a fifth, a hand on your shoulder and not a fanfare.', [
        inst(47, [[0, 38, 1.2, 95]], length=1.4, gain=-2), inst(60, [[0.03, 50, 1.0, 72], [0.03, 57, 1.0, 72], [0.18, 62, 1.0, 80]], length=1.7, filt=lp(2600)), bell(0.18, 587.3, 1.3, gain=-15)], channels=2, chain=HALL, variants=1, trim_db=-3),
    sound('opponent_turn', 'magic', "An opponent's turn: the same drum, further off, no horns.", [
        inst(47, [[0, 38, 1.0, 62], [0, 50, 0.8, 50]], length=1.2, filt=lp(1600)), tone(0, 0.9, 146.8, wave='triangle', gain=-12, env=decay(0.9, 0.05))], chain=HALL, variants=1, trim_db=-9),
    sound('attack', 'impact', 'Attackers declared: a blade drawn over two strokes of a war drum.', [
        inst(116, [[0, 41, 0.6, 110], [0.17, 41, 0.9, 122]], length=1.2), thump(0, 80, 42, 0.25, gain=-5), thump(0.17, 80, 38, 0.4, gain=-3), rec(EV, '426317', 0.05, 0.8, offset=0.05, gain=2, filt=hp(900)), whoosh(0, 0.4, 250, 1500, gain=1)], chain=HALL, variants=2, trim_db=-2, vary={'pitch_cents': 30}),
    sound('block', 'impact', 'A block: a blade stopped dead on a shield.', [
        rec(DV, [take('326802', 0.0), take('326802', 0.103), take('326802', 0.36)], 0, 0.28, gain=-3), modal(0, 0.5, 410, 22, modes=6, hardness=0.8, gain=-5, detune=30, ratios=[1, 1.58, 2.24, 2.92, 3.7, 4.9]), thump(0, 150, 62, 0.18, gain=-2)], chain=HALL, variants=3, trim_db=-3, vary={'pitch_cents': 60}),
    sound('player_out', 'magic', 'A player is out, in an arena without an ending of its own: one great gong, let ring.', [
        rec(EV, '121800', 0, 4.5, cents=-300, env=clip(4.5, 0.002, 2.5)), thump(0, 70, 28, 0.9), rumble(0, 120, 2.0, gain=-6)], channels=2, chain=HALL, variants=1, trim_db=0),
]

# ---- arenas: a bed that loops, and one-off events the game places at random ------------------------------------------------
L = 24.0


def bed(sid, notes, layers, trim=-14):
    return sound(sid, 'ambience', notes, layers, use='loop', loop={'seconds': L}, channels=2, variants=1, trim_db=trim, style=False)


def far(sid, notes, layers, n, chain=None, trim=-14, **k):
    return sound(sid, 'ambience', notes, layers, chain=chain or VAST, variants=n, trim_db=trim, vary={'pitch_cents': 40}, style=False, **k)


def air(band, gain, turb=0.12, gust=0.12, filt=None):
    return wind(0, L, band_hz=band, turbulence=turb, gust_hz=gust, gain=gain, spread=0.8, filt=filt)


def wide(pack, f, offs, gain=0, filt=None, cents=0):
    """one recording on the left, other stretches of it on the right"""
    a, b, c, d = offs
    return looped(pack, f, L, 1.5, (a, b), gain=gain, filt=filt, cents=cents, pan=-0.7) + looped(pack, f, L, 1.5, (c, d), gain=gain, filt=filt, cents=cents, pan=0.7)


s += [
    bed('amb_ritual', 'Ritual Circle: a night clearing. Insects, votive flames close by, air moving in dead trees.',
        wide(EV, '2538', (0, 2.0, 1.0, 1.6), gain=-6, filt=hp(1500)) + wide(DV, '363092', (0, 6.5, 3, 5), gain=4, filt=hp(400)) + [air(190, -14), tone(0, L, 55, gain=-24), tone(0, L, 82.4, gain=-28)]),
    bed('amb_selesnya', 'Selesnya Enclave: a mossy clearing in sun. Leaves, a small stream, birds some way off.',
        wide(DV, '395417', (0, 6, 3, 4.5), gain=-10, filt=hp(300)) + wide(DV, '427040', (0, 8.5, 5, 2.5), gain=-12, filt=hp(1500)) + [air(420, -5, turb=0.16, filt=hp(500)), air(130, -12)]),
    bed('amb_shoals', 'Shoals: small waves breaking over sandbars.', wide(DV, '392647', (0, 13.5, 7, 3), gain=0, filt=hp(90)) + [air(260, -14)]),
    bed('amb_orzhov', 'Orzhov Basilica: the held breath of a very large stone room, braziers burning in it.',
        [noise(0, L, 'brown', filt=lp(420), gain=-10, spread=0.9), air(180, -10, turb=0.06), tone(0, L, 73.4, gain=-24, tremolo={'rate_hz': 0.125, 'depth': 0.5}), tone(0, L, 110, gain=-28, tremolo={'rate_hz': 0.1667, 'depth': 0.6})] + wide(DV, '363092', (0, 6.5, 3, 5), gain=2, filt=bp(900, 0.6))),
    bed('amb_boros', 'Boros Fortress: hot wind over high walls, braziers.', [air(230, 0, turb=0.17, gust=0.16), air(700, -14, turb=0.2, gust=0.2)] + wide(DV, '418274', (0, 3.9, 1.5, 2.8), gain=-7, filt=hp(500))),
    bed('amb_dimir', 'Dimir Hideout: black water going somewhere under the floor, cold air in the arches.',
        wide(DV, '349076', (0, 15, 8, 4), gain=-7, filt=lp(2600), cents=0) + [air(130, -10, turb=0.1), {'source': {'type': 'wind', 'band_hz': 200, 'turbulence': 0.12, 'gust_hz': 0.1, 'whistle_hz': 310, 'whistle_db': -4}, 'start': 0, 'length': L, 'gain_db': -14, 'spread': 0.8}, tone(0, L, 49, gain=-20)]),
    bed('amb_classic', 'Classic: dark glass and quiet power, almost nothing.',
        [tone(0, L, 110, gain=-12, tremolo={'rate_hz': 0.1667, 'depth': 0.5}), tone(0, L, 165, gain=-15, tremolo={'rate_hz': 0.125, 'depth': 0.6}), tone(0, L, 220.1, gain=-20, tremolo={'rate_hz': 0.2083, 'depth': 0.7}), noise(0, L, 'pink', filt=bp(500, 0.5), gain=-16, spread=1)], trim=-18),
    far('far_ritual', 'An owl, across the clearing; once in a while something bigger.', [rec(EV, [take('72718', 0.7), take('72718', 3.05), take('72718', 11.1), take('72718', 5.1)], 0, 1.4, filt=lp(2400), env=clip(1.4, 0.05, 0.4))], 4),
    far('far_selesnya', 'A bird in the canopy, near enough to have a voice.', [rec(DV, [take('235175', 2.2, gain=6), take('235175', 5.65), take('235175', 6.4), take('235175', 9.45, gain=4)], 0, 1.05, filt=hp(1200), env=clip(1.05, 0.03, 0.3))], 4, chain={'room': {'size': 1.8, 'decay': 1.4, 'mix': 0.35}}, trim=-16),
    far('far_shoals', 'A gull going over.', [rec(DV, [take('318092', 3.4), take('318092', 5.65), take('318092', 6.75)], 0, 1.7, filt=hp(500), env=clip(1.7, 0.05, 0.5))], 3, chain={'room': {'size': 2.4, 'decay': 1.2, 'mix': 0.3}}, trim=-17),
    far('far_orzhov', 'The basilica bell, from inside; or a chant a chapel away.', [rec(EV, '341866', 0, 5.0, offset=0.0, cents=-500, filt=lp(1300), env=clip(5.0, 0.01, 3.0))], 2),
    far('far_boros', 'A smith at work below the wall.', [rec(DV, '386111', t, 1.6, cents=-100 + 25 * i, filt=lp(2600), gain=-2 * i, env=decay(1.6)) for i, t in enumerate((0, 0.62, 1.27))], 3, trim=-17),
    far('far_dimir', 'A drop falling a long way into water.', [rec(EV, [take('369989', 0.145), take('369989', 0.95), take('369989', 1.353), take('369989', 2.159)], 0, 0.35, cents=-500), rec(EV, [take('369989', 0.549), take('369989', 1.755), take('369989', 0.145), take('369989', 0.95)], 0.74, 0.35, cents=-800, gain=-6)], 4),
    far('far_classic', 'A glint of light running round the glass.', [*[modal(0.12 * i, 1.6, f, 200, modes=2, hardness=0.2, gain=-6 - 2 * i) for i, f in enumerate([1318.5, 1760, 2637])]], 3, trim=-20),
]

# Of the whole set, the ones that were liked. (The others stay above, unused, as a start for another try.) The loudness is the
# one the whole set was heard at.
KEPT = ('commander_cast', 'land_', 'cast_')
s = [x for x in s if x['id'].startswith(KEPT)]

save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'project.json'), 'Clownfish table', s, variants=4,
     style={'space': {'size': 0.8, 'decay': 0.55, 'mix': 0.09}, 'tilt_db': -1}, level={'target_lufs': -17.094},
     flows=[{'name': 'Land, red spell, commander', 'sounds': ['land_r', 'cast_r', 'commander_cast'], 'gap': 0.2}])
print(len(s), 'sounds')
