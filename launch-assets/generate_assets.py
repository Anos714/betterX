import array
import math
import os
import random
import subprocess
import sys
import wave
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = "/home/anos/Documents/pp/betterX/launch-assets"
os.makedirs(OUT_DIR, exist_ok=True)

FONT_DIR = "/home/anos/.fonts"
def load_font(name, size):
    return ImageFont.truetype(os.path.join(FONT_DIR, name), size)

# Mature, refined obsidian palette
BG = (7, 8, 10, 255)
BG_PURE = (0, 0, 0, 255)
SURFACE = (13, 15, 19, 255)
SURFACE_ALT = (17, 20, 25, 255)
BORDER = (34, 38, 44, 255)
BORDER_SUBTLE = (26, 30, 35, 255)
TEXT = (237, 239, 241, 255)
TEXT_SOFT = (145, 152, 161, 255)
MUTED = (108, 114, 122, 255)
MUTED_DIM = (70, 75, 82, 255)
ACCENT = (29, 155, 240, 255)
ACCENT_MUTED = (102, 185, 245, 255)

def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))

def ease_out_expo(t):
    t = clamp(t)
    return 1.0 if t == 1.0 else 1.0 - (2.0 ** (-10.0 * t))

def ease_out_cubic(t):
    t = clamp(t)
    return 1.0 - (1.0 - t) ** 3

def ease_in_out_cubic(t):
    t = clamp(t)
    return 4 * t * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2

def ease_out_back(t):
    t = clamp(t)
    c1 = 1.35
    c3 = c1 + 1
    return 1 + c3 * ((t - 1) ** 3) + c1 * ((t - 1) ** 2)

def prog(t, start, end):
    if end <= start:
        return 1.0 if t >= start else 0.0
    return clamp((t - start) / (end - start))

def with_alpha(color, alpha_mult):
    a = int(clamp(alpha_mult) * (color[3] if len(color) > 3 else 255))
    return (color[0], color[1], color[2], a)

def make_smooth_radial_bg(w, h, base_rgb, glow_rgb, cx_frac=0.5, cy_frac=0.22,
                          radius_x_frac=0.55, radius_y_frac=0.45, strength=0.09):
    """Smooth banding-free radial glow background using subtle dithering."""
    rng = random.Random(42)
    img = Image.new("RGBA", (w, h), (*base_rgb, 255))
    # Build at 1/4 res then bicubic upscale for silky smooth gradient with zero banding
    sw, sh = max(2, w // 4), max(2, h // 4)
    small = Image.new("RGB", (sw, sh))
    px = small.load()
    cx, cy = sw * cx_frac, sh * cy_frac
    rx, ry = sw * radius_x_frac, sh * radius_y_frac
    for y in range(sh):
        dy = (y - cy) / ry
        dy2 = dy * dy
        for x in range(sw):
            dx = (x - cx) / rx
            d = math.sqrt(dx * dx + dy2)
            falloff = max(0.0, 1.0 - d)
            g = (falloff ** 2.4) * strength
            dither = rng.uniform(-0.45, 0.45)
            r = int(clamp(base_rgb[0] + (glow_rgb[0] - base_rgb[0]) * g + dither, 0, 255))
            gg = int(clamp(base_rgb[1] + (glow_rgb[1] - base_rgb[1]) * g + dither, 0, 255))
            b = int(clamp(base_rgb[2] + (glow_rgb[2] - base_rgb[2]) * g + dither, 0, 255))
            px[x, y] = (r, gg, b)
    smooth = small.resize((w, h), Image.Resampling.BICUBIC).convert("RGBA")
    img.alpha_composite(smooth)
    return img

def draw_brand_icon(draw, x, y, size, bg_color=(12, 14, 18, 255), bar_color=ACCENT, border_color=BORDER):
    r = size * 0.22
    draw.rounded_rectangle([x, y, x + size, y + size], radius=r, fill=bg_color,
                           outline=border_color, width=max(1, int(size * 0.03)))
    bars = [
        (0.22, 0.52, 0.125, 0.26),
        (0.4375, 0.35, 0.125, 0.43),
        (0.655, 0.20, 0.125, 0.58),
    ]
    for bx, by, bw, bh in bars:
        x0 = x + bx * size
        y0 = y + by * size
        x1 = x0 + bw * size
        y1 = y0 + bh * size
        draw.rounded_rectangle([x0, y0, x1, y1], radius=(bw * size) / 2, fill=bar_color)

def draw_icon_reply(draw, cx, cy, s, color):
    w = max(2, round(s * 0.082))
    r = s * 0.37
    draw.rounded_rectangle([cx - r, cy - r * 0.85, cx + r, cy + r * 0.62],
                           radius=r * 0.42, outline=color, width=w)
    draw.line([(cx - r * 0.35, cy + r * 0.60),
               (cx - r * 0.56, cy + r * 0.94),
               (cx + r * 0.03, cy + r * 0.60)], fill=color, width=w, joint="curve")

def draw_icon_repost(draw, cx, cy, s, color):
    w = max(2, round(s * 0.082))
    r = s * 0.34
    draw.arc([cx - r, cy - r * 0.78, cx + r, cy + r * 0.78], start=198, end=342, fill=color, width=w)
    draw.arc([cx - r, cy - r * 0.78, cx + r, cy + r * 0.78], start=18, end=162, fill=color, width=w)
    ax, ay = cx + r * 0.91, cy - r * 0.14
    draw.line([(ax - s * 0.12, ay - s * 0.10), (ax, ay), (ax + s * 0.10, ay - s * 0.12)], fill=color, width=w)
    bx, by = cx - r * 0.91, cy + r * 0.14
    draw.line([(bx - s * 0.10, by + s * 0.12), (bx, by), (bx + s * 0.12, by + s * 0.10)], fill=color, width=w)

def draw_icon_heart(draw, cx, cy, s, color):
    w = max(2, round(s * 0.082))
    pts = []
    for i in range(48):
        th = (i / 48) * math.tau
        px = 16 * (math.sin(th) ** 3)
        py = -(13 * math.cos(th) - 5 * math.cos(2 * th) - 2 * math.cos(3 * th) - math.cos(4 * th))
        pts.append((cx + px * s * 0.0235, cy + py * s * 0.0235))
    draw.line(pts + [pts[0]], fill=color, width=w, joint="curve")

def draw_icon_bars(draw, cx, cy, s, color):
    bw = max(2, round(s * 0.095))
    gap = s * 0.24
    bot = cy + s * 0.34
    heights = [s * 0.30, s * 0.50, s * 0.70]
    for i, h in enumerate(heights):
        x = cx + (i - 1) * gap
        draw.line([(x, bot), (x, bot - h)], fill=color, width=bw)
        r = bw / 2
        draw.ellipse([x - r, bot - h - r, x + r, bot - h + r], fill=color)
        draw.ellipse([x - r, bot - r, x + r, bot + r], fill=color)

def draw_icon_grok_slot(draw, cx, cy, s, color):
    w = max(2, round(s * 0.082))
    r = s * 0.33
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=w)
    draw.line([(cx - r * 1.12, cy + r * 0.98), (cx + r * 1.12, cy - r * 0.98)], fill=color, width=w)

def draw_icon_bookmark(draw, cx, cy, s, color):
    w = max(2, round(s * 0.082))
    rw = s * 0.24
    top, bot, mid = cy - s * 0.35, cy + s * 0.35, cy + s * 0.16
    draw.line([(cx - rw, top), (cx + rw, top), (cx + rw, bot),
               (cx, mid), (cx - rw, bot), (cx - rw, top)], fill=color, width=w, joint="curve")

def draw_icon_share(draw, cx, cy, s, color):
    w = max(2, round(s * 0.082))
    r = s * 0.27
    draw.line([(cx - r, cy + s * 0.08), (cx - r, cy + s * 0.33),
               (cx + r, cy + s * 0.33), (cx + r, cy + s * 0.08)], fill=color, width=w, joint="curve")
    draw.line([(cx, cy + s * 0.15), (cx, cy - s * 0.33)], fill=color, width=w)
    draw.line([(cx - s * 0.15, cy - s * 0.18), (cx, cy - s * 0.33),
               (cx + s * 0.15, cy - s * 0.18)], fill=color, width=w, joint="curve")

def draw_action_row(draw, x0, x1, cy, icon_size, font_count, *, show_views=True,
                    views_text="1.7K", views_alpha=1.0, views_scale=1.0,
                    highlight_views=False, dim=False, alpha=1.0, pill_fill_alpha=0.14):
    inner_w = x1 - x0
    xs = [
        x0 + inner_w * 0.00,  # Reply
        x0 + inner_w * 0.19,  # Repost
        x0 + inner_w * 0.38,  # Like
        x0 + inner_w * 0.60,  # Views
        x0 + inner_w * 0.81,  # Grok
        x0 + inner_w * 0.905, # Bookmark
        x0 + inner_w * 1.00,  # Share
    ]
    c = with_alpha(MUTED_DIM if dim else MUTED, alpha)

    draw_icon_reply(draw, xs[0], cy, icon_size, c)
    draw.text((xs[0] + icon_size * 0.64, cy), "2", fill=c, font=font_count, anchor="lm")

    draw_icon_repost(draw, xs[1], cy, icon_size, c)
    draw.text((xs[1] + icon_size * 0.64, cy), "1", fill=c, font=font_count, anchor="lm")

    draw_icon_heart(draw, xs[2], cy, icon_size, c)
    draw.text((xs[2] + icon_size * 0.64, cy), "8", fill=c, font=font_count, anchor="lm")

    if show_views and views_alpha > 0.01:
        vx = xs[3]
        s_eff = icon_size * views_scale
        pw = icon_size * 4.15 * views_scale
        ph = icon_size * 1.72 * views_scale
        if highlight_views:
            draw.rounded_rectangle(
                [vx - pw / 2, cy - ph / 2, vx + pw / 2, cy + ph / 2],
                radius=ph / 2,
                fill=(29, 155, 240, int(255 * pill_fill_alpha * views_alpha)),
                outline=with_alpha((29, 155, 240, 145), views_alpha),
                width=1
            )
            vc = with_alpha(ACCENT_MUTED, views_alpha)
        else:
            vc = with_alpha((208, 212, 217, 255), views_alpha)
        draw_icon_bars(draw, vx - pw * 0.24, cy, s_eff, vc)
        fv = load_font("Geist-500.ttf", max(10, int(font_count.size * views_scale)))
        draw.text((vx - pw * 0.01, cy), views_text, fill=vc, font=fv, anchor="lm")
    elif not show_views:
        vx = xs[3]
        pw = icon_size * 3.05
        ph = icon_size * 1.38
        draw.rounded_rectangle(
            [vx - pw / 2, cy - ph / 2, vx + pw / 2, cy + ph / 2],
            radius=ph / 2,
            outline=with_alpha((90, 96, 104, 70), alpha),
            width=1
        )
        fq = load_font("Geist_Mono-400.ttf", max(10, int(font_count.size * 0.72)))
        draw.text((vx, cy), "—", fill=with_alpha(MUTED_DIM, alpha), font=fq, anchor="mm")

    grok_c = with_alpha((158, 164, 172, 255) if not dim else MUTED_DIM, alpha)
    draw_icon_grok_slot(draw, xs[4], cy, icon_size, grok_c)
    draw_icon_bookmark(draw, xs[5], cy, icon_size, c)
    draw_icon_share(draw, xs[6], cy, icon_size, c)


# ---------------------------------------------------------------------------
# 1. MATURE, MINIMAL 1600x900 COVER POST IMAGE
# ---------------------------------------------------------------------------
def build_cover_image():
    W, H = 1600, 900
    img = make_smooth_radial_bg(W, H, base_rgb=(8, 9, 12), glow_rgb=(29, 155, 240),
                                cx_frac=0.5, cy_frac=0.05, radius_x_frac=0.65, radius_y_frac=0.55,
                                strength=0.075)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Subtle outer hairline frame (editorial print feel)
    d.rounded_rectangle([32, 32, W - 32, H - 32], radius=22, outline=(26, 29, 34, 255), width=1)

    # Minimal top eyebrow
    f_eyebrow = load_font("Geist_Mono-500.ttf", 14)
    f_ver = load_font("Geist_Mono-400.ttf", 13)
    cx = W / 2
    draw_brand_icon(d, cx - 148, 98, 28, bg_color=(14, 16, 20, 255), bar_color=ACCENT, border_color=(42, 47, 54, 255))
    d.text((cx - 108, 112), "VIEWS FOR X", fill=TEXT, font=f_eyebrow, anchor="lm")
    d.text((cx + 12, 112), "·", fill=MUTED_DIM, font=f_eyebrow, anchor="mm")
    d.text((cx + 28, 112), "UNOFFICIAL", fill=MUTED, font=f_eyebrow, anchor="lm")
    d.text((cx + 124, 112), "v1.0", fill=MUTED_DIM, font=f_ver, anchor="lm")

    # Mature, restrained editorial headline
    f_h1 = load_font("Geist-600.ttf", 80)
    f_sub = load_font("Geist-400.ttf", 24)
    d.text((cx, 232), "Views are back.", fill=TEXT, font=f_h1, anchor="mm")
    d.text((cx, 320), "Right before Grok.", fill=TEXT_SOFT, font=f_h1, anchor="mm")
    d.text((cx, 400),
           "A quiet Chrome extension that restores post view counts on X — passively, with zero extra requests.",
           fill=MUTED, font=f_sub, anchor="mm")

    # Single unified hairline Before / After comparison panel (mature Linear/Stripe style)
    pw, ph = 1120, 240
    px0 = (W - pw) / 2
    py0 = 486
    d.rounded_rectangle([px0, py0, px0 + pw, py0 + ph], radius=18,
                        fill=(13, 15, 19, 242), outline=(36, 40, 47, 255), width=1)
    # Horizontal divider separating Before and After rows
    mid_y = py0 + ph / 2
    d.line([(px0, mid_y), (px0 + pw, mid_y)], fill=(28, 32, 38, 255), width=1)
    # Vertical divider separating label column and action bar column
    col_x = px0 + 210
    d.line([(col_x, py0), (col_x, py0 + ph)], fill=(28, 32, 38, 255), width=1)

    f_row_lbl = load_font("Geist_Mono-500.ttf", 14)
    f_row_sub = load_font("Geist-400.ttf", 13)
    f_cnt = load_font("Geist-500.ttf", 22)

    # Row 1: BEFORE
    r1_y = py0 + ph * 0.25
    d.text((px0 + 40, r1_y - 10), "BEFORE", fill=MUTED_DIM, font=f_row_lbl, anchor="lm")
    d.text((px0 + 40, r1_y + 13), "Hidden behind a click", fill=(66, 71, 78, 255), font=f_row_sub, anchor="lm")
    draw_action_row(d, col_x + 74, px0 + pw - 74, r1_y, 28, f_cnt,
                    show_views=False, dim=True, alpha=0.85)

    # Row 2: AFTER
    r2_y = py0 + ph * 0.75
    d.text((px0 + 40, r2_y - 10), "AFTER", fill=ACCENT_MUTED, font=f_row_lbl, anchor="lm")
    d.text((px0 + 40, r2_y + 13), "Restored natively", fill=MUTED, font=f_row_sub, anchor="lm")
    draw_action_row(d, col_x + 74, px0 + pw - 74, r2_y, 28, f_cnt,
                    show_views=True, views_text="1.7K", highlight_views=True,
                    dim=False, alpha=1.0, pill_fill_alpha=0.14)

    # Minimal bottom spec line
    f_foot = load_font("Geist_Mono-400.ttf", 14)
    d.text((cx, 804),
           "ZERO EXTRA REQUESTS    ·    100% LOCAL CACHE    ·    SHADOW DOM    ·    CHROME MV3",
           fill=(98, 104, 112, 255), font=f_foot, anchor="mm")

    img.alpha_composite(ov)
    out_path = os.path.join(OUT_DIR, "views-for-x-cover-1600x900.png")
    img.convert("RGB").save(out_path, "PNG", optimize=True)
    print(f"Saved cover image: {out_path}")


# ---------------------------------------------------------------------------
# 2. SYNTHESIZE COPYRIGHT-FREE HOOKY SOUNDTRACK (48kHz Stereo, 18s, 118 BPM)
# ---------------------------------------------------------------------------
def build_soundtrack(out_wav, duration=18.0, sr=48000):
    n = int(sr * duration)
    left = [0.0] * n
    right = [0.0] * n

    bpm = 118.0
    beat = 60.0 / bpm
    half = beat / 2.0

    # Modern ambient-electronic progression: Fm9 -> Dbmaj7 -> Abmaj7 -> Eb6
    def hz(midi):
        return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))

    chords = [
        (0.0,  4.07, [53, 60, 63, 67, 72]),  # Fm9
        (4.07, 8.14, [49, 56, 60, 65, 68]),  # Dbmaj7
        (8.14, 12.2, [56, 63, 67, 72, 75]),  # Abmaj7
        (12.2, 18.0, [51, 58, 60, 63, 70]),  # Eb6
    ]

    # Warm lush stereo pad
    for t0, t1, notes in chords:
        i0 = int(t0 * sr)
        i1 = min(n, int((t1 + 0.35) * sr))
        dur = t1 - t0
        for idx, m in enumerate(notes):
            f = hz(m)
            detune = 1.0 + (0.0022 if idx % 2 == 0 else -0.0022)
            pan = 0.25 + 0.5 * (idx / max(1, len(notes) - 1))
            gl = math.cos(pan * math.pi * 0.5)
            gr = math.sin(pan * math.pi * 0.5)
            w = math.tau * f / sr
            w2 = math.tau * (f * detune) / sr
            amp = 0.042 if idx > 0 else 0.065
            for i in range(i0, i1):
                tt = (i - i0) / sr
                env = min(1.0, tt / 0.28) * min(1.0, max(0.0, (dur + 0.3 - tt) / 0.5))
                s = (math.sin(w * i) + 0.5 * math.sin(w2 * i) + 0.14 * math.sin(2.0 * w * i)) * env * amp
                left[i] += s * gl
                right[i] += s * gr

    # Hooky pluck arpeggio (1/8 notes, brighter on reveal >= 6.4s)
    arp_patterns = [
        [65, 68, 72, 75, 72, 68, 72, 77],
        [61, 65, 68, 72, 68, 65, 68, 73],
        [68, 72, 75, 79, 75, 72, 75, 80],
        [63, 67, 70, 75, 70, 67, 70, 74],
    ]
    step_t = 0.0
    step_i = 0
    while step_t < duration - 0.8:
        c_idx = 0 if step_t < 4.07 else 1 if step_t < 8.14 else 2 if step_t < 12.2 else 3
        m = arp_patterns[c_idx][step_i % 8]
        f = hz(m)
        i0 = int(step_t * sr)
        i1 = min(n, i0 + int(0.32 * sr))
        brightness = 1.0 if step_t >= 6.3 else 0.45
        level = 0.075 if step_t >= 6.3 else 0.048
        if step_t < 0.8:
            level *= (step_t / 0.8)
        pan = 0.32 if step_i % 2 == 0 else 0.68
        gl = math.cos(pan * math.pi * 0.5)
        gr = math.sin(pan * math.pi * 0.5)
        w = math.tau * f / sr
        for i in range(i0, i1):
            tt = (i - i0) / sr
            env = min(1.0, tt / 0.008) * math.exp(-tt * 11.5)
            tone = math.sin(w * i) + 0.25 * brightness * math.sin(2.0 * w * i)
            s = tone * env * level
            left[i] += s * gl
            right[i] += s * gr
        step_t += half
        step_i += 1

    # Soft tight kick (starts softly at beat 2, hits cleanly from 6.1s reveal)
    b_t = 0.0
    b_i = 0
    while b_t < duration - 1.2:
        active = (b_t >= 0.5)
        if active:
            i0 = int(b_t * sr)
            i1 = min(n, i0 + int(0.24 * sr))
            gain = 0.34 if b_t >= 6.1 else 0.20
            phase = 0.0
            for i in range(i0, i1):
                tt = (i - i0) / sr
                freq = 128.0 * math.exp(-tt * 28.0) + 46.0
                phase += math.tau * freq / sr
                env = min(1.0, tt / 0.004) * math.exp(-tt * 14.0)
                s = math.sin(phase) * env * gain
                left[i] += s
                right[i] += s
        b_t += beat
        b_i += 1

    # Crisp soft hi-hat on off-beats (from 3.0s)
    rng = random.Random(101)
    h_t = half
    while h_t < duration - 1.2:
        if h_t >= 2.5:
            i0 = int(h_t * sr)
            i1 = min(n, i0 + int(0.05 * sr))
            gain = 0.055 if h_t >= 6.1 else 0.032
            prev = 0.0
            for i in range(i0, i1):
                tt = (i - i0) / sr
                env = math.exp(-tt * 85.0)
                nz = rng.uniform(-1.0, 1.0)
                hp = nz - 0.88 * prev
                prev = nz
                s = hp * env * gain
                left[i] += s * 0.9
                right[i] += s * 1.1
        h_t += beat

    # Subtle reveal chime/swell at t = 6.4s
    ch_i0 = int(6.35 * sr)
    ch_i1 = min(n, int(8.4 * sr))
    ch_notes = [72, 77, 80, 84]
    for idx, m in enumerate(ch_notes):
        f = hz(m)
        w = math.tau * f / sr
        for i in range(ch_i0, ch_i1):
            tt = (i - ch_i0) / sr
            env = min(1.0, tt / 0.03) * math.exp(-tt * 2.1)
            s = math.sin(w * i) * env * 0.055
            left[i] += s * (0.6 if idx % 2 == 0 else 0.4)
            right[i] += s * (0.4 if idx % 2 == 0 else 0.6)

    # Master fade in/out + soft tanh limiter
    max_v = max(1e-6, max(max(abs(x) for x in left), max(abs(x) for x in right)))
    norm = 0.84 / max_v
    pcm = array.array("h")
    for i in range(n):
        tt = i / sr
        f_in = min(1.0, tt / 0.12)
        f_out = min(1.0, max(0.0, (duration - tt) / 1.4))
        env = f_in * f_out
        lv = math.tanh(left[i] * norm * 1.15) * env
        rv = math.tanh(right[i] * norm * 1.15) * env
        pcm.append(int(clamp(lv, -1.0, 1.0) * 32767))
        pcm.append(int(clamp(rv, -1.0, 1.0) * 32767))

    with wave.open(out_wav, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    print(f"Saved copyright-free soundtrack: {out_wav}")


# ---------------------------------------------------------------------------
# 3. RENDER SILKY 60 FPS 1920x1080 LAUNCH VIDEO WITH AUDIO
# ---------------------------------------------------------------------------
def build_launch_video():
    W, H = 1920, 1080
    FPS = 60
    DURATION = 18.0
    TOTAL_FRAMES = int(FPS * DURATION)

    wav_path = os.path.join(OUT_DIR, "_soundtrack.wav")
    out_mp4 = os.path.join(OUT_DIR, "views-for-x-launch-1920x1080.mp4")
    build_soundtrack(wav_path, duration=DURATION, sr=48000)

    # Pre-render banding-free base canvas
    base_bg = make_smooth_radial_bg(W, H, base_rgb=(6, 7, 10), glow_rgb=(29, 155, 240),
                                    cx_frac=0.5, cy_frac=0.40, radius_x_frac=0.60,
                                    radius_y_frac=0.55, strength=0.068)

    # Fonts
    f_hook = load_font("Geist-700.ttf", 98)
    f_h1 = load_font("Geist-600.ttf", 90)
    f_h2 = load_font("Geist-600.ttf", 62)
    f_sub = load_font("Geist-400.ttf", 28)
    f_lbl = load_font("Geist_Mono-500.ttf", 16)
    f_row_sub = load_font("Geist-400.ttf", 14)
    f_cnt = load_font("Geist-500.ttf", 26)
    f_card_num = load_font("Geist_Mono-700.ttf", 62)
    f_card_title = load_font("Geist-600.ttf", 27)
    f_card_desc = load_font("Geist-400.ttf", 21)
    f_pill = load_font("Geist-500.ttf", 21)
    f_cta = load_font("Geist_Mono-400.ttf", 20)

    cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}",
        "-r", str(FPS),
        "-i", "-",
        "-i", wav_path,
        "-c:v", "libx264",
        "-preset", "fast",
        "-crf", "18",
        "-g", str(FPS),
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "192k",
        "-shortest",
        "-movflags", "+faststart",
        out_mp4
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)

    for fi in range(TOTAL_FRAMES):
        t = fi / FPS
        frame = base_bg.copy()
        ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(ov)

        # SCENE 1: HOOK (0.0 -> 3.3s)
        if t < 3.4:
            out_a = 1.0 - ease_in_out_cubic(prog(t, 2.75, 3.3))
            lines = [
                ("Remember when", 0.12, 0.58, TEXT, H * 0.37),
                ("view counts", 0.45, 0.92, ACCENT_MUTED, H * 0.50),
                ("were just there?", 0.85, 1.32, TEXT, H * 0.63),
            ]
            for text, s, e, col, ty in lines:
                p = ease_out_expo(prog(t, s, e))
                a = p * out_a
                if a <= 0.008:
                    continue
                dy = (1.0 - p) * 26.0
                d.text((W / 2, ty + dy), text, fill=with_alpha(col, a), font=f_hook, anchor="mm")

        # SCENE 2: BEFORE (3.1 -> 6.5s)
        if 3.1 <= t < 6.6:
            in_p = ease_out_expo(prog(t, 3.1, 3.75))
            out_p = 1.0 - ease_in_out_cubic(prog(t, 6.0, 6.5))
            a = in_p * out_p
            if a > 0.008:
                dy = (1.0 - in_p) * 28.0
                d.text((W / 2, H * 0.29 + dy * 0.5),
                       "X hid them behind a click.",
                       fill=with_alpha(TEXT, a), font=f_h2, anchor="mm")
                d.text((W / 2, H * 0.365 + dy * 0.5),
                       "One extra tab. Every single post.",
                       fill=with_alpha(MUTED, a), font=f_sub, anchor="mm")

                pw, ph = 1220, 140
                px0, py0 = (W - pw) / 2, H * 0.56 - ph / 2 + dy
                d.rounded_rectangle([px0, py0, px0 + pw, py0 + ph], radius=20,
                                    fill=with_alpha(SURFACE, a),
                                    outline=with_alpha(BORDER, a), width=1)
                col_x = px0 + 215
                d.line([(col_x, py0), (col_x, py0 + ph)], fill=with_alpha(BORDER_SUBTLE, a), width=1)
                d.text((px0 + 44, py0 + ph * 0.5 - 12), "BEFORE", fill=with_alpha(MUTED_DIM, a), font=f_lbl, anchor="lm")
                d.text((px0 + 44, py0 + ph * 0.5 + 14), "Missing views", fill=with_alpha(MUTED_DIM, a), font=f_row_sub, anchor="lm")
                draw_action_row(d, col_x + 76, px0 + pw - 76, py0 + ph * 0.5, 32, f_cnt,
                                show_views=False, dim=True, alpha=a)

        # SCENE 3: REVEAL / AFTER (6.2 -> 10.9s)
        if 6.2 <= t < 11.0:
            in_p = ease_out_expo(prog(t, 6.2, 6.85))
            out_p = 1.0 - ease_in_out_cubic(prog(t, 10.25, 10.9))
            a = in_p * out_p
            if a > 0.008:
                dy = (1.0 - in_p) * 24.0
                h1_p = ease_out_expo(prog(t, 6.3, 6.9))
                h2_p = ease_out_expo(prog(t, 6.55, 7.15))
                d.text((W / 2, H * 0.245 + (1 - h1_p) * 18.0),
                       "Views are back.",
                       fill=with_alpha(TEXT, a * h1_p), font=f_h1, anchor="mm")
                d.text((W / 2, H * 0.35 + (1 - h2_p) * 18.0),
                       "Right before Grok.",
                       fill=with_alpha(TEXT_SOFT, a * h2_p), font=f_h1, anchor="mm")

                pw, ph = 1220, 148
                px0, py0 = (W - pw) / 2, H * 0.585 - ph / 2 + dy
                d.rounded_rectangle([px0, py0, px0 + pw, py0 + ph], radius=20,
                                    fill=with_alpha(SURFACE_ALT, a),
                                    outline=with_alpha((29, 155, 240, 110), a), width=1)
                col_x = px0 + 215
                d.line([(col_x, py0), (col_x, py0 + ph)], fill=with_alpha(BORDER, a), width=1)
                d.text((px0 + 44, py0 + ph * 0.5 - 12), "AFTER", fill=with_alpha(ACCENT_MUTED, a), font=f_lbl, anchor="lm")
                d.text((px0 + 44, py0 + ph * 0.5 + 14), "Restored natively", fill=with_alpha(MUTED, a), font=f_row_sub, anchor="lm")

                v_p = prog(t, 6.95, 7.55)
                v_scale = 0.72 + 0.28 * ease_out_back(v_p) if v_p > 0 else 0.0
                v_alpha = clamp(v_p * 2.5) * a
                cnt_p = ease_out_cubic(prog(t, 7.0, 8.2))
                v_text = f"{round(cnt_p * 1.7, 1):.1f}K" if cnt_p < 0.99 else "1.7K"

                draw_action_row(d, col_x + 76, px0 + pw - 76, py0 + ph * 0.5, 32, f_cnt,
                                show_views=True, views_text=v_text,
                                views_alpha=v_alpha, views_scale=max(0.1, v_scale),
                                highlight_views=True, dim=False, alpha=a, pill_fill_alpha=0.14)

                cap_p = ease_out_expo(prog(t, 7.8, 8.4))
                d.text((W / 2, H * 0.765 + (1 - cap_p) * 12.0),
                       "Grok and every native X control stay untouched.",
                       fill=with_alpha(MUTED, a * cap_p), font=f_sub, anchor="mm")

        # SCENE 4: PILLARS (10.6 -> 14.9s)
        if 10.6 <= t < 15.0:
            out_p = 1.0 - ease_in_out_cubic(prog(t, 14.25, 14.9))
            hd_p = ease_out_expo(prog(t, 10.6, 11.1))
            d.text((W / 2, H * 0.265 + (1 - hd_p) * 16.0),
                   "Built with zero compromises.",
                   fill=with_alpha(TEXT, hd_p * out_p), font=f_h2, anchor="mm")

            cards = [
                ("0", "Extra Requests", "Reads only data X already\nloads in your browser.", 10.85),
                ("100%", "Local & Private", "No servers. No analytics.\nNo tracking. Ever.", 11.10),
                ("MV3", "Feels Native", "Shadow DOM pill for Light,\nDim & Lights Out themes.", 11.35),
            ]
            cw, ch, gap = 450, 276, 42
            start_x = (W - (3 * cw + 2 * gap)) / 2
            cy = H * 0.56
            for idx, (num, title, desc, st) in enumerate(cards):
                cp = ease_out_expo(prog(t, st, st + 0.55))
                a = cp * out_p
                if a <= 0.008:
                    continue
                x0 = start_x + idx * (cw + gap)
                y0 = cy - ch / 2 + (1 - cp) * 26.0
                d.rounded_rectangle([x0, y0, x0 + cw, y0 + ch], radius=20,
                                    fill=with_alpha(SURFACE, a),
                                    outline=with_alpha(BORDER, a), width=1)
                d.text((x0 + 38, y0 + 68), num, fill=with_alpha(ACCENT_MUTED, a), font=f_card_num, anchor="lm")
                d.text((x0 + 38, y0 + 144), title, fill=with_alpha(TEXT, a), font=f_card_title, anchor="lm")
                d.multiline_text((x0 + 38, y0 + 184), desc, fill=with_alpha(MUTED, a), font=f_card_desc, spacing=8)

        # SCENE 5: OUTRO (14.6 -> 18.0s)
        if t >= 14.6:
            in_p = ease_out_expo(prog(t, 14.6, 15.25))
            s_pop = 0.82 + 0.18 * ease_out_back(prog(t, 14.6, 15.3))
            icon_sz = 112 * s_pop
            draw_brand_icon(d, W / 2 - icon_sz / 2, H * 0.34 - icon_sz / 2, icon_sz,
                            bg_color=with_alpha(SURFACE, in_p),
                            bar_color=with_alpha(ACCENT, in_p),
                            border_color=with_alpha(BORDER, in_p))

            t_in = ease_out_expo(prog(t, 14.85, 15.45))
            d.text((W / 2, H * 0.495 + (1 - t_in) * 14.0), "Views for X",
                   fill=with_alpha(TEXT, t_in), font=f_h1, anchor="mm")
            sub_in = ease_out_expo(prog(t, 15.1, 15.7))
            d.text((W / 2, H * 0.595 + (1 - sub_in) * 12.0),
                   "Views are back. Right before Grok.",
                   fill=with_alpha(TEXT_SOFT, sub_in), font=f_sub, anchor="mm")

            cta_in = ease_out_expo(prog(t, 15.35, 15.95))
            pw, ph = 460, 56
            px0, py0 = W / 2 - pw / 2, H * 0.70 - ph / 2 + (1 - cta_in) * 12.0
            d.rounded_rectangle([px0, py0, px0 + pw, py0 + ph], radius=ph / 2,
                                fill=with_alpha(SURFACE_ALT, cta_in),
                                outline=with_alpha((29, 155, 240, 120), cta_in), width=1)
            d.text((W / 2, py0 + ph / 2), "github.com/Anos714/betterX",
                   fill=with_alpha(TEXT, cta_in), font=f_pill, anchor="mm")

            foot_in = ease_out_expo(prog(t, 15.65, 16.25))
            d.text((W / 2, H * 0.795), "UNOFFICIAL  ·  CHROME MV3  ·  MIT LICENSE  ·  V1.0.0",
                   fill=with_alpha(MUTED, foot_in), font=f_cta, anchor="mm")

        frame.alpha_composite(ov)
        proc.stdin.write(frame.convert("RGB").tobytes())

    proc.stdin.close()
    ret = proc.wait()
    if os.path.exists(wav_path):
        os.remove(wav_path)
    if ret != 0:
        sys.exit(ret)
    print(f"Saved 60fps launch video with soundtrack: {out_mp4}")


if __name__ == "__main__":
    build_cover_image()
    build_launch_video()
