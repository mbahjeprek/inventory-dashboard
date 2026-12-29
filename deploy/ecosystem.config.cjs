// PM2 process for the office VPS (shared with other apps): the API + built frontend on 127.0.0.1:8120,
// behind the existing Nginx. Secrets come from /opt/agrobarokah/.env (read by dotenv in serve.ts).
module.exports = {
  apps: [
    {
      name: "agrobarokah",
      cwd: "/opt/agrobarokah",
      script: "server/src/serve.ts",
      interpreter: "node",
      interpreter_args: "--import tsx",
      env: { NODE_ENV: "production", PORT: "8120" },
      max_memory_restart: "700M",
    },
  ],
};
