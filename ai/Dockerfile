FROM public.ecr.aws/lambda/python:3.12

# Install uv
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

# Install ffmpeg for video audio extraction (static build from BtbN/FFmpeg-Builds)
RUN dnf install -y tar xz && \
    curl -fL https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz -o /tmp/ffmpeg.tar.xz && \
    tar -xf /tmp/ffmpeg.tar.xz -C /tmp && \
    mv /tmp/ffmpeg-*-linux64-gpl/bin/ffmpeg /usr/local/bin/ && \
    rm -rf /tmp/ffmpeg* && \
    dnf clean all

# Install Python dependencies from pyproject.toml into the Lambda task root
RUN uv pip install --target ${LAMBDA_TASK_ROOT} --no-cache -r pyproject.toml

# Copy application code
COPY app/ ${LAMBDA_TASK_ROOT}/app/
COPY lambda_handler.py ${LAMBDA_TASK_ROOT}/

# Lambda will invoke this handler
CMD ["lambda_handler.handler"]
