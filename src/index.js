const http = require("node:http");

const port = Number(process.env.PORT) || 3004;

const server = http.createServer((req, res) => {
  if (req.url === "/health" || req.url === "/api/organiser/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", service: "folder-organiser", placeholder: true }));
    return;
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      service: "folder-organiser",
      status: "placeholder",
      message: "Folder Organiser service is not implemented yet.",
      path: req.url,
    })
  );
});

server.listen(port, "0.0.0.0", () => {
  console.log(`folder-organiser placeholder listening on port ${port}`);
});
