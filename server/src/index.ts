import { createApp } from "./app.js";

const PORT = 3001;

createApp().listen(PORT, () => {
  console.log(`Brevra API running at http://localhost:${PORT}`);
});
