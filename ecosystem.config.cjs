module.exports = {
  apps: [
    {
      name: "horus-api",
      script: "server.js",
      cwd: "/home/ubu/horus-v5",

      env: {
        NODE_ENV: "development",
        HORUS_AUTH_USER: "ubu",
        HORUS_AUTH_HASH: "$2b$12$AWH1vaThnVR4nk2Q9SxSi.lSMVp.wde7ughsU.DaqHys22t8hwgC.",
        HORUS_ENABLE_PTY: "1"
      },

      env_production: {
        NODE_ENV: "production",
        HORUS_AUTH_USER: "ubu",
        HORUS_AUTH_HASH: "$2b$12$AWH1vaThnVR4nk2Q9SxSi.lSMVp.wde7ughsU.DaqHys22t8hwgC.",
        HORUS_ENABLE_PTY: "1"
      }
    }
  ]
};
