FROM node:18-alpine

WORKDIR /app

# better-sqlite3 adalah native addon (perlu dikompilasi saat npm install).
# Alpine butuh python3/make/g++ untuk itu (image Node biasa sudah punya,
# alpine tidak). Paket ini cuma dipakai saat build, image tetap ringan.
RUN apk add --no-cache python3 make g++

COPY package.json ./
RUN npm install --omit=dev

COPY src ./src

ENV PORT=80
EXPOSE 80

CMD ["node", "src/server.js"]
