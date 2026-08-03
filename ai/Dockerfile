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
