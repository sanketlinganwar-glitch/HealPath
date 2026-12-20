// QUARANTINED LEGACY EXPRESS MONOLITH — NOT USED BY ACTIVE HEALPATH (FastAPI + React/Vite).
// Contains unauthenticated legacy endpoints, weak auth/CORS, and hardcoded demo defaults.
// Hard fail-closed guard prevents accidental execution in any environment.
console.error('[BLOCKED] Legacy Express server.js is quarantined and disabled for security.');
console.error('[BLOCKED] Use FastAPI backend (uvicorn backend.main:app) and frontend (cd frontend && npm run dev).');
process.exit(1);

import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';

import db from './database/db.js';
import { seedDatabase } from './database/seed.js';
import { setupSocketHandlers } from './socket/socketHandler.js';
import { initCronJobs } from './services/cron.js';

// Route imports
import authRoutes from './routes/auth.js';
import departmentRoutes from './routes/departments.js';
import doctorRoutes from './routes/doctors.js';
import slotRoutes from './routes/slots.js';
import appointmentRoutes from './routes/appointments.js';
import queueRoutes from './routes/queue.js';
import adminRoutes from './routes/admin.js';
import chatRoutes from './routes/chat.js';
import sanjivaniRoutes from './routes/sanjivaniHospital.js';
import checkinRoutes from './routes/checkin.js';
import paymentRoutes from './routes/payments.js';
import reportRoutes from './routes/reports.js';


dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);

// Initialize Socket.io
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PATCH', 'DELETE']
  }
});
app.set('io', io);

// Security & Middlewares
app.use(helmet({
  contentSecurityPolicy: false, // Allows Google Fonts, CDNs, and inline scripts for Hackathon
  crossOriginEmbedderPolicy: false
}));

app.use(cors());

// Razorpay Webhook requires unmodified raw body for HMAC-SHA256 signature verification
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rate limiter for API
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 mins
  max: 500, // 500 requests per 15 min window
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later.' }
});
app.use('/api', apiLimiter);

// Serve static frontend assets
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/doctors', doctorRoutes);
app.use('/api/slots', slotRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/queue', queueRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/hospital/sanjivani', sanjivaniRoutes);
app.use('/api/checkin', checkinRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api', reportRoutes);


// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    system: 'HealPath - Hospital Website, Appointment & Queue System',
    timestamp: new Date().toISOString(),
    database: db.isMySQL() ? 'MySQL' : 'Atomic Store',
    socket_clients: io.engine.clientsCount
  });
});

// Setup WebSockets
setupSocketHandlers(io);

// Setup scheduled Cron jobs
initCronJobs(io);

// Auto-seed demo database if fresh
seedDatabase(false).catch(console.error);

// Fallback route: serve 404.html for unknown non-API routes
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }
  res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
});

// Startup configuration check
if (!process.env.JWT_SECRET) {
  console.warn('⚠️ [Config] JWT_SECRET not set in environment. Loaded development secret.');
}
if (!process.env.QR_SECRET) {
  console.warn('⚠️ [Config] QR_SECRET not set in environment. Loaded default QR HMAC key.');
}

// Start Server with Port Fallback
const DEFAULT_PORT = Number(process.env.PORT) || 3000;

function startServer(port) {
  server.listen(port, () => {
    console.log(`
========================================================================
🏥 HealPath - Hospital Website, Appointment & Queue System
========================================================================
✨ Tagline: "Health Today. Brighter Tomorrow."
✨ Secondary: "Your Health. Our Priority."
📍 Partner Facility: Sanjeevan Hospital, Yavatmal 445001 (+91 95526 25262)

🚀 Server running live at: http://localhost:${port}
🌐 Public Portal:         http://localhost:${port}/index.html
📅 Slot Booking:          http://localhost:${port}/booking.html
📱 QR Self Check-In:      http://localhost:${port}/checkin.html
📺 Live Hospital Queue:    http://localhost:${port}/queue.html
📊 Role Dashboards:       http://localhost:${port}/dashboard.html
💬 FAQ & Voice Assistant: Available on all pages (bottom right)
========================================================================
`);
  }).on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`⚠️ Port ${port} is occupied, falling back to port ${port + 1}...`);
      startServer(port + 1);
    } else {
      console.error('Server startup error:', err);
    }
  });
}

startServer(DEFAULT_PORT);

export { app, server, io };
