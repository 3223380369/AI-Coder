#!/usr/bin/env python3
# 本地 MusicGen 服务：不联网生成，模型目录由环境变量 MUSICGEN_MODEL 指定。
# 仅用标准库 HTTP server + transformers，避免给桌面端引入 Web 框架。
import io
import json
import os
import sys
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import torch
from transformers import AutoProcessor, MusicgenForConditionalGeneration

MODEL = os.environ.get("MUSICGEN_MODEL", "facebook/musicgen-small")
DEVICE = os.environ.get("MUSICGEN_DEVICE", "auto")
if DEVICE == "auto":
    DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
elif DEVICE == "cuda" and not torch.cuda.is_available():
    DEVICE = "cpu"
HOST = os.environ.get("MUSICGEN_HOST", "127.0.0.1")
PORT = int(os.environ.get("MUSICGEN_PORT", "18120"))


def log(*a):
    print(*a, flush=True)


log("loading processor", MODEL)
processor = AutoProcessor.from_pretrained(MODEL, local_files_only=os.path.isdir(MODEL))
log("loading model", MODEL, "device", DEVICE)
model = MusicgenForConditionalGeneration.from_pretrained(
    MODEL,
    local_files_only=os.path.isdir(MODEL),
    torch_dtype=torch.float32 if DEVICE == "cpu" else torch.float16,
)
model.to(DEVICE)
model.eval()
log("ready")


def wav_bytes(samples, sample_rate):
    pcm = np.clip(samples, -1.0, 1.0)
    pcm = (pcm * 32767.0).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def generate(payload):
    prompt = str(payload.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("prompt is required")
    duration = float(payload.get("duration") or 8)
    duration = max(0.5, duration)
    seed = int(payload.get("seed") or 42)
    steps = int(payload.get("steps") or 0)
    guidance = float(payload.get("guidance") or 3.0)
    torch.manual_seed(seed)
    inputs = processor(text=[prompt], padding=True, return_tensors="pt").to(DEVICE)
    # MusicGen 的帧率是 50Hz；留 1 帧余量，避免生成短于请求。
    max_new_tokens = int(duration * 50) + 1
    kwargs = dict(
        do_sample=True,
        guidance_scale=guidance,
        max_new_tokens=max_new_tokens,
    )
    with torch.no_grad():
        audio = model.generate(**inputs, **kwargs)
    sr = int(model.config.audio_encoder.sampling_rate)
    samples = audio[0, 0].detach().cpu().float().numpy()
    return wav_bytes(samples, sr), sr, len(samples) / sr


class Handler(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            self._json(200, {"ok": True, "engine": "musicgen", "model": MODEL, "device": DEVICE})
        else:
            self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        if self.path != "/generate":
            self._json(404, {"ok": False, "error": "not found"})
            return
        try:
            n = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(n) or b"{}")
            t0 = time.time()
            data, sr, seconds = generate(payload)
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-Sample-Rate", str(sr))
            self.send_header("X-Duration", str(seconds))
            self.send_header("X-Elapsed", str(time.time() - t0))
            self.end_headers()
            self.wfile.write(data)
        except Exception as exc:
            log("generate failed", repr(exc))
            self._json(500, {"ok": False, "error": str(exc)})

    def log_message(self, fmt, *args):
        log("http", fmt % args)


if __name__ == "__main__":
    from http.server import ThreadingHTTPServer
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    log("listening", HOST, PORT)
    srv.serve_forever()
