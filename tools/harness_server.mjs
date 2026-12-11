// Temporary test server: serves project files and captures harness POST bodies
// to /tmp/harness_results.json so browser harness output is verifiable offline.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT = "/tmp/harness_results.json";

const server = http.createServer((req, res) => {
  if (req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      fs.appendFileSync(OUT, JSON.stringify({ url: req.url, body }) + "\n");
      res.writeHead(200);
      res.end("ok");
    });
    return;
  }
  const filePath = path.join(ROOT, req.url.split("?")[0]);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end("not found"); return; }
    const type = filePath.endsWith(".html") ? "text/html" : "text/javascript";
    res.writeHead(200, { "Content-Type": type });
    res.end(data);
  });
});

server.listen(8012, () => console.log("capture server on 8012, root " + ROOT));