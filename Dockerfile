FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production TZ=America/Bogota
RUN apk add --no-cache tzdata
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["node", "--no-warnings", "src/server.js"]
