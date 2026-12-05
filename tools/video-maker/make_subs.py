# Urdu subtitles for the tutorial videos.
#   python make_subs.py            -> videos/<id>.ur.vtt for every lesson in subs/ur.json
#   python make_subs.py b-simple   -> one lesson
# Needs: pip install imageio-ffmpeg (same as assemble.py).
#
# Timing: each narration step in lessons.js is followed by a pause of at least ~0.6 s
# (tts.py adds 0.55 s), longer than any pause inside a step. So the speech in the video's
# soundtrack is split into speech runs, and the (steps - 1) longest pauses are the step
# boundaries. Each step's Urdu text is then split into sentences, timed by length.
# Translations: subs/ur.json, one string per narration step ("say") in lessons.js.
# They are a first draft and should be checked by a native Urdu speaker.
import array, json, os, re, subprocess, sys
import imageio_ffmpeg

here = os.path.dirname(os.path.abspath(__file__))
videos = os.path.join(here, '..', '..', 'videos')
RATE, WIN = 8000, 0.02
CUE = 'line:-3 position:42% size:70% align:center'  # third line from the bottom: above the burnt-in English caption, over the canvas


def speech_steps(mp4, k):
    raw = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-loglevel', 'error', '-i', mp4, '-vn', '-ac', '1', '-ar', str(RATE), '-f', 's16le', '-'],
                         capture_output=True, check=True).stdout
    a = array.array('h'); a.frombytes(raw)
    n = int(RATE * WIN)
    rms = [(sum(x * x for x in a[i:i + n]) / n) ** 0.5 for i in range(0, len(a) - n, n)]
    thr = max(rms) * 0.02
    runs, cur, quiet = [], None, 0
    for i, v in enumerate(rms):
        if v > thr:
            if cur is None: cur = [i, i]
            cur[1] = i; quiet = 0
        elif cur is not None:
            quiet += 1
            if quiet * WIN >= 0.22: runs.append(cur); cur = None; quiet = 0
    if cur: runs.append(cur)
    runs = [(s * WIN, (e + 1) * WIN) for s, e in runs if (e - s + 1) * WIN >= 0.08]
    if len(runs) < k: raise SystemExit(f'{mp4}: found {len(runs)} speech runs for {k} steps')
    cuts = sorted(sorted(range(len(runs) - 1), key=lambda i: runs[i + 1][0] - runs[i][1], reverse=True)[:k - 1])
    steps, start = [], 0
    for c in cuts + [len(runs) - 1]:
        steps.append((runs[start][0], runs[c][1])); start = c + 1
    return steps, len(a) / RATE


def sentences(text):
    parts = [p.strip() for p in re.split(r'(?<=[۔!؟?])\s+', text) if p.strip()]
    out = []
    for p in parts:  # very long sentences: split once more at a comma
        if len(p) > 95 and '،' in p:
            mid = p.rfind('،', 0, len(p) // 2 + 20)
            if mid > 20: out += [p[:mid + 1].strip(), p[mid + 1:].strip()]; continue
        out.append(p)
    return out


def ts(t):
    h, t = divmod(t, 3600); m, s = divmod(t, 60)
    return f'{int(h):02d}:{int(m):02d}:{s:06.3f}'


def make(lid, lines):
    mp4 = os.path.join(videos, lid + '.mp4')
    steps, total = speech_steps(mp4, len(lines))
    cues = []
    for i, ((s, e), text) in enumerate(zip(steps, lines)):
        end = min(e + 0.6, steps[i + 1][0] - 0.05 if i + 1 < len(steps) else total)
        parts = sentences(text); weight = sum(len(p) for p in parts)
        t = s
        for p in parts:
            d = (end - s) * len(p) / weight
            cues.append((t, t + d, p)); t += d
    vtt = 'WEBVTT\nKind: subtitles\nLanguage: ur\n\n' + '\n'.join(f'{ts(a)} --> {ts(b)} {CUE}\n{txt}\n' for a, b, txt in cues)
    with open(os.path.join(videos, lid + '.ur.vtt'), 'w', encoding='utf-8', newline='\n') as f:  # LF on every OS
        f.write(vtt)
    return len(cues)


if __name__ == '__main__':
    ur = json.load(open(os.path.join(here, 'subs', 'ur.json'), encoding='utf-8'))
    only = sys.argv[1:]
    for lid, lines in ur.items():
        if only and lid not in only: continue
        print(lid, make(lid, lines), 'cues')
