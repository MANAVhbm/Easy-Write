FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=5000

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY server.py export_onnx.py ./
COPY index.html styles.css main.js ./
COPY js/ ./js/

EXPOSE 5000

CMD ["python", "server.py"]