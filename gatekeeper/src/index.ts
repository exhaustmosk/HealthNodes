import { createApp } from "./app";
import { config } from "./config";

const app = createApp();

app.listen(config.port, "0.0.0.0", () => {
  console.log(`HealthNode Gatekeeper listening on :${config.port}`);
  console.log("POST /api/v1/medical-records/access — pipeline entry");
});
