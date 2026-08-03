# syntax=docker/dockerfile:1.9
# Build context is ./ai.
ARG PYTHON_VERSION=3.12

# ffmpeg: 76 MB static release build instead of the 140 MB BtbN gpl one. extractor.py
# only ever runs `-vn -acodec pcm_s16le -f wav`, i.e. demux + audio decode + native PCM
# encode, so no GPL encoder is needed. Genuinely static (BtbN's is not), already stripped.
FROM alpine:3 AS ffmpeg
RUN apk add --no-cache curl tar xz \
 && curl -fsSL --retry 3 https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz \
    | tar -xJ -C /tmp \
 && mv /tmp/ffmpeg-*/ffmpeg /ffmpeg

FROM public.ecr.aws/lambda/python:${PYTHON_VERSION} AS deps
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
COPY pyproject.toml .
# Cache mount reuses uv's wheel cache across builds without shipping it in the image.
RUN --mount=type=cache,target=/root/.cache/uv \
    uv pip install --target /deps -r pyproject.toml \
 && find /deps -name '__pycache__' -type d -prune -exec rm -rf {} +

FROM public.ecr.aws/lambda/python:${PYTHON_VERSION}
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY --from=ffmpeg /ffmpeg /usr/local/bin/ffmpeg
COPY --from=deps   /deps   ${LAMBDA_TASK_ROOT}
COPY app/              ${LAMBDA_TASK_ROOT}/app/
COPY lambda_handler.py ${LAMBDA_TASK_ROOT}/
CMD ["lambda_handler.handler"]
