import { createServer } from "node:http";
import { createApp } from "../api/_lib/app";

const port = Number(process.env.API_PORT || 5600);
const app = createApp();
createServer(app).listen(port, "127.0.0.1", () => {
  console.log(`Nexium Vercel API development server on http://127.0.0.1:${port}`);
});
