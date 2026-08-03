# syntax=docker/dockerfile:1.9
# Build context is ./ai.
ARG PYTHON_VERSION=3.12

# ffmpeg: the **lgpl** BtbN build (111 MB binary) rather than gpl (140 MB).
# extractor.py only ever runs `-vn -acodec pcm_s16le -f wav` — demux + audio decode +
# native PCM encode — and every codec on that path is native LGPL code. The GPL
# encoders (x264/x265) that account for the 29 MB difference were never reachable.
#
# Host matters: johnvansickle.com ships a smaller 76 MB static build, but it serves an
# HTML page instead of the tarball to GitHub runner IPs, which surfaced only as an
# opaque `xz: File format not recognized`. GitHub releases are reachable from Actions.
FROM alpine:3 AS ffmpeg
ARG FFMPEG_URL=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-lgpl.tar.xz
RUN apk add --no-cache curl tar xz \
 && curl -fsSL --retry 3 --retry-all-errors -o /tmp/ff.tar.xz "$FFMPEG_URL" \
 && { xz -t /tmp/ff.tar.xz || { echo "ERROR: $FFMPEG_URL returned a non-xz payload:"; head -c 300 /tmp/ff.tar.xz; exit 1; }; } \
 && tar -xJf /tmp/ff.tar.xz -C /tmp \
 && mv /tmp/ffmpeg-*/bin/ffmpeg /ffmpeg

FROM public.ecr.aws/lambda/python:${PYTHON_VERSION} AS deps
COPY --from=ghcr.io/astral-sh/uv:0.12 /uv /usr/local/bin/uv
# uv.lock pins the exact resolution; --locked fails rather than silently re-resolving.
COPY pyproject.toml uv.lock ./
# Cache mount reuses uv's wheel cache across builds without shipping it in the image.
RUN --mount=type=cache,target=/root/.cache/uv \
    uv export --locked --no-dev --no-emit-project -o /tmp/req.txt \
 && uv pip install --target /deps -r /tmp/req.txt \
 && find /deps -name '__pycache__' -type d -prune -exec rm -rf {} +

FROM public.ecr.aws/lambda/python:${PYTHON_VERSION}
# No PYTHONDONTWRITEBYTECODE: /var/task is read-only at runtime, so Python cannot
# write .pyc there anyway — the variable was a no-op.
ENV PYTHONUNBUFFERED=1
COPY --from=ffmpeg /ffmpeg /usr/local/bin/ffmpeg
COPY --from=deps   /deps   ${LAMBDA_TASK_ROOT}
COPY app/              ${LAMBDA_TASK_ROOT}/app/
COPY lambda_handler.py ${LAMBDA_TASK_ROOT}/
CMD ["lambda_handler.handler"]
