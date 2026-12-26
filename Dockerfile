FROM node:26-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
COPY scripts/setup-model.mjs ./scripts/
RUN ONNXRUNTIME_NODE_INSTALL=skip npm ci && npm run model:setup
COPY tsconfig.json ./
COPY src ./src
COPY public ./public
RUN npm run build && npm prune --omit=dev

FROM node:26-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
COPY py/requirements.txt ./py/
RUN python3 -m venv /opt/seed && /opt/seed/bin/pip install --no-cache-dir -r py/requirements.txt
COPY py/seed.py py/schema.sql ./py/
RUN /opt/seed/bin/python -c "import sys; sys.path.insert(0,'py'); import seed; seed.dataset()"
COPY --from=build /app/.genie-model ./.genie-model
COPY --from=build /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY public ./public
COPY db ./db
COPY scripts/migrate.mjs ./scripts/
COPY package.json ./
USER node
EXPOSE 3000
CMD ["sh","-ec","node scripts/migrate.mjs && /opt/seed/bin/python py/seed.py && exec node node_modules/next/dist/bin/next start -H 0.0.0.0"]
