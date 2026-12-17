FROM node:22-bookworm-slim AS frontend-build

WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim

# Which seminar folder to run (seminars/<name>). Empty: the repo's only seminar besides example
ARG SEMINAR=
ENV SEMINAR=${SEMINAR}
ENV NODE_ENV=production
ENV STUDIO_DATA_DIR=/data

WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY seminars/ /app/seminars/
COPY --from=frontend-build /app/frontend/dist/frontend/browser /app/frontend/dist/frontend/browser

RUN mkdir -p /data/uploads
VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "index.js"]