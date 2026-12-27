"""대본 문단들을 음성으로 만들고 장마다 MP3 하나로 이어 붙인다. build-audio.mjs 가 부른다.

    <.tts/venv 의 python> tools/tts/synth.py <job.json>

job.json:
  { "supertonic": ".tts/supertonic", "voice": "M1", "speed": 1.05, "steps": 8,
    "chapters": [ { "out": "../gallery-audio/bvh.<hash>.mp3", "timings": ".tts/timings/bvh.json",
                    "blocks": [ { "wav": ".tts/cache/<hash>.wav", "text": "읽을 문장", "gap": 0.45 } ] } ] }

문단 음성은 wav 경로(= 대본과 목소리의 해시)로 캐시되므로 이미 있는 문단은 다시 만들지 않는다.
timings 에는 문단별 [시작, 끝] 초가 순서대로 들어간다.
"""

import json
import os
import sys
import time

import numpy as np
import soundfile as sf

job = json.load(open(sys.argv[1], encoding="utf-8"))
sys.path.insert(0, os.path.join(job["supertonic"], "py"))
from helper import load_text_to_speech, load_voice_style  # noqa: E402

tts = None
style = None


def synthesize(text: str) -> np.ndarray:
    global tts, style
    if tts is None:
        tts = load_text_to_speech(os.path.join(job["supertonic"], "assets", "onnx"), False)
        style = load_voice_style([os.path.join(job["supertonic"], "assets", "voice_styles", job["voice"] + ".json")])
    wav, duration = tts(text, "ko", style, job["steps"], job["speed"])
    return wav[0, : int(tts.sample_rate * float(np.asarray(duration).reshape(-1)[0]))]


for chapter in job["chapters"]:
    blocks = chapter["blocks"]
    missing = [b for b in blocks if not os.path.exists(b["wav"])]
    print(f"{os.path.basename(chapter['out'])}: 문단 {len(blocks)}개 중 {len(missing)}개 새로 생성", flush=True)
    started = time.time()
    for n, block in enumerate(missing, 1):
        os.makedirs(os.path.dirname(block["wav"]), exist_ok=True)
        audio = synthesize(block["text"])
        # 다 쓴 뒤에 이름을 바꿔서, 도중에 끊겨도 반쪽짜리 파일이 캐시에 남지 않게 한다.
        sf.write(block["wav"] + ".part", audio, tts.sample_rate, format="WAV")
        os.replace(block["wav"] + ".part", block["wav"])
        print(f"  {n}/{len(missing)}  {time.time() - started:.0f}s", flush=True)

    parts, timings, at, rate = [], [], 0.0, None
    for block in blocks:
        audio, sr = sf.read(block["wav"], dtype="float32")
        rate = rate or sr
        assert sr == rate, "문단마다 샘플레이트가 다르다"
        timings.append([round(at, 2), round(at + len(audio) / sr, 2)])
        gap = np.zeros(int(sr * block["gap"]), dtype="float32")
        parts += [audio, gap]
        at += (len(audio) + len(gap)) / sr

    os.makedirs(os.path.dirname(chapter["out"]), exist_ok=True)
    # VBR 0.7: 말소리 기준 약 50kbps. 10분에 4MB 안팎.
    sf.write(chapter["out"], np.concatenate(parts), rate, format="MP3", bitrate_mode="VARIABLE", compression_level=0.7)
    os.makedirs(os.path.dirname(chapter["timings"]), exist_ok=True)
    json.dump({"duration": round(at, 2), "blocks": timings}, open(chapter["timings"], "w", encoding="utf-8"))
    print(f"  → {chapter['out']}  {at / 60:.1f}분, {os.path.getsize(chapter['out']) / 1e6:.1f}MB", flush=True)
