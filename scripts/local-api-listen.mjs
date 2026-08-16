process.env.RMM_FORCE_NODE_SERVER = "true";
process.env.RMM_LOCAL_NODE_RUNTIME = "true";
process.env.RMM_SUPPRESS_LISTEN = "true";

const { default: app } = await import("../server/index.js");

const port = Number(process.env.PORT || 4141);

app.listen(port, "127.0.0.1", () => {
  console.log(`ACME RMM API running on http://127.0.0.1:${port}`);
});
