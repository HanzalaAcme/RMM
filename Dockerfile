FROM node:22-alpine AS build
WORKDIR /app
ARG VITE_STAFF_WORKSPACE_URL
ENV VITE_STAFF_WORKSPACE_URL=$VITE_STAFF_WORKSPACE_URL
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache ca-certificates \
    && wget -q -O /etc/ssl/certs/aws-rds-eu-west-1.pem https://truststore.pki.rds.amazonaws.com/eu-west-1/eu-west-1-bundle.pem \
    && test -s /etc/ssl/certs/aws-rds-eu-west-1.pem
LABEL org.opencontainers.image.title="ACME Global Hub RMM"
LABEL org.opencontainers.image.description="Recruitment Management Module API and web application"
ENV NODE_ENV=production
ENV PORT=4141
ENV HOST=0.0.0.0
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/aws-rds-eu-west-1.pem
COPY package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node --from=build /app/server ./server
COPY --chown=node:node --from=build /app/dist ./dist
COPY --chown=node:node --from=build /app/scripts ./scripts
COPY --chown=node:node --from=build /app/docs/api ./docs/api
RUN mkdir -p /app/data/applicant-documents && chown -R node:node /app/data
USER node
EXPOSE 4141
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4141) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "--no-warnings", "server/index.js"]
