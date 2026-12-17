FROM node:22-bookworm-slim AS frontend-build

WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim

# Which seminar folder to build (seminars/<name>). Only that folder goes into the image,
# so the demo image holds nothing of another seminar: docker build --build-arg SEMINAR=demo .
ARG SEMINAR=gur
ENV SEMINAR=${SEMINAR}
ENV NODE_ENV=production
ENV STUDIO_DATA_DIR=/data

WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY seminars/${SEMINAR}/ /app/seminars/${SEMINAR}/
COPY --from=frontend-build /app/frontend/dist/frontend/browser /app/frontend/dist/frontend/browser

RUN mkdir -p /data/uploads
VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "index.js"]