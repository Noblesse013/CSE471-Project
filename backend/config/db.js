const mongoose = require("mongoose");

// One connection per process. On Vercel each request may land on a fresh or a reused function, so
// the first request connects and the rest reuse it; a failed attempt is retried on the next request.
let connecting = null;

async function connectDB() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  }
  if (mongoose.connection.readyState === 1) return;
  if (!connecting) {
    connecting = mongoose.connect(process.env.MONGODB_URI).then(
      () => console.log("MongoDB connected"),
      (error) => { connecting = null; throw error; }
    );
  }
  await connecting;
}

module.exports = connectDB;
