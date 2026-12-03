const express = require('express');
const cors = require('cors');
const { requireAuth } = require('./middleware/auth');
const { createCrudRouter } = require('./routes/crudRoutes');
const authRoutes = require('./routes/authRoutes');
const profileRoutes = require('./routes/profileRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const { startNotificationScheduler } = require('./services/notificationService');
const Dashboard = require('./model/dashboard');
const Goal = require('./model/goal');
const Task = require('./model/task');
const Note = require('./model/note');
const Finance = require('./model/finance');
const Event = require('./model/event');

const app = express();
const port = process.env.PORT || 3000;
const allowedOrigins = new Set(
	(process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,https://rafiulrafi55.github.io')
		.split(',')
		.map((origin) => origin.trim())
		.filter(Boolean)
);

app.use(cors({
	origin(origin, callback) {
		if (!origin || allowedOrigins.has(origin)) return callback(null, true);
		return callback(new Error(`Origin ${origin} is not allowed by CORS`));
	},
}));
app.use(express.json());
app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/notifications', notificationRoutes);

app.use('/api/profiles', requireAuth, profileRoutes);
app.use('/api/dashboards', requireAuth, createCrudRouter(Dashboard));
app.use('/api/goals', requireAuth, createCrudRouter(Goal));
app.use('/api/tasks', requireAuth, createCrudRouter(Task));
app.use('/api/notes', requireAuth, createCrudRouter(Note));
app.use('/api/finances', requireAuth, createCrudRouter(Finance));
app.use('/api/events', requireAuth, createCrudRouter(Event));

if (require.main === module) {
	app.listen(port, () => {
		console.log(`LifeOS API listening on port ${port}`);
		startNotificationScheduler();
	});
}

module.exports = { app };
