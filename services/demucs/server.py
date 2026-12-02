"""Demucs htdemucs_6s on Cloud Run. Cloud Run IAM is the only authentication."""

import io
import subprocess
import tempfile
import threading
import time
import uuid
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

STEMS = ("drums", "bass", "vocals", "guitar", "piano", "other")
MAX_BYTES = 8_000_000
MAX_SECONDS = 60
JOB_TTL = 600
PORT = int(__import__("os").environ.get("PORT", "8080"))

# Use the GPU when the service has one, otherwise run on the CPU (slower, same output).
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
if DEVICE == "cpu":
    torch.set_num_threads(int(__import__("os").environ.get("OMP_NUM_THREADS", "4")))
print(f"device {DEVICE}", flush=True)

MODEL = get_model("htdemucs_6s")
MODEL.eval()
MODEL.to(DEVICE)
MISSING = [name for name in STEMS if name not in list(MODEL.sources)]
if MISSING:
    raise SystemExit(f"htdemucs_6s is missing {', '.join(MISSING)}")

JOBS = {}
LOCK = threading.Lock()


def prune(now):
    stale = [key for key, job in JOBS.items() if now - job["created"] > JOB_TTL]
    for key in stale:
        JOBS.pop(key, None)


def load_audio(path):
    raw = subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            path,
            "-f",
            "f32le",
            "-acodec",
            "pcm_f32le",
            "-ac",
            str(MODEL.audio_channels),
            "-ar",
            str(MODEL.samplerate),
            "-",
        ],
        stderr=subprocess.PIPE,
    )
    audio = np.frombuffer(raw, dtype=np.float32)
    if audio.size == 0 or audio.size % MODEL.audio_channels:
        raise ValueError("undecodable")
    return torch.from_numpy(audio.reshape(-1, MODEL.audio_channels).T.copy())


def pcm_wav(tensor):
    audio = tensor.detach().float().cpu().numpy()
    audio = np.clip(audio, -1, 1)
    pcm = (audio.T.reshape(-1) * 32767).astype(np.int16)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(audio.shape[0])
        handle.setsampwidth(2)
        handle.setframerate(MODEL.samplerate)
        handle.writeframes(pcm.tobytes())
    return buffer.getvalue()


def separate(data):
    with tempfile.NamedTemporaryFile(suffix=".audio") as handle:
        handle.write(data)
        handle.flush()
        wav = load_audio(handle.name)
    frames = wav.shape[-1]
    if frames < MODEL.samplerate or frames > MODEL.samplerate * MAX_SECONDS:
        raise ValueError("length")
    reference = wav.mean(0)
    centered = (wav - reference.mean()) / (reference.std() + 1e-8)
    with torch.no_grad():
        sources = apply_model(
            MODEL,
            centered[None],
            device=DEVICE,
            shifts=1,
            split=True,
            overlap=0.25,
            progress=False,
        )[0]
    sources = sources * reference.std() + reference.mean()
    by_name = {name: sources[index] for index, name in enumerate(MODEL.sources)}
    duration = frames / MODEL.samplerate
    return {name: pcm_wav(by_name[name]) for name in STEMS}, duration


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print(f"{self.command} {self.path} {args[1] if len(args) > 1 else ''}", flush=True)

    def send_bytes(self, status, body, content_type):
        payload = body if isinstance(body, bytes) else body.encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path == "/health":
            self.send_bytes(200, '{"ready":true}', "application/json")
            return
        parts = self.path.strip("/").split("/")
        if len(parts) == 3 and parts[0] == "jobs" and parts[2] in STEMS:
            with LOCK:
                prune(time.time())
                job = JOBS.get(parts[1])
            if not job or parts[2] not in job["stems"]:
                self.send_bytes(404, "missing", "text/plain")
                return
            self.send_bytes(200, job["stems"][parts[2]], "audio/wav")
            return
        self.send_bytes(404, "missing", "text/plain")

    def do_DELETE(self):
        parts = self.path.strip("/").split("/")
        if len(parts) == 2 and parts[0] == "jobs":
            with LOCK:
                JOBS.pop(parts[1], None)
            self.send_bytes(204, b"", "text/plain")
            return
        self.send_bytes(404, "missing", "text/plain")

    def do_POST(self):
        if self.path != "/split":
            self.send_bytes(404, "missing", "text/plain")
            return
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0 or length > MAX_BYTES:
            self.send_bytes(400, "The clip could not be read.", "text/plain")
            return
        data = self.rfile.read(length)
        if len(data) != length:
            self.send_bytes(400, "The clip could not be read.", "text/plain")
            return
        try:
            with LOCK:
                stems, duration = separate(data)
                prune(time.time())
                job_id = str(uuid.uuid4())
                JOBS[job_id] = {"created": time.time(), "stems": stems, "duration": duration}
        except ValueError:
            self.send_bytes(400, "The clip could not be read.", "text/plain")
            return
        except subprocess.CalledProcessError:
            self.send_bytes(400, "The clip could not be read.", "text/plain")
            return
        except Exception:
            print("split failed", flush=True)
            self.send_bytes(500, "Stem splitting didn't finish.", "text/plain")
            return
        names = ",".join(f'"{name}"' for name in STEMS)
        body = f'{{"jobId":"{job_id}","duration":{duration:.3f},"stems":[{names}]}}'
        self.send_bytes(200, body, "application/json")


def main():
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"listening {PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
