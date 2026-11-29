FROM oven/bun:1.4.5

WORKDIR /workspace
COPY . .

RUN bun install --frozen-lockfile \
  && bun run build \
  && cd examples/payload-sandbox \
  && bun install --frozen-lockfile

WORKDIR /workspace/examples/payload-sandbox
EXPOSE 3000

CMD ["sh", "-c", "bun run setup && bun run dev:docker"]
