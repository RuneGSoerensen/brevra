import { createApp } from "./app.js";

const portSetting = process.env.PORT ?? "3001";
const port = Number(portSetting);
if (!/^\d+$/.test(portSetting) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer from 1 to 65535.");
}

const host = process.env.RENDER === "true" ? "0.0.0.0" : undefined;

createApp().listen({ port, host }, () => {
  console.log(`Brevra API listening on port ${port}.`);
});
