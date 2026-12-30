FROM node:22-alpine

LABEL io.modelcontextprotocol.server.name="io.github.utazora/utazora"
LABEL org.opencontainers.image.source="https://github.com/utazora/utazora"
LABEL org.opencontainers.image.description="A local room for coding agents. Connect your tools over MCP, hand off work and review changes together."
LABEL org.opencontainers.image.licenses="MIT"

WORKDIR /app

COPY package.json cli.mjs mcp-stdio.mjs ./
COPY src ./src

ENV NODE_ENV=production \
    AGENT_HUB_DATA_DIR=/data \
    AGENT_HUB_WORK_DIR=/data/work

RUN mkdir -p /data && chown -R node:node /app /data

USER node

EXPOSE 18790

ENTRYPOINT ["node", "--no-warnings"]
CMD ["mcp-stdio.mjs"]
