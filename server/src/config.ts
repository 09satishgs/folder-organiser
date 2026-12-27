export const config = {
  port: Number(process.env.PORT) || 3004,
  nodeEnv: process.env.NODE_ENV || "development",
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgresql://hmm:hmm_dev_password@localhost:5432/folder_organiser",
  openlist: {
    url: (process.env.OPENLIST_URL || "http://openlist:5244").replace(/\/+$/, ""),
    username: process.env.OPENLIST_USERNAME || "admin",
    password: process.env.OPENLIST_PASSWORD || "",
    staticToken: process.env.OPENLIST_TOKEN || "",
  },
  llm: {
    url: (process.env.LOCAL_LLM_URL || "http://host.docker.internal:11434/v1").replace(
      /\/+$/,
      ""
    ),
    model: process.env.LLM_MODEL || "",
  },
  basePath: (process.env.BASE_PATH || "/api/organiser").replace(/\/+$/, ""),
};
