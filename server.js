const express = require("express");
const http = require("http");
const fs = require("fs");
const path = require("path");
const bodyParser = require("body-parser");
const cors = require("cors");
const { Server } = require("socket.io");
require("dotenv").config();

const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "kringleadmin123";
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "tickets.json");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

// Charger et sauvegarder les tickets
function loadTickets() {
  try {
    if (!fs.existsSync(DATA_FILE)) return [];
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    return JSON.parse(raw || "[]");
  } catch (e) {
    console.error("Erreur de chargement", e);
    return [];
  }
}
function saveTickets(tickets) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(tickets, null, 2));
}

// Créer un ticket (POST)
app.post("/ticket", (req, res) => {
  const { name, email, reason, initialMessage } = req.body || {};
  if (!reason || !initialMessage)
    return res.status(400).json({ error: "Champs manquants" });

  const tickets = loadTickets();
  const id = "T" + Date.now();
  const ticket = {
    id,
    name: name || "Invité",
    email: email || null,
    reason,
    createdAt: new Date().toISOString(),
    status: "open",
    messages: [
      { from: "user", text: initialMessage, at: new Date().toISOString() },
    ],
  };
  tickets.push(ticket);
  saveTickets(tickets);

  io.of("/admin").emit("new_ticket", ticket);

  res.json({ ok: true, ticket });
});

// Admin : voir les tickets
app.get("/tickets", (req, res) => {
  const token = req.headers["x-admin-token"] || req.query.token;
  if (token !== ADMIN_TOKEN)
    return res.status(401).json({ error: "unauthorized" });
  const tickets = loadTickets();
  res.json({ tickets });
});

// Namespace Admin
const adminNs = io.of("/admin");
adminNs.on("connection", (socket) => {
  const token = socket.handshake.query?.token;
  if (token !== ADMIN_TOKEN) {
    socket.emit("unauth");
    return socket.disconnect(true);
  }

  console.log("Admin connecté:", socket.id);

  socket.on("join_ticket", (ticketId) => {
    socket.join(ticketId);
    const tickets = loadTickets();
    const t = tickets.find((x) => x.id === ticketId);
    if (t) socket.emit("ticket_data", t);
  });

  socket.on("admin_message", ({ ticketId, text }) => {
    if (!ticketId || !text) return;
    const tickets = loadTickets();
    const t = tickets.find((x) => x.id === ticketId);
    if (!t) return;
    const msg = { from: "admin", text, at: new Date().toISOString() };
    t.messages.push(msg);
    saveTickets(tickets);
    adminNs.to(ticketId).emit("message", { ticketId, msg });
    io.of("/user").to(ticketId).emit("message", { ticketId, msg });
  });
});

// Namespace Utilisateur
const userNs = io.of("/user");
userNs.on("connection", (socket) => {
  console.log("User connecté:", socket.id);
  socket.on("join", (ticketId) => socket.join(ticketId));
  socket.on("user_message", ({ ticketId, text }) => {
    if (!ticketId || !text) return;
    const tickets = loadTickets();
    const t = tickets.find((x) => x.id === ticketId);
    if (!t) return;
    const msg = { from: "user", text, at: new Date().toISOString() };
    t.messages.push(msg);
    saveTickets(tickets);
    adminNs.to(ticketId).emit("message", { ticketId, msg });
    userNs.to(ticketId).emit("message", { ticketId, msg });
  });
});

server.listen(PORT, () =>
  console.log(`🚀 Serveur Kringle lancé sur le port ${PORT}`)
);
