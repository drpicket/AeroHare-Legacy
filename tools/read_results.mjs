import fs from "node:fs";
const raw = fs.readFileSync("/tmp/harness_results.json", "utf8").trim();
for (const line of raw.split("\n")) {
  const o = JSON.parse(line);
  const b = JSON.parse(o.body);
  if (o.url === "/results") {
    console.log("failures:", b.failures, "done:", b.done);
    for (const l of b.lines) {
      if (/frame|fps|rAF|renders|visibility|cockpit|camera|luminance|lit|FAIL|PASSED/i.test(l)) console.log(l);
    }
  } else {
    console.log(o.url, o.body.slice(0, 400));
  }
}