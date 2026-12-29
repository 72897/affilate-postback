import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { pool } from './src/db.js';
import { runMigrations } from './src/runMigrations.js';

dotenv.config();

const app = express();
// '*' only means "everyone" as a plain string, not inside a list
const corsOrigin = process.env.CORS_ORIGIN || '*';
app.use(cors({ origin: corsOrigin === '*' ? '*' : corsOrigin.split(',') }));
app.use(express.json());
// Express 5 leaves req.body undefined when a request has no body
app.use((req, res, next) => {
	req.body ??= {};
	next();
});

const isPositiveInt = (value) => /^[1-9]\d*$/.test(String(value));

const PORT = process.env.PORT || 4000;

app.get('/health', (req, res) => {
	res.json({ status: 'ok' });
});

// List affiliates
app.get('/affiliates', async (req, res) => {
	try {
		const result = await pool.query('SELECT id, name FROM affiliates ORDER BY id');
		res.json(result.rows);
	} catch (err) {
		console.error('Error fetching affiliates', err);
		res.status(500).json({ error: 'Internal server error' });
	}
});

// List campaigns
app.get('/campaigns', async (req, res) => {
	try {
		const result = await pool.query('SELECT id, name FROM campaigns ORDER BY id');
		res.json(result.rows);
	} catch (err) {
		console.error('Error fetching campaigns', err);
		res.status(500).json({ error: 'Internal server error' });
	}
});

// Add an affiliate or a campaign
for (const table of ['affiliates', 'campaigns']) {
	app.post(`/${table}`, async (req, res) => {
		const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
		if (!name || name.length > 100) {
			return res.status(400).json({ error: 'name must be 1 to 100 characters' });
		}
		try {
			const result = await pool.query(`INSERT INTO ${table} (name) VALUES ($1) RETURNING id, name`, [name]);
			res.status(201).json(result.rows[0]);
		} catch (err) {
			console.error(`Error adding to ${table}`, err);
			res.status(500).json({ error: 'Internal server error' });
		}
	});
}

// Click tracking endpoint
app.get('/click', async (req, res) => {
	const { affiliate_id, campaign_id, click_id } = req.query;
	if (!affiliate_id || !campaign_id || !click_id) {
		return res.status(400).json({ error: 'Missing affiliate_id, campaign_id, or click_id' });
	}
	if (!isPositiveInt(affiliate_id) || !isPositiveInt(campaign_id)) {
		return res.status(400).json({ error: 'affiliate_id and campaign_id must be positive integers' });
	}
	try {
		const insertSql = `
			INSERT INTO clicks (affiliate_id, campaign_id, click_id)
			VALUES ($1, $2, $3)
			ON CONFLICT (affiliate_id, campaign_id, click_id) DO NOTHING
			RETURNING id
		`;
		const params = [Number(affiliate_id), Number(campaign_id), String(click_id)];
		const insertResult = await pool.query(insertSql, params);
		let clickRowId = insertResult.rows[0]?.id;
		if (!clickRowId) {
			const existing = await pool.query(
				'SELECT id FROM clicks WHERE affiliate_id=$1 AND campaign_id=$2 AND click_id=$3',
				params
			);
			clickRowId = existing.rows[0]?.id;
		}
		res.json({ status: 'success', click_row_id: clickRowId });
	} catch (err) {
		console.error('Error logging click', err);
		res.status(400).json({ error: 'Failed to log click', detail: err.message });
	}
});

// Postback endpoint
app.get('/postback', async (req, res) => {
	const { affiliate_id, click_id, amount, currency, transaction_id } = req.query;
	if (!affiliate_id || !click_id || !amount || !currency) {
		return res.status(400).json({ error: 'Missing affiliate_id, click_id, amount, or currency' });
	}
	if (!isPositiveInt(affiliate_id) || !Number.isFinite(Number(amount)) || Number(amount) < 0) {
		return res.status(400).json({ error: 'affiliate_id must be a positive integer and amount a non-negative number' });
	}
	if (!/^[a-z]{3}$/i.test(String(currency))) {
		return res.status(400).json({ error: 'currency must be a 3 letter code such as USD' });
	}
	try {
		const clickResult = await pool.query(
			`SELECT id FROM clicks WHERE affiliate_id = $1 AND click_id = $2 LIMIT 1`,
			[Number(affiliate_id), String(click_id)]
		);
		if (clickResult.rowCount === 0) {
			return res.status(404).json({ status: 'error', message: 'No matching click found' });
		}
		const clickRowId = clickResult.rows[0].id;
		const inserted = await pool.query(
			`INSERT INTO conversions (click_id, amount, currency, transaction_id) VALUES ($1, $2, $3, $4)
			 ON CONFLICT (click_id, transaction_id) DO NOTHING`,
			[clickRowId, Number(amount), String(currency).toUpperCase(), transaction_id ? String(transaction_id) : null]
		);
		if (inserted.rowCount === 0) {
			return res.json({ status: 'success', message: 'Conversion already tracked' });
		}
		res.json({ status: 'success', message: 'Conversion tracked' });
	} catch (err) {
		console.error('Error processing postback', err);
		res.status(400).json({ status: 'error', message: 'Failed to process postback', detail: err.message });
	}
});

// Totals, results per campaign and the last 30 days
app.get('/affiliates/:id/stats', async (req, res) => {
	if (!isPositiveInt(req.params.id)) return res.status(400).json({ error: 'Invalid affiliate id' });
	const id = [Number(req.params.id)];
	try {
		const [campaigns, revenue, daily] = await Promise.all([
			pool.query(
				`SELECT cp.id, cp.name, COUNT(DISTINCT c.id)::int AS clicks, COUNT(v.id)::int AS conversions,
				        COUNT(DISTINCT v.click_id)::int AS converted_clicks
				 FROM clicks c
				 JOIN campaigns cp ON cp.id = c.campaign_id
				 LEFT JOIN conversions v ON v.click_id = c.id
				 WHERE c.affiliate_id = $1
				 GROUP BY cp.id ORDER BY clicks DESC, cp.id`,
				id
			),
			// Different currencies cannot be added together
			pool.query(
				`SELECT v.currency, SUM(v.amount) AS amount
				 FROM conversions v JOIN clicks c ON c.id = v.click_id
				 WHERE c.affiliate_id = $1 GROUP BY v.currency ORDER BY v.currency`,
				id
			),
			pool.query(
				`SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
				        (SELECT COUNT(*)::int FROM clicks c WHERE c.affiliate_id = $1 AND c.created_at::date = d.day) AS clicks,
				        (SELECT COUNT(*)::int FROM conversions v JOIN clicks c ON c.id = v.click_id
				         WHERE c.affiliate_id = $1 AND v.created_at::date = d.day) AS conversions
				 FROM (SELECT generate_series(CURRENT_DATE - 29, CURRENT_DATE, '1 day')::date AS day) d ORDER BY d.day`,
				id
			)
		]);
		const sum = (key) => campaigns.rows.reduce((total, row) => total + row[key], 0);
		const clicks = sum('clicks');
		res.json({
			clicks,
			conversions: sum('conversions'),
			conversion_rate: clicks ? sum('converted_clicks') / clicks : 0,
			revenue: revenue.rows,
			campaigns: campaigns.rows,
			daily: daily.rows
		});
	} catch (err) {
		console.error('Error fetching stats', err);
		res.status(500).json({ error: 'Internal server error' });
	}
});

// Affiliate overview
app.get('/affiliates/:id/overview', async (req, res) => {
	const affiliateId = Number(req.params.id);
	if (!isPositiveInt(req.params.id)) return res.status(400).json({ error: 'Invalid affiliate id' });
	try {
		const affiliate = await pool.query('SELECT id, name FROM affiliates WHERE id=$1', [affiliateId]);
		if (affiliate.rowCount === 0) return res.status(404).json({ error: 'Affiliate not found' });

		const clicks = await pool.query(
			`SELECT c.id, c.affiliate_id, c.campaign_id, cp.name as campaign_name, c.click_id, c.created_at
			 FROM clicks c
			 JOIN campaigns cp ON cp.id = c.campaign_id
			 WHERE c.affiliate_id = $1
			 ORDER BY c.created_at DESC
			`,
			[affiliateId]
		);
		const conversions = await pool.query(
			`SELECT v.id, v.click_id as click_row_id, c.click_id, c.campaign_id, cp.name as campaign_name, v.amount, v.currency, v.transaction_id, v.created_at
			 FROM conversions v
			 JOIN clicks c ON c.id = v.click_id
			 JOIN campaigns cp ON cp.id = c.campaign_id
			 WHERE c.affiliate_id = $1
			 ORDER BY v.created_at DESC`,
			[affiliateId]
		);
		res.json({ affiliate: affiliate.rows[0], clicks: clicks.rows, conversions: conversions.rows });
	} catch (err) {
		console.error('Error fetching affiliate overview', err);
		res.status(500).json({ error: 'Internal server error' });
	}
});

try {
	await runMigrations();
	console.log('Migrations completed');
} catch (e) {
	console.error('Migration error:', e);
	process.exit(1);
}

app.listen(PORT, () => {
	console.log(`Affiliate backend listening on port ${PORT}`);
});
