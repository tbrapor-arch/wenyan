#!/usr/bin/env python3
"""入門 audio: rumen/NNN-*.yaml -> audio/NNN/LL.mp3 (dialogue line n) and audio/NNN/xLL.mp3 (translation exercise n)

Two synthetic voices for the whole course, one woman and one man, from Kokoro-82M-v1.1-zh (Apache 2.0, runs on the
machine, no account): zf_001 and zm_010. Who speaks with which voice: rumen/voices.tsv (speaker <TAB> f|m).

The voice does not guess the readings: it is given the lesson's own pinyin, syllable by syllable (so 还 hái / huán,
得 de / děi, 长 cháng / zhǎng are said as written), plus the third-tone change that the course does not write
(你好 ní hǎo, L1 n.2). Words come from the build's own cut.

  python3 -I tools/tts.py --model DIR             make what is new or changed (needs onnxruntime, numpy, ffmpeg)
  python3 -I tools/tts.py --model DIR --lesson 15 --force
  python3 -I tools/tts.py --check                 list missing or stale clips (no model needed)

DIR = the unpacked kokoro-multi-lang-v1_1 (github.com/k2-fsa/sherpa-onnx, release tts-models): model.onnx,
voices.bin, tokens.txt, lexicon-zh.txt.

audio/index.json keeps a hash of (voice, speed, characters, pinyin) for each clip. The build gives a line its audio
only when the hash still matches, so an edited line goes silent until it is made again.
"""
import argparse, hashlib, json, re, subprocess, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
AUDIO, INDEX = ROOT / "audio", ROOT / "audio" / "index.json"
VOICES = {"f": ("zf_001", 3), "m": ("zm_010", 59)}      # name, row in voices.bin
VERSION = 2
HAN = re.compile(r"[㐀-鿿〇]")
PUNCT = {"，": ",", "、": ",", "；": ";", "：": ":", "。": ".", "！": "!", "？": "?", "…": "…", "—": "—"}


def speed(lesson):
    return .85 if lesson <= 21 else .92 if lesson <= 49 else 1.0


def voices():
    out = {}
    for ln in (ROOT / "rumen" / "voices.tsv").read_text(encoding="utf-8").splitlines():
        if ln.strip() and not ln.startswith("#"):
            who, v = ln.split("\t")[:2]
            out[who] = v.strip()
    return out


def clip_hash(lesson, voice, h, py):
    return hashlib.sha1(f"{VERSION}|{VOICES[voice][0]}|{speed(lesson)}|{h}|{py}".encode()).hexdigest()[:10]


def clips(L, who):
    """(name, voice, characters, pinyin, item) for each clip of a lesson."""
    for l in L["lines"]:
        yield f"{l['n']:02d}", who.get(l.get("who"), "f"), l["h"], l["py"], l
    for i, e in enumerate((L.get("exercise") or {}).get("translate", []), 1):
        yield f"x{i:02d}", "fm"[(i - 1) % 2], e["h"], e["py"], e


def attach(L):
    """Called by the build: sets item['audio'] where the clip on disk is the one for this text."""
    who, idx = voices(), json.loads(INDEX.read_text()) if INDEX.exists() else {}
    n = 0
    for name, v, h, py, item in clips(L, who):
        k, x = f"{L['id']:03d}/{name}", clip_hash(L["id"], v, h, py)
        if idx.get(k) == x:
            item["audio"] = f"audio/{k}.mp3?v={x}"
            n += 1
    return n


# ---------- pinyin -> the model's symbols
def tone_of(s):
    marks = {"\u0304": 1, "\u0301": 2, "\u030c": 3, "\u0300": 4}
    return next((marks[c] for c in unicodedata.normalize("NFD", s) if c in marks), 5)


def syllable_table(lexicon):
    """toneless pinyin -> symbols, read off the one-character entries of the model's own lexicon"""
    from collections import Counter, defaultdict
    from pypinyin import pinyin, Style
    from rumen import toneless
    seen = defaultdict(Counter)
    for ln in lexicon.read_text(encoding="utf-8").splitlines():
        w, *sy = ln.split()
        if len(w) == 1 and HAN.match(w) and sy and sy[-1] in "12345":
            r = pinyin(w, style=Style.TONE, heteronym=True)[0]
            if len({toneless(x) for x in r}) == 1:
                seen[toneless(r[0])][tuple(sy[:-1])] += 1
    # syllables whose only characters have several readings
    extra = {"shei": "ㄕ ㄟ", "dei": "ㄉ ㄟ", "zhei": "ㄓ ㄟ", "nei": "ㄋ ㄟ", "me": "ㄇ ㄜ", "ne": "ㄋ ㄜ", "lo": "ㄌ ㄛ", "yo": "ㄧ ㄛ",
             "o": "ㄛ", "ei": "ㄟ", "gei": "ㄍ ㄟ", "zei": "ㄗ ㄟ", "sha": "ㄕ ㄚ", "a": "ㄚ", "e": "ㄜ",
             "neng": "ㄋ ㄥ", "lia": "ㄌ 压", "zhuai": "ㄓ 外"}
    return {**{k: v.split() for k, v in extra.items()}, **{k: list(c.most_common(1)[0][0]) for k, c in seen.items()}}


def sandhi(words):
    """words = [[(syllable, tone)…]…] with None at a pause. Third tones: every 3 before a 3 inside a word rises;
    between words, from right to left, a 3 rises before a word that still begins with a 3 (我很好 wǒ hén hǎo)."""
    for w in words:
        if w:
            for i in range(len(w) - 1):
                if w[i][1] == 3 and w[i + 1][1] == 3:
                    w[i][1] = 2
    for a, b in reversed(list(zip(words, words[1:]))):
        if a and b and a[-1][1] == 3 and b[0][1] == 3:
            a[-1][1] = 2
    return words


def symbols(toks, table):
    """The build's tokens (word, pinyin) -> the model's symbols, words separated by '/' as in its training."""
    from rumen import py_syllables, toneless
    words = []
    for t in toks:
        if t.get("k"):
            w = []
            for s, _ in py_syllables(t["p"]):
                if s.lower() == "r" and w:
                    w[-1][0] += "R"
                else:
                    w.append([toneless(s), tone_of(s)])
            words.append(w)
        else:
            words.append("".join(PUNCT.get(c, "") for c in t["s"]) or None)
    flat = sandhi([w if isinstance(w, list) else None for w in words])
    out = []
    for w, f in zip(words, flat):
        if f:
            if out and out[-1] not in ",;:.!?…—":
                out.append("/")
            for s, tone in f:
                er = s.endswith("R")
                s = s.rstrip("R")
                if er and s == "zhe":
                    out += ["ㄓ", "ㄦ", str(tone)]
                else:
                    if s not in table:
                        raise KeyError(f"no sound for '{s}'")
                    out += table[s] + (["R"] if er else []) + [str(tone)]
        elif w:
            for c in w:
                if not (out and out[-1] == c):
                    out.append(c)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--model", type=Path)
    ap.add_argument("--lesson", type=int, action="append")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    import yaml
    import rumen as R
    who, idx = voices(), json.loads(INDEX.read_text()) if INDEX.exists() else {}
    loaded = [(f, yaml.safe_load(f.read_text(encoding="utf-8"))) for f in sorted((ROOT / "rumen").glob("[0-9]*.yaml"))]
    jobs, want = [], set()
    r = R.Rumen(lambda f, m: sys.exit(f"{f.name}: {m}"))
    import contextlib, io
    with contextlib.redirect_stdout(io.StringIO()):
        r.track(loaded)
    for _, L in loaded:
        for l in L["lines"]:
            if l.get("who") and l["who"] not in who:
                sys.exit(f"L{L['id']}: speaker {l['who']} is not in rumen/voices.tsv")
        for name, v, h, py, item in clips(L, who):
            k, x = f"{L['id']:03d}/{name}", clip_hash(L["id"], v, h, py)
            want.add(k)
            if (idx.get(k) != x or not (AUDIO / f"{k}.mp3").exists() or a.force) and (not a.lesson or L["id"] in a.lesson):
                jobs.append((k, x, v, speed(L["id"]), item["toks"], h))
    stale = [k for k in idx if k not in want]
    if a.check:
        print(f"{len(want)} clips wanted, {len(jobs)} missing or stale, {len(stale)} no longer used")
        return sys.exit(1 if jobs or stale else 0)
    for k in stale:
        (AUDIO / f"{k}.mp3").unlink(missing_ok=True)
        del idx[k]
    if jobs:
        import numpy as np
        import onnxruntime as ort
        ids = {}
        for ln in (a.model / "tokens.txt").read_text(encoding="utf-8").splitlines():
            s, i = ln.rsplit(" ", 1)
            ids[s] = int(i)
        table = syllable_table(a.model / "lexicon-zh.txt")
        style = np.fromfile(a.model / "voices.bin", dtype=np.float32).reshape(-1, 510, 1, 256)
        net = ort.InferenceSession(str(a.model / "model.onnx"))
    for i, (k, x, v, sp, toks, h) in enumerate(jobs, 1):
        t = [ids[s] for s in symbols(toks, table)]
        wav = net.run(["audio"], {"tokens": np.array([[0, *t, 0]], dtype=np.int64),
                                  "style": style[VOICES[v][1]][len(t)], "speed": np.array([sp], dtype=np.float32)})[0]
        out = AUDIO / f"{k}.mp3"
        out.parent.mkdir(parents=True, exist_ok=True)
        wav = np.asarray(wav, dtype=np.float32).ravel()
        loud = np.sqrt(np.mean(wav[np.abs(wav) > .01] ** 2)) if (np.abs(wav) > .01).any() else 1
        wav = np.clip(wav * min(.1 / loud, .95 / np.abs(wav).max()), -1, 1)     # the same loudness for both voices
        wav = np.concatenate([wav, np.zeros(4800, np.float32)]).astype(np.float32)              # 0.2 s: the end is not clipped
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", "24000", "-ac", "1", "-i", "-",
                        "-c:a", "libmp3lame", "-b:a", "40k", str(out)], input=wav.tobytes(), check=True)
        idx[k] = x
        if i % 25 == 0 or i == len(jobs):
            INDEX.write_text(json.dumps(dict(sorted(idx.items())), indent=0) + "\n")
            print(f"{i}/{len(jobs)}  {k}  {h}", flush=True)
    if stale and not jobs:
        INDEX.write_text(json.dumps(dict(sorted(idx.items())), indent=0) + "\n")
    print(f"{len(jobs)} made, {len(want) - len(jobs)} unchanged, {len(stale)} removed")


if __name__ == "__main__":
    main()
