import express from "express";
const app = express();
const PORT = 3001;
app.use(express.json());
app.get("/api/health", (_req, res) => {
    res.json({
        status: "ok",
        service: "brevra-api",
    });
});
app.listen(PORT, () => {
    console.log(`Brevra API running at http://localhost:${PORT}`);
});
