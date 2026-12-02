FROM pytorch/pytorch:2.4.1-cuda12.1-cudnn9-runtime

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

# Keep the CUDA torch already in the base image. A normal demucs install replaces it with a CPU wheel.
RUN pip install --no-cache-dir --no-deps demucs==4.0.1 \
  && pip install --no-cache-dir einops julius pyyaml tqdm dora-search openunmix lameenc

ENV TORCH_HOME=/opt/torch \
    XDG_CACHE_HOME=/opt/torch \
    PYTHONUNBUFFERED=1 \
    OMP_NUM_THREADS=4

RUN python -c "from demucs.pretrained import get_model; get_model('htdemucs_6s')"

WORKDIR /app
COPY server.py /app/server.py
EXPOSE 8080
CMD ["python", "server.py"]
