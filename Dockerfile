FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional
COPY . .
ENV HOST=0.0.0.0 PORT=7777
EXPOSE 7777
USER node
CMD ["node", "server.js"]
