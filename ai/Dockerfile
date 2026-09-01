# syntax=docker/dockerfile:1.9
# Build context is ./ai.
ARG PYTHON_VERSION=3.12

# ffmpeg: the **lgpl** BtbN build (111 MB binary) rather than gpl (140 MB).
# extractor.py only ever runs `-vn -acodec pcm_s16le -f wav` — demux + audio decode +
# native PCM encode — and every codec on that path is native LGPL code. The GPL
# encoders (x264/x265) that account for the 29 MB difference were never reachable.
#
# Host matters: johnvansickle.com ships a smaller 76 MB static build but intermittently
# serves an HTML page instead of the tarball to GitHub runner IPs, which surfaces only
# as an opaque `xz: File format not recognized`. GitHub releases are reliable from
# Actions, and the `xz -t` check below turns any future bad payload into a clear error.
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
# The uv cache mount is a different filesystem from /deps, so uv cannot hardlink and
# warns on every build before falling back to copying. Say so up front instead.
ENV UV_LINK_MODE=copy
# NOTE: no __pycache__ prune here. uv does not byte-compile unless asked
# (--compile-bytecode), so there is nothing to delete — and the Lambda Python base
# image is minimal with no findutils, so a `find` call fails with "command not found".
RUN --mount=type=cache,target=/root/.cache/uv \
    uv export --locked --no-dev --no-emit-project -q -o /tmp/req.txt \
 && uv pip install --target /deps -r /tmp/req.txt

FROM public.ecr.aws/lambda/python:${PYTHON_VERSION}
# Bump this date to force a fresh `dnf upgrade` (picks up new AL2023 security patches).
# This is to solve trivy finding new vulns in package versions that are already in docker's build cache (would not be updated otherwise).
ARG OS_REFRESH=2026-09-01
RUN dnf --releasever=latest upgrade -y && dnf clean all

ENV PYTHONUNBUFFERED=1
COPY --from=ffmpeg /ffmpeg /usr/local/bin/ffmpeg
COPY --from=deps   /deps   ${LAMBDA_TASK_ROOT}
COPY app/              ${LAMBDA_TASK_ROOT}/app/
COPY lambda_handler.py ${LAMBDA_TASK_ROOT}/
CMD ["lambda_handler.handler"]
