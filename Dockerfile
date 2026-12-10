# Production container for Google Cloud Run
FROM node:22-slim

WORKDIR /app

# Install native build tools needed for better-sqlite3 if prebuilt binary is unavailable
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["npm", "start"]
