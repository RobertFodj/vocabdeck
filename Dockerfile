FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PORT=8000 \
    VOCABDECK_DB=/data/vocabdeck.db

WORKDIR /app

# Tesseract powers the local (no-API) photo reading.
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir pillow psycopg2-binary

COPY server.py ./
COPY static ./static

RUN mkdir -p /data

EXPOSE 8000

CMD ["python3", "server.py"]
