# Imagem do piloto Primavista (sem dependências: só o Node 22). Pensada para Fly.io, Render, Railway ou qualquer servidor com Docker.
FROM node:22-slim
WORKDIR /app
COPY . .
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATA_DIR=/data \
    COOKIE_SECURE=1 \
    TRUST_PROXY=1
# o banco fica em /data: monte um disco persistente nesse caminho (no Railway, crie um Volume em /data; não use a instrução VOLUME aqui, o Railway a recusa)
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/api/saude').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server/server.js"]
