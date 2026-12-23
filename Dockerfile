FROM node:22-bookworm AS build
WORKDIR /app
COPY package*.json ./
COPY web/package*.json ./web/
RUN npm ci --ignore-scripts && npm --prefix web ci --ignore-scripts
RUN cd node_modules/better-sqlite3 && node /usr/local/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js rebuild --release --nodedir=/usr/local
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
RUN npm run build:hosted && npm prune --omit=dev --ignore-scripts

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
COPY --from=build /app/node_modules ./node_modules
RUN node node_modules/playwright/cli.js install --with-deps chromium && \
    apt-get update && apt-get install -y --no-install-recommends fonts-noto-cjk && \
    mkdir -p /state /app/data/discovery && chown node:node /state /app/data/discovery
COPY package.json ./
COPY --from=build /app/dist/src ./dist/src
COPY --from=build /app/web/dist ./web/dist
COPY config ./config
COPY drizzle ./drizzle
USER node
RUN node --input-type=module -e 'import {renderPdf} from "./dist/src/preparation/pdf.js"; import {openDatabase,runMigrations} from "./dist/src/db/client.js"; const db=openDatabase(":memory:");runMigrations(db.db);db.close();if(!(await renderPdf("Synthetic fixture",true)).toString("ascii",0,5).startsWith("%PDF-"))process.exit(1)'
EXPOSE 3001
HEALTHCHECK --interval=60s --timeout=12s CMD node -e 'require("node:http").get({hostname:"127.0.0.1",port:process.env.PORT||3001,path:"/api/health",headers:{Host:new URL(process.env.APP_ORIGIN).host}},res=>process.exit(res.statusCode===200?0:1)).on("error",()=>process.exit(1))'
CMD ["node","dist/src/api/server.js"]
