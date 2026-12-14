FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY requirements.txt .
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3-venv fonts-dejavu-core \
 && python3 -m venv /opt/branded-python \
 && /opt/branded-python/bin/pip install --no-cache-dir -r requirements.txt \
 && rm -rf /var/lib/apt/lists/*

COPY public/ ./public/
COPY server/ ./server/
COPY skills/ ./skills/
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 \
    PDF_PYTHON=/opt/branded-python/bin/python
EXPOSE 3000
USER node
CMD ["node", "server/index.mjs"]
