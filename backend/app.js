const dns = require("node:dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");
const connectDB = require("./config/db");
const routes = require("./routes");
const { loadUser } = require("./middleware/session");
const { apiNotFound, apiErrorHandler } = require("./middleware/apiErrors");

const app = express();
app.use(express.json());
// The React dev server runs on another port. Only these origins may call /api, with the session cookie.
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:5173").split(",").map((o) => o.trim()).filter(Boolean);
app.use("/api", cors({ origin: allowedOrigins, credentials: true }));
const port = process.env.PORT || 1024;

// On Vercel the app is not started with `node app.js`, so it connects to the database on the first
// request instead (config/db.js reuses the connection after that).
if (process.env.VERCEL) {
  app.use(async (req, res, next) => {
    try {
      await connectDB();
      next();
    } catch (error) {
      next(error);
    }
  });
}

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));
app.use(loadUser); // sets req.user / res.locals.currentUser from the session cookie
app.use(routes);

// JSON 404s and errors (including malformed JSON bodies) for /api; pages keep the EJS handlers below.
app.use("/api", apiNotFound);
app.use("/api", apiErrorHandler);

app.use((req, res) => {
  res.status(404).render("error", { title: "Not Found", statusCode: 404, message: "Page not found." });
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).render("error", { title: "Error", statusCode: 500, message: "Something went wrong." });
});

async function startServer() {
  try {
    await connectDB();
    app.listen(port, () => console.log(`Server running at http://localhost:${port}`));
  } catch (error) {
    console.error(`Unable to start server: ${error.message}`);
    process.exitCode = 1;
  }
}

// Tests import the app without connecting to the configured database.
if (require.main === module) {
  startServer();
}

module.exports = app;
